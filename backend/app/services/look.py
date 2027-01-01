"""How a shop looks in the app: its name, colour, logo and welcome photo."""
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.errors import Problem, not_found
from app.models import Shop, ShopPicture
from app.schemas import ShopEdit, ShopOut
from app.services.ops import Actor

MAX_BYTES = 400_000  # the phone makes them smaller than this


def picture_type(data: bytes) -> str:
    """Worked out from the file itself, not from what the sender says it is.

    SVG is refused, because an SVG file can carry code.
    """
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    raise Problem(422, "This is not a PNG, JPEG or WebP picture")


def shop_out(db: Session, shop_id: UUID) -> ShopOut:
    shop = db.get(Shop, shop_id)
    query = select(ShopPicture.kind, ShopPicture.id).where(ShopPicture.shop_id == shop_id)
    pictures = {kind: picture_id for kind, picture_id in db.execute(query)}
    return ShopOut(
        id=shop.id,
        name=shop.name,
        colour=shop.colour,
        logo_id=pictures.get("logo"),
        welcome_id=pictures.get("welcome"),
    )


def edit(db: Session, actor: Actor, data: ShopEdit) -> ShopOut:
    shop = db.get(Shop, actor.shop_id)
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(shop, field, value)
    db.flush()
    return shop_out(db, actor.shop_id)


def set_picture(db: Session, actor: Actor, kind: str, data: bytes) -> ShopOut:
    if len(data) > MAX_BYTES:
        raise Problem(413, "This picture is too big")
    content_type = picture_type(data)
    clear_picture(db, actor, kind)
    db.add(
        ShopPicture(shop_id=actor.shop_id, kind=kind, content_type=content_type, data=data)
    )
    db.flush()
    return shop_out(db, actor.shop_id)


def remove_picture(db: Session, actor: Actor, kind: str) -> ShopOut:
    clear_picture(db, actor, kind)
    return shop_out(db, actor.shop_id)


def clear_picture(db: Session, actor: Actor, kind: str) -> None:
    db.execute(
        delete(ShopPicture).where(
            ShopPicture.shop_id == actor.shop_id, ShopPicture.kind == kind
        )
    )


def read_picture(db: Session, shop_id: UUID, picture_id: UUID) -> ShopPicture:
    picture = db.scalars(
        select(ShopPicture).where(
            ShopPicture.shop_id == shop_id, ShopPicture.id == picture_id
        )
    ).first()
    if picture is None:
        raise not_found("Picture")
    return picture
