"""Categories, channels, products, variants and photos."""
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query

from app.auth import Anyone, Db, Owner
from app.schemas import (
    AddVariantIn,
    CategoryIn,
    CategoryOut,
    ChannelEdit,
    ChannelIn,
    ChannelOut,
    MoveOut,
    PhotoEdit,
    PhotoIn,
    PhotoOut,
    PlaceEdit,
    PlaceIn,
    PlaceOut,
    ProductEdit,
    ProductIn,
    ProductLine,
    ProductOut,
    UploadOut,
    VariantEdit,
    VariantOut,
)
from app.services import catalog, places, stock
from app.services.ops import run_op

router = APIRouter()


@router.get("/categories", response_model=list[CategoryOut], tags=["lists"])
def categories(actor: Anyone, db: Db):
    return catalog.list_categories(db, actor.shop_id)


@router.post("/categories", response_model=CategoryOut, tags=["lists"])
def add_category(data: CategoryIn, actor: Owner, db: Db):
    work = lambda: catalog.add_category(db, actor, data)
    return run_op(db, actor, data.id, "add_category", work).result


@router.get("/channels", response_model=list[ChannelOut], tags=["lists"])
def channels(actor: Anyone, db: Db):
    return catalog.list_channels(db, actor.shop_id)


@router.post("/channels", response_model=ChannelOut, tags=["lists"])
def add_channel(data: ChannelIn, actor: Owner, db: Db):
    work = lambda: catalog.add_channel(db, actor, data)
    return run_op(db, actor, data.id, "add_channel", work).result


@router.patch("/channels/{channel_id}", response_model=ChannelOut, tags=["lists"])
def edit_channel(channel_id: UUID, data: ChannelEdit, actor: Owner, db: Db):
    work = lambda: catalog.edit_channel(db, actor, channel_id, data)
    return run_op(db, actor, None, "edit_channel", work).result


@router.get("/places", response_model=list[PlaceOut], tags=["lists"])
def list_places(actor: Anyone, db: Db):
    return places.list_places(db, actor.shop_id)


@router.post("/places", response_model=PlaceOut, tags=["lists"])
def add_place(data: PlaceIn, actor: Owner, db: Db):
    work = lambda: places.add_place(db, actor, data)
    return run_op(db, actor, data.id, "add_place", work).result


@router.patch("/places/{place_id}", response_model=PlaceOut, tags=["lists"])
def edit_place(place_id: UUID, data: PlaceEdit, actor: Owner, db: Db):
    work = lambda: places.edit_place(db, actor, place_id, data)
    return run_op(db, actor, None, "edit_place", work).result


@router.get("/products", tags=["products"])
def products(
    actor: Anyone,
    db: Db,
    q: Annotated[str | None, Query(max_length=100, pattern=r"^[^\x00]*$")] = None,
    category: UUID | None = None,
    status: Literal["sold_out", "low", "check", "archived"] | None = None,
    since: Annotated[int, Query(ge=0, lt=2**63)] = 0,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0, lt=2**31)] = 0,
) -> list[ProductLine]:
    return catalog.list_products(db, actor, q, category, status, since, limit, offset)


@router.get("/products/{product_id}", tags=["products"])
def product(product_id: UUID, actor: Anyone, db: Db) -> ProductOut:
    return catalog.product_out(db, actor, product_id)


@router.post("/products", response_model=ProductOut, tags=["products"])
def add_product(data: ProductIn, actor: Anyone, db: Db):
    work = lambda: catalog.add_product(db, actor, data)
    return run_op(db, actor, data.id, "create_product", work).result


@router.patch("/products/{product_id}", response_model=ProductOut, tags=["products"])
def edit_product(product_id: UUID, data: ProductEdit, actor: Owner, db: Db):
    work = lambda: catalog.edit_product(db, actor, product_id, data)
    return run_op(db, actor, None, "edit_product", work).result


@router.post(
    "/products/{product_id}/variants", response_model=ProductOut, tags=["products"]
)
def add_variant(product_id: UUID, data: AddVariantIn, actor: Anyone, db: Db):
    work = lambda: catalog.add_variant(db, actor, product_id, data)
    return run_op(db, actor, data.id, "add_variant", work).result


@router.patch("/variants/{variant_id}", response_model=VariantOut, tags=["products"])
def edit_variant(variant_id: UUID, data: VariantEdit, actor: Owner, db: Db):
    work = lambda: catalog.edit_variant(db, actor, variant_id, data)
    return run_op(db, actor, None, "edit_variant", work).result


@router.get(
    "/variants/{variant_id}/moves", response_model=list[MoveOut], tags=["products"]
)
def variant_moves(variant_id: UUID, actor: Anyone, db: Db):
    return stock.list_moves(db, actor.shop_id, variant_id)


@router.post("/photos/upload-url", response_model=UploadOut, tags=["photos"])
def start_upload(data: PhotoIn, actor: Anyone, db: Db):
    # No op id: a resend must get fresh links, not the old ones.
    work = lambda: catalog.start_upload(db, actor, data)
    return run_op(db, actor, None, "start_upload", work).result


@router.post("/photos/{photo_id}/confirm", response_model=PhotoOut, tags=["photos"])
def confirm_photo(photo_id: UUID, actor: Anyone, db: Db):
    work = lambda: catalog.confirm_photo(db, actor, photo_id)
    return run_op(db, actor, None, "confirm_photo", work).result


@router.patch("/photos/{photo_id}", response_model=PhotoOut, tags=["photos"])
def edit_photo(photo_id: UUID, data: PhotoEdit, actor: Anyone, db: Db):
    work = lambda: catalog.edit_photo(db, actor, photo_id, data)
    return run_op(db, actor, None, "edit_photo", work).result


@router.delete("/photos/{photo_id}", response_model=PhotoOut, tags=["photos"])
def remove_photo(photo_id: UUID, actor: Owner, db: Db):
    work = lambda: catalog.remove_photo(db, actor, photo_id)
    return run_op(db, actor, None, "remove_photo", work).result
