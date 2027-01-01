"""Pieces kept aside for a customer."""
from datetime import datetime
from uuid import UUID

from app.schemas.base import Action, Name, Out, Qty, When


class HoldIn(Action):
    variant_id: UUID
    place_id: UUID | None = None  # left out: the main place
    qty: Qty = 1
    customer: Name
    until: When | None = None


class CloseHoldIn(Action):
    sold: bool = False


class HoldOut(Out):
    id: UUID
    variant_id: UUID
    place_id: UUID
    qty: int
    customer: str
    until: datetime | None
    status: str
    happened_at: datetime
