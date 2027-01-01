"""Categories, pieces and their sizes."""
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.base import Action, Cents, Count, Grams, Name, Note, Out, Short
from app.schemas.photos import PhotoOut


class CategoryIn(BaseModel):
    id: UUID
    name: Name
    code_prefix: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, to_upper=True, pattern=r"^[A-Za-z]{2,4}$"
        ),
    ]


class CategoryOut(Out):
    id: UUID
    name: str
    code_prefix: str


class VariantFields(BaseModel):
    label: Name | None = None
    size: Short | None = None
    colour: Short | None = None
    metal: Short | None = None
    low_level: Count = 1
    price_cents: Cents | None = None
    weight_g_override: Grams | None = None
    opening_count: Count = 0
    unit_cost_cents: Cents | None = None


class VariantIn(VariantFields):
    id: UUID


class AddVariantIn(VariantFields, Action):
    place_id: UUID | None = None  # where the opening count is. Left out: the main place


class VariantEdit(BaseModel):
    label: Name = None
    size: Short | None = None
    colour: Short | None = None
    metal: Short | None = None
    low_level: Count = None
    price_cents: Cents | None = None
    weight_g_override: Grams | None = None


Gender = Literal["women", "men", "unisex"]


class ProductIn(Action):
    category_id: UUID
    name: Name
    price_mode: Literal["piece", "weight"] = "piece"
    price_cents: Cents | None = None
    metal: Short | None = None
    weight_g: Grams | None = None
    purity: Short | None = None
    kind: Short | None = None  # what type of watch
    gender: Gender | None = None
    one_of_a_kind: bool = False  # there is only this one, so never more than 1
    notes: Note | None = None
    place_id: UUID | None = None  # where the opening counts are. Left out: the main place
    # With no variants, the product gets one called "Standard".
    variants: list[VariantIn] = Field(default=[], max_length=50)


class ProductEdit(BaseModel):
    name: Name = None
    category_id: UUID = None
    price_mode: Literal["piece", "weight"] = None
    price_cents: Cents | None = None
    metal: Short | None = None
    weight_g: Grams | None = None
    purity: Short | None = None
    kind: Short | None = None  # what type of watch
    gender: Gender | None = None
    one_of_a_kind: bool = None
    notes: Note | None = None
    status: Literal["active", "archived"] = None


StockStatus = Literal["ok", "low", "sold_out", "check"]


class CountOut(BaseModel):
    variant_id: UUID
    on_hand: int
    status: StockStatus


class PlaceCount(BaseModel):
    place_id: UUID
    on_hand: int
    needs_check: bool


class VariantOut(BaseModel):
    id: UUID
    product_id: UUID
    code: str
    label: str
    size: str | None
    colour: str | None
    metal: str | None
    low_level: int
    is_default: bool
    price_cents: int | None  # this size's own price, if it has one
    selling_price_cents: int | None  # what to charge
    weight_g_override: Decimal | None
    avg_cost_cents: int | None  # only the owner sees this
    on_hand: int  # in all places together
    status: StockStatus
    places: list[PlaceCount]


class ProductRow(Out):
    id: UUID
    code: str
    name: str
    category_id: UUID
    price_mode: str
    price_cents: int | None
    metal: str | None
    weight_g: Decimal | None
    purity: str | None
    kind: str | None
    gender: str | None
    one_of_a_kind: bool
    status: str
    notes: str | None


class ProductOut(ProductRow):
    variants: list[VariantOut]
    photos: list[PhotoOut]


class ProductLine(BaseModel):
    """One product in the list. Kept small to save phone data."""

    id: UUID
    code: str
    name: str
    category_id: UUID
    status: str
    cover_thumb_url: str | None
    variants: list[VariantOut]
