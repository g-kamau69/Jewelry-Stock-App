"""Categories, products, variants, channels and photos."""
import re
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.errors import Problem, not_found
from app.models import Category, Channel, Inventory, Photo, Product, StockMove, Variant
from app.schemas import (
    AddVariantIn,
    CategoryIn,
    CategoryOut,
    ChannelEdit,
    ChannelIn,
    ChannelOut,
    PhotoEdit,
    PhotoIn,
    PhotoOut,
    ProductEdit,
    ProductIn,
    ProductLine,
    ProductOut,
    ProductRow,
    UploadOut,
    VariantEdit,
    VariantFields,
    VariantIn,
    VariantOut,
    now,
)
from app.services import photo_search, stock, storage
from app.services.ops import Actor
from app.services.places import pick_place

MAX_PHOTOS = 20  # enough for a few of each colour


def find(db: Session, model, shop_id: UUID, row_id: UUID, what: str):
    row = db.scalars(
        select(model).where(model.shop_id == shop_id, model.id == row_id)
    ).first()
    if row is None:
        raise not_found(what)
    return row


def apply(row, edit) -> None:
    """Change only the fields that were sent."""
    for field, value in edit.model_dump(exclude_unset=True).items():
        setattr(row, field, value)


# ---- Categories and channels ------------------------------------------------


def list_categories(db: Session, shop_id: UUID) -> list[Category]:
    query = select(Category).where(Category.shop_id == shop_id).order_by(Category.name)
    return list(db.scalars(query))


def add_category(db: Session, actor: Actor, data: CategoryIn) -> CategoryOut:
    taken = select(Category.id).where(
        Category.shop_id == actor.shop_id, Category.code_prefix == data.code_prefix
    )
    if db.scalar(taken):
        raise Problem(409, f"The code {data.code_prefix} is already used")
    category = Category(shop_id=actor.shop_id, **data.model_dump())
    db.add(category)
    db.flush()
    return CategoryOut.model_validate(category)


def list_channels(db: Session, shop_id: UUID) -> list[Channel]:
    query = (
        select(Channel)
        .where(Channel.shop_id == shop_id)
        .order_by(Channel.sort_order, Channel.name)
    )
    return list(db.scalars(query))


def add_channel(db: Session, actor: Actor, data: ChannelIn) -> ChannelOut:
    channel = Channel(shop_id=actor.shop_id, **data.model_dump())
    db.add(channel)
    db.flush()
    return ChannelOut.model_validate(channel)


def edit_channel(
    db: Session, actor: Actor, channel_id: UUID, data: ChannelEdit
) -> ChannelOut:
    channel = find(db, Channel, actor.shop_id, channel_id, "Channel")
    apply(channel, data)
    db.flush()
    return ChannelOut.model_validate(channel)


# ---- Reading products -------------------------------------------------------


def selling_price(product: Product, variant: Variant) -> int | None:
    if variant.price_cents is not None:
        return variant.price_cents
    if product.price_mode == "weight" and product.price_cents is not None:
        grams = variant.weight_g_override or product.weight_g
        price = Decimal(product.price_cents) * grams
        return int(price.quantize(Decimal(1), ROUND_HALF_UP))
    return product.price_cents


def variants_out(db: Session, actor: Actor, *filters) -> list[VariantOut]:
    query = (
        stock.variants_with_stock(actor.shop_id)
        .join(
            Product,
            (Product.id == Variant.product_id) & (Product.shop_id == Variant.shop_id),
        )
        .add_columns(Product)
        .where(*filters)
        .order_by(Variant.created_at, Variant.code)
    )
    rows = db.execute(query).all()
    places = stock.count_by_place(db, actor.shop_id, [row[0].id for row in rows])
    return [
        VariantOut(
            id=variant.id,
            product_id=product.id,
            code=variant.code,
            label=variant.label,
            size=variant.size,
            colour=variant.colour,
            metal=variant.metal,
            low_level=variant.low_level,
            is_default=variant.is_default,
            price_cents=variant.price_cents,
            selling_price_cents=selling_price(product, variant),
            weight_g_override=variant.weight_g_override,
            avg_cost_cents=variant.avg_cost_cents if actor.is_owner else None,
            on_hand=amount,
            status=status,
            places=places.get(variant.id, []),
        )
        for variant, amount, status, product in rows
    ]


