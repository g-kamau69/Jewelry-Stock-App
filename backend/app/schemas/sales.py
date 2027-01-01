"""Sales channels, sales, undo and returns."""
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.base import Action, Cents, Count, Name, Note, Out, Qty, Short
from app.schemas.products import CountOut


class ChannelIn(BaseModel):
    id: UUID
    name: Name
    group: Short = "Other"
    sort_order: Count = 1000


class ChannelEdit(BaseModel):
    name: Name = None
    group: Short = None
    sort_order: Count = None
    active: bool = None


class ChannelOut(Out):
    id: UUID
    name: str
    group: str
    sort_order: int
    active: bool


class SaleItemIn(BaseModel):
    variant_id: UUID
    qty: Qty = 1
    unit_price_cents: Cents | None = None  # left out: the list price


class SaleIn(Action):
    channel_id: UUID | None = None  # left out: the first one in the list
    place_id: UUID | None = None  # left out: the main place
    payment_method: Literal["cash", "mpesa", "other"] = "mpesa"
    mpesa_ref: Short | None = None
    items: list[SaleItemIn] = Field(min_length=1, max_length=100)


class VoidIn(Action):
    reason: Note = "Undo"


class ReturnItemIn(BaseModel):
    variant_id: UUID
    qty: Qty = 1


class ReturnIn(Action):
    place_id: UUID | None = None  # left out: where it was sold
    reason: Note | None = None
    items: list[ReturnItemIn] = Field(min_length=1, max_length=100)


class SaleItemOut(Out):
    variant_id: UUID
    qty: int
    unit_price_cents: int


class SaleOut(Out):
    id: UUID
    happened_at: datetime
    total_cents: int
    channel_id: UUID
    place_id: UUID
    payment_method: str
    mpesa_ref: str | None
    status: str
    void_reason: str | None
    items: list[SaleItemOut]
    counts: list[CountOut]
