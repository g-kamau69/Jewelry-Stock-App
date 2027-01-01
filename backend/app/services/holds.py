"""Pieces kept for a customer until they pay."""
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import Hold
from app.schemas import CloseHoldIn, HoldIn, HoldOut
from app.services import stock
from app.services.catalog import find
from app.services.ops import Actor
from app.services.places import pick_place


def add_hold(db: Session, actor: Actor, data: HoldIn) -> HoldOut:
    """Never refused for lack of stock, like a sale: it may arrive late."""
    stock.get_variant(db, actor.shop_id, data.variant_id)
    data.place_id = pick_place(db, actor.shop_id, data.place_id)
    hold = Hold(shop_id=actor.shop_id, user_id=actor.user_id, **data.model_dump())
    db.add(hold)
    db.flush()
    return HoldOut.model_validate(hold)


def close_hold(db: Session, actor: Actor, hold_id: UUID, data: CloseHoldIn) -> HoldOut:
    hold = find(db, Hold, actor.shop_id, hold_id, "Reservation")
    # Two people may close it at the same time. A sale wins over a release.
    if hold.status == "open" or (hold.status == "released" and data.sold):
        hold.status = "sold" if data.sold else "released"
        hold.closed_at = data.happened_at
        db.flush()
    return HoldOut.model_validate(hold)