def photo_out(photo: Photo, full: bool = False) -> PhotoOut:
    ready = photo.status == "uploaded"
    return PhotoOut(
        id=photo.id,
        product_id=photo.product_id,
        sort_order=photo.sort_order,
        is_cover=photo.is_cover,
        colour=photo.colour,
        status=photo.status,
        thumb_url=storage.view_link(photo.thumb_key) if ready else None,
        url=storage.view_link(photo.object_key) if ready and full else None,
    )


def live_photos(db: Session, shop_id: UUID, product_id: UUID) -> list[Photo]:
    query = (
        select(Photo)
        .where(
            Photo.shop_id == shop_id,
            Photo.product_id == product_id,
            Photo.status != "removed",
        )
        .order_by(Photo.sort_order, Photo.created_at)
    )
    return list(db.scalars(query))


def product_out(db: Session, actor: Actor, product_id: UUID) -> ProductOut:
    db.flush()
    product = find(db, Product, actor.shop_id, product_id, "Product")
    photos = live_photos(db, actor.shop_id, product_id)
    return ProductOut(
        **dict(ProductRow.model_validate(product)),
        variants=variants_out(db, actor, Variant.product_id == product_id),
        photos=[photo_out(photo, full=True) for photo in photos],
    )


def list_products(
    db: Session,
    actor: Actor,
    q: str | None,
    category: UUID | None,
    status: str | None,
    since: int,
    limit: int,
    offset: int,
) -> list[ProductLine]:
    query = select(Product).where(Product.shop_id == actor.shop_id)
    if status == "archived":
        query = query.where(Product.status == "archived")
    else:
        query = query.where(Product.status == "active")
    if status in ("sold_out", "low", "check"):
        matching = (
            stock.variants_with_stock(actor.shop_id)
            .where(stock.STATUS == status)
            .with_only_columns(Variant.product_id)
        )
        query = query.where(Product.id.in_(matching))
    if q:
        query = query.where(
            or_(
                Product.code.icontains(q, autoescape=True),
                Product.name.icontains(q, autoescape=True),
            )
        )
    if category:
        query = query.where(Product.category_id == category)
    if since:
        # Changed itself, or one of its sizes did, or a count did.
        sizes = select(Variant.product_id).where(
            Variant.shop_id == actor.shop_id, changed_since(actor.shop_id, since)
        )
        query = query.where(or_(Product.change_seq > since, Product.id.in_(sizes)))
    products = list(
        db.scalars(query.order_by(Product.code).limit(limit).offset(offset))
    )
    ids = [product.id for product in products]
    variants: dict[UUID, list[VariantOut]] = {}
    for variant in variants_out(db, actor, Variant.product_id.in_(ids)):
        variants.setdefault(variant.product_id, []).append(variant)
    covers = {
        photo.product_id: photo_out(photo).thumb_url
        for photo in db.scalars(
            select(Photo).where(
                Photo.shop_id == actor.shop_id,
                Photo.product_id.in_(ids),
                Photo.is_cover,
            )
        )
    }
    return [
        ProductLine(
            id=product.id,
            code=product.code,
            name=product.name,
            category_id=product.category_id,
            status=product.status,
            cover_thumb_url=covers.get(product.id),
            variants=variants.get(product.id, []),
        )
        for product in products
    ]


def changed_since(shop_id: UUID, since: int):
    """True for a variant that changed, or whose count did."""
    moved = select(StockMove.variant_id).where(
        StockMove.shop_id == shop_id, StockMove.change_seq > since
    )
    kept = select(Inventory.variant_id).where(
        Inventory.shop_id == shop_id, Inventory.change_seq > since
    )
    return or_(
        Variant.change_seq > since, Variant.id.in_(moved), Variant.id.in_(kept)
    )


# ---- Changing products ------------------------------------------------------


def check_weight(product: Product) -> None:
    if product.price_mode == "weight" and not (product.weight_g and product.purity):
        raise Problem(422, "Weight and purity are required when selling by weight")


def check_one_of_a_kind(product: Product, sizes: int, most: int = 0) -> None:
    if product.one_of_a_kind and (sizes > 1 or most > 1):
        raise Problem(422, "A one of a kind piece has one size and a count of 1")


