"""Restocks, counts, history and alerts."""
from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.base import Action, Cents, Count, Name, Note, Out, Qty
from app.schemas.products import CountOut


class IntakeLineIn(BaseModel):
    variant_id: UUID
    qty: Qty
    unit_cost_cents: Cents | None = None


class IntakeIn(Action):
    place_id: UUID | None = None  # left out: the main place
    supplier: Name | None = None
    note: Note | None = None
    lines: list[IntakeLineIn] = Field(min_length=1, max_length=500)


class IntakeOut(BaseModel):
    id: UUID
    counts: list[CountOut]


class CountIn(Action):
    place_id: UUID | None = None  # left out: the main place
    category_id: UUID | None = None  # left out: count everything


class CountLineIn(Action):
    variant_id: UUID
    expected: Annotated[int, Field(ge=-100_000, le=100_000)]
    counted: Count
    reason: Note | None = None


class FinishIn(Action):
    pass


class CountSessionOut(BaseModel):
    id: UUID
    finished: bool
    counted: int
    fixed: int
    net_change: int


class CountLineOut(BaseModel):
    id: UUID
    move_id: UUID | None
    count: CountOut


class MoveOut(Out):
    """One line of an item's history. Buying prices are left out."""

    id: UUID
    place_id: UUID
    kind: str
    change: int
    reason: str | None
    ref_type: str | None
    ref_id: UUID | None
    user_id: UUID
    happened_at: datetime
    received_at: datetime


class AlertLine(BaseModel):
    variant_id: UUID
    product_id: UUID
    code: str
    name: str
    label: str
    on_hand: int


class AlertsOut(BaseModel):
    sold_out: list[AlertLine]
    low: list[AlertLine]
    check: list[AlertLine]
