"""Offline sync: take in what phones did, and tell them what changed."""
from uuid import UUID

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import ai
from app.errors import Problem
from app.models import Category, Channel, Hold, Photo, Place, Product, Shop
from app.schemas import (
    AddVariantIn,
    CategoryOut,
    ChannelOut,
    CloseHoldIn,
    CountIn,
    CountLineIn,
    FinishIn,
    HoldIn,
    HoldOut,
    IntakeIn,
    Op,
    OpResult,
    PlaceOut,
    ProductEdit,
    ProductIn,
    ProductRow,
    PullOut,
    PushOut,
    ReturnIn,
    SaleIn,
    TransferIn,
    VariantEdit,
    VoidIn,
    now,
)
from app.services import accounts, catalog, holds, look, places, sales
from app.services.ops import Actor, run_op

# op_type: (what does it, the shape of the payload, the id the payload must
# also carry, owner only). The normal endpoints call these same functions.
OPS = {
    "create_product": (catalog.add_product, ProductIn, None, False),
    "edit_product": (catalog.edit_product, ProductEdit, "product_id", True),
    "add_variant": (catalog.add_variant, AddVariantIn, "product_id", False),
    "edit_variant": (catalog.edit_variant, VariantEdit, "variant_id", True),
    "sale": (sales.add_sale, SaleIn, None, False),
    "void_sale": (sales.void_sale, VoidIn, "sale_id", False),
    "return": (sales.return_items, ReturnIn, "sale_id", False),
    "hold": (holds.add_hold, HoldIn, None, False),
    "close_hold": (holds.close_hold, CloseHoldIn, "hold_id", False),
    "intake": (sales.add_intake, IntakeIn, None, False),
    "transfer": (places.add_transfer, TransferIn, None, False),
    "start_count": (sales.start_count, CountIn, None, True),
    "count_line": (sales.count_line, CountLineIn, "count_id", True),
    "finish_count": (sales.finish_count, FinishIn, "count_id", True),
}


def push(db: Session, actor: Actor, raw_ops: list[dict]) -> PushOut:
    """Each op is its own transaction. A bad one never stops the rest."""
    return PushOut(server_time=now(), results=[push_one(db, actor, op) for op in raw_ops])


def push_one(db: Session, actor: Actor, raw: dict) -> OpResult:
    op_id = None
    if raw.get("op_id"):  # sent back as it came, without letters that cannot be sent
        op_id = str(raw["op_id"])[:100].encode("utf-8", "replace").decode()
    try:
        op = Op.model_validate(raw)
        if op.op_type not in OPS:
            raise Problem(422, f"Unknown op type: {op.op_type}")
        work, shape, target, owner_only = OPS[op.op_type]
        doer = who_did_it(db, actor, op.user_id)
        if owner_only and not doer.is_owner:
            raise Problem(403, "Only the owner can do this")
        data = shape.model_validate(
            {
                **op.payload,
                "id": op.op_id,
                "device_id": op.device_id,
                "happened_at": op.happened_at,
            }
        )
        args = [data]
        if target:
            args.insert(0, target_id(op.payload, target))
        done = run_op(
            db, doer, op.op_id, op.op_type, lambda: work(db, doer, *args)
        )
    except ValidationError as error:
        first = error.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        reason = f"{where}: {first['msg']}" if where else first["msg"]
        return OpResult(op_id=op_id, status="rejected", reason=reason)
    except Problem as problem:
        return OpResult(op_id=op_id, status="rejected", reason=problem.detail)
    return OpResult(
        op_id=op_id,
        status="duplicate" if done.duplicate else "ok",
        result=done.result,
    )


def target_id(payload: dict, name: str) -> UUID:
    try:
        return UUID(str(payload[name]))
    except (KeyError, ValueError):
        raise Problem(422, f"{name} is missing or wrong") from None


def who_did_it(db: Session, actor: Actor, user_id: UUID) -> Actor:
    """Two people can share a phone, so an op keeps the person who did it.

    It only counts as the owner's when the owner is also the one logged in.
    """
    if user_id == actor.user_id:
        return actor
    user = accounts.get_user(db, actor.shop_id, user_id)
    both_owners = actor.is_owner and user.role == "owner"
    return Actor(user.id, actor.shop_id, "owner" if both_owners else "staff")


def pull(db: Session, actor: Actor, since: int) -> PullOut:
    # Read first. Anything saved while we read is sent again next time.
    latest = db.scalar(select(Shop.change_seq).where(Shop.id == actor.shop_id))

    def changed(model):
        return db.scalars(
            select(model)
            .where(model.shop_id == actor.shop_id, model.change_seq > since)
            .order_by(model.change_seq)
        )

    return PullOut(
        server_time=now(),
        next_since=latest,
        shop=look.shop_out(db, actor.shop_id),
        categories=[CategoryOut.model_validate(row) for row in changed(Category)],
        channels=[ChannelOut.model_validate(row) for row in changed(Channel)],
        places=[PlaceOut.model_validate(row) for row in changed(Place)],
        products=[ProductRow.model_validate(row) for row in changed(Product)],
        variants=catalog.variants_out(
            db, actor, catalog.changed_since(actor.shop_id, since)
        ),
        photos=[catalog.photo_out(photo) for photo in changed(Photo)],
        holds=[HoldOut.model_validate(row) for row in changed(Hold)],
        photo_search=ai.is_on(),
    )