def add_product(db: Session, actor: Actor, data: ProductIn) -> ProductOut:
    category = find(db, Category, actor.shop_id, data.category_id, "Category")
    product = Product(
        shop_id=actor.shop_id,
        code=f"{category.code_prefix}-{category.next_number:04d}",
        **data.model_dump(exclude={"variants", "place_id", "happened_at", "device_id"}),
    )
    check_weight(product)
    most = max((variant.opening_count for variant in data.variants), default=0)
    check_one_of_a_kind(product, len(data.variants), most)
    category.next_number += 1
    db.add(product)
    db.flush()
    # The one "Standard" variant reuses the product's own id.
    for variant in data.variants or [VariantIn(id=data.id)]:
        make_variant(db, actor, product, variant.id, variant, data)
    return product_out(db, actor, product.id)


def add_variant(
    db: Session, actor: Actor, product_id: UUID, data: AddVariantIn
) -> ProductOut:
    product = find(db, Product, actor.shop_id, product_id, "Product")
    make_variant(db, actor, product, data.id, data, data)
    return product_out(db, actor, product.id)


def make_variant(
    db: Session,
    actor: Actor,
    product: Product,
    variant_id: UUID,
    data: VariantFields,
    action: ProductIn | AddVariantIn,
) -> None:
    taken = set(
        db.scalars(
            select(Variant.code).where(
                Variant.shop_id == actor.shop_id, Variant.product_id == product.id
            )
        )
    )
    check_one_of_a_kind(product, len(taken) + 1, data.opening_count)
    code = variant_code(product.code, data, taken)
    variant = Variant(
        id=variant_id,
        shop_id=actor.shop_id,
        product_id=product.id,
        label=data.label or variant_label(data),
        code=code,
        is_default=code == product.code,
        # Keeps the sizes in the order they were typed.
        created_at=now(),
        avg_cost_cents=data.unit_cost_cents,
        **data.model_dump(
            include={
                "size", "colour", "metal", "price_cents", "weight_g_override"
            }
        ),
        # Running low means nothing when there is only one.
        low_level=0 if product.one_of_a_kind else data.low_level,
    )
    db.add(variant)
    db.flush()
    if data.opening_count:
        stock.add_move(
            db,
            actor,
            variant,
            pick_place(db, actor.shop_id, action.place_id),
            "opening",
            data.opening_count,
            action,
            ref_type="product",
            ref_id=product.id,
            unit_cost_cents=data.unit_cost_cents,
        )


def real_size(data: VariantFields) -> str | None:
    return data.size if data.size and data.size.lower() != "one size" else None


def variant_label(data: VariantFields) -> str:
    """S Gold. "One size" says nothing next to a colour, so it is left out."""
    size = real_size(data) if data.colour else data.size
    return " ".join(filter(None, [size, data.colour, data.metal])) or "Standard"


def variant_code(product_code: str, data: VariantFields, taken: set[str]) -> str:
    """NK-0042-S, NK-0042-S-GOLD or NK-0042-GOLD. No size or colour: NK-0042.

    A second one that would get the same code gets a number: NK-0042-S2.
    """
    names = [name for name in (real_size(data), data.colour) if name]
    if not names and product_code not in taken:
        return product_code
    names = names or [data.metal or data.label or "V"]
    endings = [re.sub(r"[^A-Z0-9]", "", name.upper())[:8] for name in names]
    ending = "-".join(filter(None, endings)) or "V"
    code, number = f"{product_code}-{ending}", 2
    while code in taken:
        code, number = f"{product_code}-{ending}{number}", number + 1
    return code


def edit_product(
    db: Session, actor: Actor, product_id: UUID, data: ProductEdit
) -> ProductOut:
    product = find(db, Product, actor.shop_id, product_id, "Product")
    if data.category_id:
        find(db, Category, actor.shop_id, data.category_id, "Category")
    with db.no_autoflush:
        apply(product, data)
        check_weight(product)
    if data.one_of_a_kind:
        sizes = variants_out(db, actor, Variant.product_id == product.id)
        check_one_of_a_kind(product, len(sizes), max(size.on_hand for size in sizes))
        for size in sizes:
            stock.get_variant(db, actor.shop_id, size.id).low_level = 0
    return product_out(db, actor, product.id)


def edit_variant(
    db: Session, actor: Actor, variant_id: UUID, data: VariantEdit
) -> VariantOut:
    variant = stock.get_variant(db, actor.shop_id, variant_id)
    before = variant.colour
    apply(variant, data)
    db.flush()
    if before and before != variant.colour:
        move_photos(db, variant, before)
    return variants_out(db, actor, Variant.id == variant.id)[0]


