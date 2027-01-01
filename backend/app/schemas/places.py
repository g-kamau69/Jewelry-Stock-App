"""Where stock is kept, and moving it between places."""
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.base import Action, Name, Note, Out, Qty
from app.schemas.products import CountOut

PlaceKind = Literal["shop", "storage"]


class PlaceIn(BaseModel):
    id: UUID
    name: Name
    kind: PlaceKind = "shop"


class PlaceEdit(BaseModel):
    name: Name = None
    kind: PlaceKind = None
    active: bool = None


class PlaceOut(Out):
    id: UUID
    name: str
    kind: str
    is_main: bool
    active: bool


class TransferLineIn(BaseModel):
    variant_id: UUID
    qty: Qty = 1


class TransferIn(Action):
    from_place_id: UUID
    to_place_id: UUID
    note: Note | None = None
    lines: list[TransferLineIn] = Field(min_length=1, max_length=500)


class TransferOut(BaseModel):
    id: UUID
    counts: list[CountOut]
