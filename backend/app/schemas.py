"""The shape of the data that comes in and goes out."""
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)


def no_nul(value: str) -> str:
    if "\x00" in value:  # PostgreSQL cannot store this character
        raise ValueError("Text contains a character that cannot be saved")
    return value


def real_time(value: datetime) -> datetime:
    """A phone's clock can be wrong, but not by centuries."""
    if not 1900 <= value.year < 3000:
        raise ValueError("This date is not possible")
    return value


When = Annotated[AwareDatetime, AfterValidator(real_time)]


def words(longest: int):
    return Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=longest),
        AfterValidator(no_nul),
    ]


Name = words(120)
Short = words(40)
Note = words(1000)
Cents = Annotated[int, Field(ge=0, le=100_000_000_000)]
Qty = Annotated[int, Field(ge=1, le=100_000)]
Count = Annotated[int, Field(ge=0, le=100_000)]
Grams = Annotated[Decimal, Field(gt=0, max_digits=10, decimal_places=3)]
Pin = Annotated[str, StringConstraints(pattern=r"^[0-9]{4,8}$")]


def now() -> datetime:
    return datetime.now(timezone.utc)


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Action(BaseModel):
    """Something done on a phone. The id is made there, once per action."""

    id: UUID
    happened_at: When = Field(default_factory=now)
    device_id: Short | None = None


# ---- People -----------------------------------------------------------------


class LoginIn(BaseModel):
    phone: Short
    pin: Pin


class UserOut(Out):
    id: UUID
    name: str
    phone: str
    role: str
    active: bool


class ShopOut(Out):
    id: UUID
    name: str


class MeOut(BaseModel):
    user: UserOut
    shop: ShopOut


class LoginOut(MeOut):
    token: str


class StaffIn(BaseModel):
    id: UUID
    name: Name
    phone: Short
    pin: Pin


# In the Edit classes, a field that is not sent stays as it was. "= None" only
# marks it as optional: sending null is refused unless the type allows it.


class StaffEdit(BaseModel):
    name: Name = None
    pin: Pin = None
    active: bool = None


# ---- Products ---------------------------------------------------------------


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
    pass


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
    notes: Note | None = None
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
    notes: Note | None = None
    status: Literal["active", "archived"] = None


StockStatus = Literal["ok", "low", "sold_out", "check"]


class CountOut(BaseModel):
    variant_id: UUID
    on_hand: int
    status: StockStatus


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
    on_hand: int
    status: StockStatus


class PhotoOut(BaseModel):
    id: UUID
    product_id: UUID
    sort_order: int
    is_cover: bool
    status: str
    thumb_url: str | None
    url: str | None  # only in the single product view, to save data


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


class PhotoIn(BaseModel):
    id: UUID
    product_id: UUID
    bytes: int = Field(gt=0, le=2_000_000)
    thumb_bytes: int = Field(gt=0, le=200_000)
    taken_at: When | None = None
    sort_order: Count = 0


class PhotoEdit(BaseModel):
    sort_order: Count = None
    is_cover: Literal[True] = None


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


# ---- Sales ------------------------------------------------------------------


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
    payment_method: Literal["cash", "mpesa", "other"] = "mpesa"
    mpesa_ref: Short | None = None
    items: list[SaleItemIn] = Field(min_length=1, max_length=100)


class VoidIn(Action):
    reason: Note = "Undo"


class ReturnItemIn(BaseModel):
    variant_id: UUID
    qty: Qty = 1


class ReturnIn(Action):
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
    payment_method: str
    mpesa_ref: str | None
    status: str
    void_reason: str | None
    items: list[SaleItemOut]
    counts: list[CountOut]


# ---- Reservations -----------------------------------------------------------


class HoldIn(Action):
    variant_id: UUID
    qty: Qty = 1
    customer: Name
    until: When | None = None


class CloseHoldIn(Action):
    sold: bool = False


class HoldOut(Out):
    id: UUID
    variant_id: UUID
    qty: int
    customer: str
    until: datetime | None
    status: str
    happened_at: datetime


# ---- Restocks and counts ----------------------------------------------------


class IntakeLineIn(BaseModel):
    variant_id: UUID
    qty: Qty
    unit_cost_cents: Cents | None = None


class IntakeIn(Action):
    supplier: Name | None = None
    note: Note | None = None
    lines: list[IntakeLineIn] = Field(min_length=1, max_length=500)


class IntakeOut(BaseModel):
    id: UUID
    counts: list[CountOut]


class CountIn(Action):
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


# ---- The sales page and the spreadsheet -------------------------------------


class DayOut(BaseModel):
    day: date
    total_cents: int
    pieces: int
    profit_cents: int


class BestSeller(BaseModel):
    product_id: UUID
    pieces: int
    total_cents: int


class NamedTotal(BaseModel):
    name: str
    pieces: int
    total_cents: int


class StockValue(BaseModel):
    pieces: int
    cost_cents: int  # what was paid for it
    price_cents: int  # what it would sell for
    without_cost: int
    without_price: int


class ReportOut(BaseModel):
    start: date
    end: date
    total_cents: int
    pieces: int
    profit_cents: int
    pieces_without_cost: int  # not in the profit
    days: list[DayOut]
    best: list[BestSeller]
    channels: list[NamedTotal]
    payments: list[NamedTotal]
    stock: StockValue


class SheetOut(BaseModel):
    headings: list[str]
    rows: list[list[str]]


# ---- Sync -------------------------------------------------------------------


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
    categories: list[CategoryOut]
    channels: list[ChannelOut]
    products: list[ProductRow]
    variants: list[VariantOut]
    photos: list[PhotoOut]
    holds: list[HoldOut]
    photo_search: bool  # is finding a piece by its photo turned on
