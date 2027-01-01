"""The tables from the migrations, as Python classes.

One class is one table, and one object is one row. The links between tables
and the rules live in the migrations, where the database enforces them.
"""
from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    BigInteger,
    DateTime,
    FetchedValue,
    Numeric,
    Text,
    cast,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, deferred, mapped_column
from sqlalchemy.types import UserDefinedType


class Base(DeclarativeBase):
    type_annotation_map = {
        datetime: DateTime(timezone=True),
        str: Text,
        Decimal: Numeric(10, 3),
    }


class HasId:
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class InShop(HasId):
    shop_id: Mapped[UUID]


class Synced(InShop):
    # The database fills this in. See migration 0003.
    change_seq: Mapped[int] = mapped_column(
        BigInteger, server_default=FetchedValue(), server_onupdate=FetchedValue()
    )


class Shop(HasId, Base):
    __tablename__ = "shops"

    name: Mapped[str]
    colour: Mapped[str | None]
    change_seq: Mapped[int] = mapped_column(BigInteger, server_default=FetchedValue())


class ShopPicture(InShop, Base):
    __tablename__ = "shop_pictures"

    kind: Mapped[str]
    content_type: Mapped[str]
    data: Mapped[bytes]


class User(InShop, Base):
    __tablename__ = "users"

    name: Mapped[str]
    phone: Mapped[str]
    pin_hash: Mapped[str]
    role: Mapped[str]
    active: Mapped[bool] = mapped_column(default=True)
    failed_logins: Mapped[int] = mapped_column(default=0)
    locked_until: Mapped[datetime | None]


class Login(Base):
    __tablename__ = "logins"

    token_hash: Mapped[str] = mapped_column(primary_key=True)
    shop_id: Mapped[UUID]
    user_id: Mapped[UUID]
    expires_at: Mapped[datetime]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Category(Synced, Base):
    __tablename__ = "categories"

    name: Mapped[str]
    code_prefix: Mapped[str]
    next_number: Mapped[int] = mapped_column(default=1)


class Product(Synced, Base):
    __tablename__ = "products"

    code: Mapped[str]
    name: Mapped[str]
    category_id: Mapped[UUID]
    price_mode: Mapped[str]
    price_cents: Mapped[int | None] = mapped_column(BigInteger)
    metal: Mapped[str | None]
    weight_g: Mapped[Decimal | None]
    purity: Mapped[str | None]
    kind: Mapped[str | None]
    gender: Mapped[str | None]
    one_of_a_kind: Mapped[bool] = mapped_column(default=False)
    status: Mapped[str] = mapped_column(default="active")
    notes: Mapped[str | None]


class Variant(Synced, Base):
    __tablename__ = "variants"

    product_id: Mapped[UUID]
    label: Mapped[str]
    size: Mapped[str | None]
    colour: Mapped[str | None]
    metal: Mapped[str | None]
    code: Mapped[str]
    low_level: Mapped[int] = mapped_column(default=1)
    price_cents: Mapped[int | None] = mapped_column(BigInteger)
    weight_g_override: Mapped[Decimal | None]
    avg_cost_cents: Mapped[int | None] = mapped_column(BigInteger)
    is_default: Mapped[bool] = mapped_column(default=False)
    # Not used any more: inventory has one for each place. It stays until no
    # older server is running.
    needs_check: Mapped[bool] = mapped_column(default=False)


class Photo(Synced, Base):
    __tablename__ = "photos"

    product_id: Mapped[UUID]
    object_key: Mapped[str]
    thumb_key: Mapped[str]
    bytes: Mapped[int]
    taken_at: Mapped[datetime | None]
    sort_order: Mapped[int] = mapped_column(default=0)
    is_cover: Mapped[bool] = mapped_column(default=False)
    colour: Mapped[str | None]  # empty: it shows the whole piece
    status: Mapped[str] = mapped_column(default="pending")


class Channel(Synced, Base):
    __tablename__ = "channels"

    name: Mapped[str]
    group: Mapped[str]
    sort_order: Mapped[int] = mapped_column(default=0)
    active: Mapped[bool] = mapped_column(default=True)


class Place(Synced, Base):
    __tablename__ = "places"

    name: Mapped[str]
    kind: Mapped[str]
    is_main: Mapped[bool] = mapped_column(default=False)
    active: Mapped[bool] = mapped_column(default=True)


class Inventory(Base):
    """A size is kept in this place. How many is the sum of its moves there."""

    __tablename__ = "inventory"

    shop_id: Mapped[UUID] = mapped_column(primary_key=True)
    variant_id: Mapped[UUID] = mapped_column(primary_key=True)
    place_id: Mapped[UUID] = mapped_column(primary_key=True)
    needs_check: Mapped[bool] = mapped_column(default=False)
    change_seq: Mapped[int] = mapped_column(BigInteger, server_default=FetchedValue())


class Transfer(InShop, Base):
    __tablename__ = "transfers"

    from_place_id: Mapped[UUID]
    to_place_id: Mapped[UUID]
    note: Mapped[str | None]
    user_id: Mapped[UUID]
    device_id: Mapped[str | None]
    happened_at: Mapped[datetime]


