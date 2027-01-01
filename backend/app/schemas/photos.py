"""Photos of a piece, and finding a piece by its photo."""
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.schemas.base import Count, Out, Short, When


class PhotoOut(BaseModel):
    id: UUID
    product_id: UUID
    sort_order: int
    is_cover: bool
    colour: str | None  # one of the colours of the piece
    status: str
    thumb_url: str | None
    url: str | None  # only in the single product view, to save data


class PhotoIn(BaseModel):
    id: UUID
    product_id: UUID
    bytes: int = Field(gt=0, le=2_000_000)
    thumb_bytes: int = Field(gt=0, le=200_000)
    taken_at: When | None = None
    sort_order: Count = 0
    colour: Short | None = None


class PhotoEdit(BaseModel):
    sort_order: Count = None
    is_cover: Literal[True] = None
    colour: Short | None = None


class UploadOut(BaseModel):
    photo: PhotoOut
    upload_url: str
    thumb_upload_url: str
    content_type: str


class SearchMatch(BaseModel):
    product_id: UUID
    score: float  # how alike, 1 is the same picture


class SearchOut(Out):
    id: UUID
    status: Literal["waiting", "ready", "failed"]
    matches: list[SearchMatch] = Field(validation_alias="said", default=[])

    @field_validator("matches", mode="before")
    @classmethod
    def none_yet(cls, value):
        return value or []


class SearchAnswer(BaseModel):
    """Which piece it was. Empty means none of the ones shown."""

    product_id: UUID | None = None


class PhotoDetailsOut(BaseModel):
    """What a photo seems to show. Empty means: not sure, so she fills it in.

    There is no field for karat, weight or plating. A photo can not show them.
    """

    id: UUID
    status: Literal["waiting", "ready", "failed"]
    category_id: UUID | None = None
    style: str | None = None  # pendant, hoop, bangle
    design: str | None = None  # heart, cross, flower
    metal: str | None = None  # only how it looks, like "Gold-coloured"
    colour: str | None = None