# ---- Photos -----------------------------------------------------------------


def known_colour(
    db: Session, shop_id: UUID, product_id: UUID, colour: str | None
) -> str | None:
    """The colour the way the piece spells it, or None if it has no such colour."""
    if not colour:
        return None
    query = (
        select(Variant.colour)
        .where(
            Variant.shop_id == shop_id,
            Variant.product_id == product_id,
            Variant.colour.is_not(None),
        )
        .order_by(Variant.created_at, Variant.code)
    )
    colours = list(db.scalars(query))
    if colour in colours:
        return colour
    same = (known for known in colours if known.lower() == colour.lower())
    return next(same, None)


def move_photos(db: Session, variant: Variant, before: str) -> None:
    """A colour got a new name, so its photos follow. While another size still
    has the old colour, they stay with that one."""
    shop_id, product_id = variant.shop_id, variant.product_id
    if known_colour(db, shop_id, product_id, before):
        return
    for photo in live_photos(db, shop_id, product_id):
        if photo.colour and photo.colour.lower() == before.lower():
            photo.colour = variant.colour
    db.flush()


def start_upload(db: Session, actor: Actor, data: PhotoIn) -> UploadOut:
    """Safe to call again: the phone gets fresh links for the same photo."""
    find(db, Product, actor.shop_id, data.product_id, "Product")
    # The colour can be renamed while the photo waits on a phone. The photo is
    # worth more than its colour, so it is saved without one.
    colour = known_colour(db, actor.shop_id, data.product_id, data.colour)
    photo = db.get(Photo, data.id)
    if photo is None:
        photos = live_photos(db, actor.shop_id, data.product_id)
        if len(photos) >= MAX_PHOTOS:
            raise Problem(422, f"A product can have {MAX_PHOTOS} photos")
        folder = f"shops/{actor.shop_id}/{data.product_id}"
        photo = Photo(
            shop_id=actor.shop_id,
            object_key=f"{folder}/{data.id}.jpg",
            thumb_key=f"{folder}/{data.id}_thumb.jpg",
            is_cover=not any(other.is_cover for other in photos),
            colour=colour,
            **data.model_dump(exclude={"thumb_bytes", "colour"}),
        )
        db.add(photo)
        db.flush()
    elif (photo.shop_id, photo.product_id) != (actor.shop_id, data.product_id):
        raise Problem(409, "This id is already used")
    elif photo.status != "pending":
        raise Problem(409, "This photo is already saved")
    else:
        photo.colour = colour  # she may have picked another one since
        db.flush()
    return UploadOut(
        photo=photo_out(photo),
        upload_url=storage.upload_link(photo.object_key, data.bytes),
        thumb_upload_url=storage.upload_link(photo.thumb_key, data.thumb_bytes),
        content_type=storage.CONTENT_TYPE,
    )


def get_photo(db: Session, actor: Actor, photo_id: UUID) -> Photo:
    photo = find(db, Photo, actor.shop_id, photo_id, "Photo")
    if photo.status == "removed":
        raise not_found("Photo")
    return photo


def confirm_photo(db: Session, actor: Actor, photo_id: UUID) -> PhotoOut:
    photo = get_photo(db, actor, photo_id)
    photo.status = "uploaded"
    db.flush()
    photo_search.photo_saved(db, photo)
    return photo_out(photo)


def edit_photo(
    db: Session, actor: Actor, photo_id: UUID, data: PhotoEdit
) -> PhotoOut:
    photo = get_photo(db, actor, photo_id)
    if data.colour:
        data.colour = known_colour(db, actor.shop_id, photo.product_id, data.colour)
        if data.colour is None:
            raise Problem(422, "This piece does not come in that colour")
    if data.is_cover:
        # The old cover goes first: the database allows one per product.
        for other in live_photos(db, actor.shop_id, photo.product_id):
            other.is_cover = False
        db.flush()
    apply(photo, data)
    db.flush()
    return photo_out(photo)


def remove_photo(db: Session, actor: Actor, photo_id: UUID) -> PhotoOut:
    photo = get_photo(db, actor, photo_id)
    was_cover = photo.is_cover
    photo.status = "removed"
    photo.is_cover = False
    db.flush()
    left = live_photos(db, actor.shop_id, photo.product_id)
    if was_cover and left:
        left[0].is_cover = True
        db.flush()
    return photo_out(photo)
