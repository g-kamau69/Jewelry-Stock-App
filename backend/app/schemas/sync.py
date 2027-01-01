"""What phones send, and what they get back."""
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.base import Short, When
from app.schemas.holds import HoldOut
from app.schemas.photos import PhotoOut
from app.schemas.places import PlaceOut
from app.schemas.products import CategoryOut, ProductRow, VariantOut
from app.schemas.sales import ChannelOut
from app.schemas.shops import ShopOut


class Op(BaseModel):
    op_id: UUID
    op_type: Short
    payload: dict
    user_id: UUID
    device_id: Short | None = None
    happened_at: When


class PushIn(BaseModel):
    # Checked one by one, so one bad op never holds up the others.
    ops: list[dict] = Field(max_length=50)


class OpResult(BaseModel):
    op_id: str | None
    status: Literal["ok", "duplicate", "rejected"]
    reason: str | None = None
    result: dict | None = None


class PushOut(BaseModel):
    server_time: datetime
    results: list[OpResult]


class PullOut(BaseModel):
    server_time: datetime
    next_since: int
    shop: ShopOut  # so a new look reaches every phone
    categories: list[CategoryOut]
    channels: list[ChannelOut]
    places: list[PlaceOut]
    products: list[ProductRow]
    variants: list[VariantOut]
    photos: list[PhotoOut]
    holds: list[HoldOut]
    photo_search: bool  # is finding a piece by its photo turned on