class Hold(Synced, Base):
    __tablename__ = "holds"

    variant_id: Mapped[UUID]
    place_id: Mapped[UUID]
    qty: Mapped[int]
    customer: Mapped[str]
    until: Mapped[datetime | None]
    status: Mapped[str] = mapped_column(default="open")
    user_id: Mapped[UUID]
    device_id: Mapped[str | None]
    happened_at: Mapped[datetime]
    closed_at: Mapped[datetime | None]


class Sale(InShop, Base):
    __tablename__ = "sales"

    happened_at: Mapped[datetime]
    total_cents: Mapped[int] = mapped_column(BigInteger)
    channel_id: Mapped[UUID]
    place_id: Mapped[UUID]
    payment_method: Mapped[str]
    mpesa_ref: Mapped[str | None]
    source_post: Mapped[str | None]
    status: Mapped[str] = mapped_column(default="done")
    void_reason: Mapped[str | None]
    user_id: Mapped[UUID]
    device_id: Mapped[str | None]


class SaleItem(InShop, Base):
    __tablename__ = "sale_items"

    sale_id: Mapped[UUID]
    variant_id: Mapped[UUID]
    qty: Mapped[int]
    unit_price_cents: Mapped[int] = mapped_column(BigInteger)
    unit_cost_cents: Mapped[int | None] = mapped_column(BigInteger)


class Intake(InShop, Base):
    __tablename__ = "intakes"

    supplier: Mapped[str | None]
    note: Mapped[str | None]
    happened_at: Mapped[datetime]
    status: Mapped[str] = mapped_column(default="done")
    user_id: Mapped[UUID]


class IntakeLine(InShop, Base):
    __tablename__ = "intake_lines"

    intake_id: Mapped[UUID]
    variant_id: Mapped[UUID]
    received_qty: Mapped[int]
    unit_cost_cents: Mapped[int | None] = mapped_column(BigInteger)


class StockMove(Base):
    __tablename__ = "stock_moves"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    shop_id: Mapped[UUID]
    variant_id: Mapped[UUID]
    place_id: Mapped[UUID]
    change: Mapped[int]
    kind: Mapped[str]
    reason: Mapped[str | None]
    ref_type: Mapped[str | None]
    ref_id: Mapped[UUID | None]
    unit_cost_cents: Mapped[int | None] = mapped_column(BigInteger)
    user_id: Mapped[UUID]
    device_id: Mapped[str | None]
    happened_at: Mapped[datetime]
    received_at: Mapped[datetime] = mapped_column(server_default=func.now())
    change_seq: Mapped[int] = mapped_column(BigInteger, server_default=FetchedValue())


class StockCount(InShop, Base):
    __tablename__ = "stock_counts"

    scope: Mapped[str]
    category_id: Mapped[UUID | None]
    place_id: Mapped[UUID]
    started_at: Mapped[datetime]
    finished_at: Mapped[datetime | None]
    user_id: Mapped[UUID]


class CountLine(InShop, Base):
    __tablename__ = "count_lines"

    count_id: Mapped[UUID]
    variant_id: Mapped[UUID]
    expected: Mapped[int]
    counted: Mapped[int]
    reason: Mapped[str | None]
    move_id: Mapped[UUID | None]
    happened_at: Mapped[datetime]


class ProcessedOp(Base):
    __tablename__ = "processed_ops"

    shop_id: Mapped[UUID] = mapped_column(primary_key=True)
    op_id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID]
    op_type: Mapped[str]
    received_at: Mapped[datetime] = mapped_column(server_default=func.now())
    result: Mapped[dict] = mapped_column(JSON)


# ---- Photo AI ---------------------------------------------------------------


class Vector(UserDefinedType):
    """A list of numbers, kept by the pgvector extension."""

    cache_ok = True

    def get_col_spec(self, **kw):
        return "vector"

    def bind_processor(self, dialect):
        return lambda numbers: "[" + ",".join(map(str, numbers)) + "]"

    def bind_expression(self, value):
        return cast(value, self)


class Job(InShop, Base):
    __tablename__ = "jobs"

    kind: Mapped[str]
    ref_id: Mapped[UUID]
    status: Mapped[str] = mapped_column(default="waiting")
    tries: Mapped[int] = mapped_column(default=0)
    run_after: Mapped[datetime] = mapped_column(server_default=func.now())
    error: Mapped[str | None]
    finished_at: Mapped[datetime | None]


class PhotoEmbedding(Base):
    __tablename__ = "photo_embeddings"

    shop_id: Mapped[UUID] = mapped_column(primary_key=True)
    model: Mapped[str] = mapped_column(primary_key=True)
    photo_id: Mapped[UUID] = mapped_column(primary_key=True)
    vector: Mapped[list[float]] = mapped_column(Vector)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Suggestion(InShop, Base):
    __tablename__ = "ai_suggestions"

    user_id: Mapped[UUID]
    kind: Mapped[str]
    status: Mapped[str] = mapped_column(default="waiting")
    photo: Mapped[bytes | None] = deferred(mapped_column())
    model: Mapped[str | None]
    took_ms: Mapped[int | None]
    said: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))
    answer: Mapped[str | None]
    product_id: Mapped[UUID | None]
    answered_at: Mapped[datetime | None]
