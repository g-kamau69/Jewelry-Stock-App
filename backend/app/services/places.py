"""The places where a shop keeps its stock, and moving pieces between them."""
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.errors import Problem, not_found
from app.models import Place, Transfer
from app.schemas import PlaceEdit, PlaceIn, PlaceOut, TransferIn, TransferOut
from app.services import stock
from app.services.ops import Actor

MAX_PLACES = 30


def get_place(db: Session, shop_id: UUID, place_id: UUID) -> Place:
    place = db.scalars(
        select(Place).where(Place.shop_id == shop_id, Place.id == place_id)
    ).first()
    if place is None:
        raise not_found("Place")
    return place


def pick_place(db: Session, shop_id: UUID, place_id: UUID | None) -> UUID:
    """The place that was sent, or the main one. An older app sends none.

    A hidden place is fine: the change may be from before it was hidden.
    """
    if place_id is not None:
        return get_place(db, shop_id, place_id).id
    return db.scalar(select(Place.id).where(Place.shop_id == shop_id, Place.is_main))


def list_places(db: Session, shop_id: UUID) -> list[Place]:
    query = (
        select(Place)
        .where(Place.shop_id == shop_id)
        .order_by(Place.is_main.desc(), Place.name)
    )
    return list(db.scalars(query))


def add_place(db: Session, actor: Actor, data: PlaceIn) -> PlaceOut:
    many = db.scalar(
        select(func.count()).select_from(Place).where(Place.shop_id == actor.shop_id)
    )
    if many >= MAX_PLACES:
        raise Problem(422, f"You can have {MAX_PLACES} places")
    check_name(db, actor.shop_id, data.name)
    place = Place(shop_id=actor.shop_id, **data.model_dump())
    db.add(place)
    db.flush()
    return PlaceOut.model_validate(place)


def edit_place(db: Session, actor: Actor, place_id: UUID, data: PlaceEdit) -> PlaceOut:
    place = get_place(db, actor.shop_id, place_id)
    if data.name:
        check_name(db, actor.shop_id, data.name, place.id)
    if data.active is False:
        check_can_hide(db, place)
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(place, field, value)
    db.flush()
    return PlaceOut.model_validate(place)


def check_name(
    db: Session, shop_id: UUID, name: str, own_id: UUID | None = None
) -> None:
    for place in list_places(db, shop_id):
        if place.id != own_id and place.name.lower() == name.lower():
            raise Problem(409, f"There is already a place called {place.name}")


def check_can_hide(db: Session, place: Place) -> None:
    if place.is_main:
        raise Problem(422, "The main place cannot be hidden")
    left = select(stock.place_stock.c.variant_id).where(
        stock.place_stock.c.shop_id == place.shop_id,
        stock.place_stock.c.place_id == place.id,
        stock.place_stock.c.on_hand != 0,
    )
    if db.scalar(left.limit(1)):
        raise Problem(422, f"{place.name} still has stock. Move it first")


def add_transfer(db: Session, actor: Actor, data: TransferIn) -> TransferOut:
    """Never refused for lack of stock: the pieces were already carried over."""
    source = get_place(db, actor.shop_id, data.from_place_id)
    target = get_place(db, actor.shop_id, data.to_place_id)
    if source.id == target.id:
        raise Problem(422, "Pick two different places")
    transfer = Transfer(
        user_id=actor.user_id, shop_id=actor.shop_id, **data.model_dump(exclude={"lines"})
    )
    db.add(transfer)
    db.flush()
    for line in data.lines:
        variant = stock.get_variant(db, actor.shop_id, line.variant_id)
        for place, change in ((source, -line.qty), (target, line.qty)):
            stock.add_move(
                db, actor, variant, place.id, "transfer", change, data,
                "transfer", transfer.id, data.note,
            )
            stock.flag_if_counted_since(db, variant, place.id, data.happened_at)
    ids = [line.variant_id for line in data.lines]
    return TransferOut(id=transfer.id, counts=stock.counts(db, actor.shop_id, ids))
