"""Stock moves and counts. Every change to a count goes through add_move."""
from collections.abc import Iterable
from datetime import datetime
from uuid import UUID

from sqlalchemy import case, column, func, or_, select, table
from sqlalchemy.orm import Session

from app.errors import not_found
from app.models import CountLine, Product, StockMove, Variant
from app.schemas import Action, AlertLine, AlertsOut, CountOut
from app.services.ops import Actor

# The view from the migrations: the count of every variant.
variant_stock = table(
    "variant_stock", column("variant_id"), column("shop_id"), column("on_hand")
)

STATUS = case(
    (or_(Variant.needs_check, variant_stock.c.on_hand < 0), "check"),
    (variant_stock.c.on_hand == 0, "sold_out"),
    (variant_stock.c.on_hand <= Variant.low_level, "low"),
    else_="ok",
)


def variants_with_stock(shop_id: UUID):
    """Rows of (variant, on_hand, status). Add more filters with .where()."""
    return (
        select(Variant, variant_stock.c.on_hand, STATUS.label("status"))
        .join(
            variant_stock,
            (variant_stock.c.variant_id == Variant.id)
            & (variant_stock.c.shop_id == Variant.shop_id),
        )
        .where(Variant.shop_id == shop_id, variant_stock.c.shop_id == shop_id)
    )


def get_variant(db: Session, shop_id: UUID, variant_id: UUID) -> Variant:
    variant = db.scalars(
        select(Variant).where(Variant.shop_id == shop_id, Variant.id == variant_id)
    ).first()
    if variant is None:
        raise not_found("Item")
    return variant


def on_hand(
    db: Session, variant: Variant, until: datetime | None = None
) -> int:
    query = select(func.coalesce(func.sum(StockMove.change), 0)).where(
        StockMove.shop_id == variant.shop_id, StockMove.variant_id == variant.id
    )
    if until is not None:
        query = query.where(StockMove.happened_at <= until)
    return db.scalar(query)


def counts(db: Session, shop_id: UUID, variant_ids: Iterable[UUID]) -> list[CountOut]:
    db.flush()
    query = variants_with_stock(shop_id).where(Variant.id.in_(set(variant_ids)))
    return [
        CountOut(variant_id=variant.id, on_hand=amount, status=status)
        for variant, amount, status in db.execute(query.order_by(Variant.code))
    ]


def add_move(
    db: Session,
    actor: Actor,
    variant: Variant,
    kind: str,
    change: int,
    action: Action,
    ref_type: str,
    ref_id: UUID,
    reason: str | None = None,
    unit_cost_cents: int | None = None,
) -> StockMove:
    move = StockMove(
        shop_id=actor.shop_id,
        variant_id=variant.id,
        kind=kind,
        change=change,
        reason=reason,
        ref_type=ref_type,
        ref_id=ref_id,
        unit_cost_cents=unit_cost_cents,
        user_id=actor.user_id,
        device_id=action.device_id,
        happened_at=action.happened_at,
    )
    db.add(move)
    db.flush()
    return move


def flag_if_counted_since(db: Session, variant: Variant, when: datetime) -> None:
    """Ask for a new count if this variant was counted at or after `when`.

    Nobody can know if that count already included the change, so the count is
    left alone and the owner checks it.
    """
    last = db.scalar(
        select(func.max(CountLine.happened_at)).where(
            CountLine.shop_id == variant.shop_id, CountLine.variant_id == variant.id
        )
    )
    if last is not None and when <= last:
        variant.needs_check = True


def list_moves(db: Session, shop_id: UUID, variant_id: UUID) -> list[StockMove]:
    """Every move of one variant, newest first."""
    get_variant(db, shop_id, variant_id)
    query = (
        select(StockMove)
        .where(StockMove.shop_id == shop_id, StockMove.variant_id == variant_id)
        .order_by(StockMove.happened_at.desc(), StockMove.change_seq.desc())
    )
    return list(db.scalars(query))


def alerts(db: Session, shop_id: UUID) -> AlertsOut:
    query = (
        variants_with_stock(shop_id)
        .join(
            Product,
            (Product.id == Variant.product_id) & (Product.shop_id == Variant.shop_id),
        )
        .add_columns(Product.name)
        # An archived item only matters when its count needs a check.
        .where(STATUS != "ok", or_(Product.status == "active", STATUS == "check"))
        .order_by(Variant.code)
    )
    lists = {"sold_out": [], "low": [], "check": []}
    for variant, amount, status, name in db.execute(query):
        lists[status].append(
            AlertLine(
                variant_id=variant.id,
                product_id=variant.product_id,
                code=variant.code,
                name=name,
                label=variant.label,
                on_hand=amount,
            )
        )
    return AlertsOut(**lists)
