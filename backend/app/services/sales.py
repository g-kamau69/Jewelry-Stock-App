"""Sales, undo, returns, restocks and quick counts."""
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.errors import Problem
from app.models import (
    Category,
    Channel,
    CountLine,
    Intake,
    IntakeLine,
    Product,
    Sale,
    SaleItem,
    StockCount,
    StockMove,
)
from app.schemas import (
    CountIn,
    CountLineIn,
    CountLineOut,
    CountSessionOut,
    FinishIn,
    IntakeIn,
    IntakeOut,
    ReturnIn,
    SaleIn,
    SaleItemOut,
    SaleOut,
    VoidIn,
)
from app.services import stock
from app.services.catalog import find, selling_price
from app.services.ops import Actor
from app.services.places import pick_place

# ---- Sales ------------------------------------------------------------------


def add_sale(db: Session, actor: Actor, data: SaleIn) -> SaleOut:
    """Never refused for lack of stock: the count may go below zero."""
    place_id = pick_place(db, actor.shop_id, data.place_id)
    lines = []
    for item in data.items:
        variant = stock.get_variant(db, actor.shop_id, item.variant_id)
        product = find(db, Product, actor.shop_id, variant.product_id, "Product")
        price = item.unit_price_cents
        if price is None:
            price = selling_price(product, variant)
        if price is None:
            raise Problem(422, f"{variant.code} has no price. Type one")
        lines.append((variant, product, item.qty, price))
    sale = Sale(
        id=data.id,
        shop_id=actor.shop_id,
        happened_at=data.happened_at,
        total_cents=sum(qty * price for _, _, qty, price in lines),
        channel_id=pick_channel(db, actor.shop_id, data.channel_id),
        place_id=place_id,
        payment_method=data.payment_method,
        mpesa_ref=data.mpesa_ref,
        user_id=actor.user_id,
        device_id=data.device_id,
    )
    db.add(sale)
    db.flush()
    for variant, product, qty, price in lines:
        db.add(
            SaleItem(
                shop_id=actor.shop_id,
                sale_id=sale.id,
                variant_id=variant.id,
                qty=qty,
                unit_price_cents=price,
                unit_cost_cents=variant.avg_cost_cents,
            )
        )
        stock.add_move(
            db, actor, variant, place_id, "sale", -qty, data, "sale", sale.id,
            unit_cost_cents=variant.avg_cost_cents,
        )
        stock.flag_if_counted_since(db, variant, place_id, data.happened_at)
        if product.status == "archived":
            stock.set_check(db, variant, place_id, True)
    return sale_out(db, sale)


def pick_channel(db: Session, shop_id: UUID, channel_id: UUID | None) -> UUID:
    if channel_id is not None:
        # A hidden channel is fine: the sale may be from before it was hidden.
        return find(db, Channel, shop_id, channel_id, "Channel").id
    first = db.scalars(
        select(Channel.id)
        .where(Channel.shop_id == shop_id, Channel.active)
        .order_by(Channel.sort_order, Channel.name)
    ).first()
    if first is None:
        raise Problem(422, "Add a sales channel first")
    return first


def sale_items(db: Session, sale: Sale) -> list[SaleItem]:
    query = (
        select(SaleItem)
        .where(SaleItem.shop_id == sale.shop_id, SaleItem.sale_id == sale.id)
        .order_by(SaleItem.created_at, SaleItem.id)
    )
    return list(db.scalars(query))


def sale_out(db: Session, sale: Sale) -> SaleOut:
    db.flush()
    items = sale_items(db, sale)
    return SaleOut(
        id=sale.id,
        happened_at=sale.happened_at,
        total_cents=sale.total_cents,
        channel_id=sale.channel_id,
        place_id=sale.place_id,
        payment_method=sale.payment_method,
        mpesa_ref=sale.mpesa_ref,
        status=sale.status,
        void_reason=sale.void_reason,
        items=[SaleItemOut.model_validate(item) for item in items],
        counts=stock.counts(db, sale.shop_id, [item.variant_id for item in items]),
    )


def still_out(db: Session, sale: Sale) -> Counter:
    """For each variant of a sale: pieces sold and not brought back."""
    left = Counter()
    for item in sale_items(db, sale):
        left[item.variant_id] += item.qty
    returned = db.execute(
        select(StockMove.variant_id, func.sum(StockMove.change))
        .where(
            StockMove.shop_id == sale.shop_id,
            StockMove.ref_id == sale.id,
            StockMove.kind == "return",
        )
        .group_by(StockMove.variant_id)
    )
    for variant_id, qty in returned:
        left[variant_id] -= qty
    return left


def void_sale(db: Session, actor: Actor, sale_id: UUID, data: VoidIn) -> SaleOut:
    sale = find(db, Sale, actor.shop_id, sale_id, "Sale")
    if sale.status == "voided":
        return sale_out(db, sale)
    for variant_id, qty in still_out(db, sale).items():
        if qty > 0:  # a returned piece is already back in stock
            variant = stock.get_variant(db, actor.shop_id, variant_id)
            stock.add_move(
                db, actor, variant, sale.place_id, "void", qty, data, "sale", sale.id,
                data.reason,
            )
            # A count made after the sale may already have put it right.
            stock.flag_if_counted_since(db, variant, sale.place_id, sale.happened_at)
    sale.status = "voided"
    sale.void_reason = data.reason
    return sale_out(db, sale)


def return_items(db: Session, actor: Actor, sale_id: UUID, data: ReturnIn) -> SaleOut:
    sale = find(db, Sale, actor.shop_id, sale_id, "Sale")
    if sale.status == "voided":
        raise Problem(409, "This sale was undone, so nothing can come back")
    place_id = sale.place_id
    if data.place_id is not None:
        place_id = pick_place(db, actor.shop_id, data.place_id)
    left = still_out(db, sale)
    asked = Counter()
    for item in data.items:
        asked[item.variant_id] += item.qty
    for variant_id, qty in asked.items():
        variant = stock.get_variant(db, actor.shop_id, variant_id)
        if qty > left[variant_id]:
            raise Problem(422, "Cannot return more than was sold")
        stock.add_move(
            db, actor, variant, place_id, "return", qty, data, "sale", sale.id,
            data.reason,
        )
        stock.flag_if_counted_since(db, variant, place_id, data.happened_at)
    return sale_out(db, sale)


# ---- Restocks ---------------------------------------------------------------


def new_average(on_hand: int, old: int | None, qty: int, price: int) -> int:
    if on_hand <= 0 or old is None:
        return price
    average = Decimal(on_hand * old + qty * price) / (on_hand + qty)
    return int(average.quantize(Decimal(1), ROUND_HALF_UP))


def add_intake(db: Session, actor: Actor, data: IntakeIn) -> IntakeOut:
    place_id = pick_place(db, actor.shop_id, data.place_id)
    intake = Intake(
        id=data.id,
        shop_id=actor.shop_id,
        supplier=data.supplier,
        note=data.note,
        happened_at=data.happened_at,
        user_id=actor.user_id,
    )
    db.add(intake)
    db.flush()
    for line in data.lines:
        variant = stock.get_variant(db, actor.shop_id, line.variant_id)
        if line.unit_cost_cents is not None:
            variant.avg_cost_cents = new_average(
                stock.on_hand(db, variant),
                variant.avg_cost_cents,
                line.qty,
                line.unit_cost_cents,
            )
        db.add(
            IntakeLine(
                shop_id=actor.shop_id,
                intake_id=intake.id,
                variant_id=variant.id,
                received_qty=line.qty,
                unit_cost_cents=line.unit_cost_cents,
            )
        )
        stock.add_move(
            db, actor, variant, place_id, "intake", line.qty, data, "intake", intake.id,
            unit_cost_cents=line.unit_cost_cents,
        )
        stock.flag_if_counted_since(db, variant, place_id, data.happened_at)
        product = find(db, Product, actor.shop_id, variant.product_id, "Product")
        if product.one_of_a_kind and stock.on_hand(db, variant) > 1:
            stock.set_check(db, variant, place_id, True)
    ids = [line.variant_id for line in data.lines]
    return IntakeOut(id=intake.id, counts=stock.counts(db, actor.shop_id, ids))


# ---- Quick counts -----------------------------------------------------------


def start_count(db: Session, actor: Actor, data: CountIn) -> CountSessionOut:
    if data.category_id:
        find(db, Category, actor.shop_id, data.category_id, "Category")
    count = StockCount(
        id=data.id,
        shop_id=actor.shop_id,
        scope="category" if data.category_id else "all",
        category_id=data.category_id,
        place_id=pick_place(db, actor.shop_id, data.place_id),
        started_at=data.happened_at,
        user_id=actor.user_id,
    )
    db.add(count)
    db.flush()
    return count_out(db, count)


def count_out(db: Session, count: StockCount) -> CountSessionOut:
    counted, fixed, net = db.execute(
        select(
            func.count(CountLine.variant_id.distinct()),
            func.count(CountLine.move_id),
            func.coalesce(func.sum(CountLine.counted - CountLine.expected), 0),
        ).where(CountLine.shop_id == count.shop_id, CountLine.count_id == count.id)
    ).one()
    return CountSessionOut(
        id=count.id,
        finished=count.finished_at is not None,
        counted=counted,
        fixed=fixed,
        net_change=net,
    )


def count_line(
    db: Session, actor: Actor, count_id: UUID, data: CountLineIn
) -> CountLineOut:
    """Confirm or fix one variant, in the place of this count.

    The fix is the difference the owner saw: counted minus expected. So a sale
    made after the count still takes its piece off, whichever arrives first.
    """
    count = find(db, StockCount, actor.shop_id, count_id, "Count")
    if count.finished_at is not None:
        raise Problem(409, "This count is already finished")
    variant = stock.get_variant(db, actor.shop_id, data.variant_id)
    if data.counted != data.expected and data.reason is None:
        raise Problem(422, "A fix needs a reason")

    # If the phone's number was out of date, the owner should look again.
    before = stock.on_hand(db, variant, count.place_id, data.happened_at)
    out_of_date = before != data.expected
    move = None
    if data.counted != data.expected:
        move = stock.add_move(
            db, actor, variant, count.place_id, "fix", data.counted - data.expected,
            data, "count", count.id, data.reason,
        )
    stock.set_check(db, variant, count.place_id, out_of_date)
    stock.flag_if_counted_since(db, variant, count.place_id, data.happened_at)
    line = CountLine(
        shop_id=actor.shop_id,
        count_id=count.id,
        move_id=move.id if move else None,
        **data.model_dump(exclude={"device_id"}),
    )
    db.add(line)
    [now] = stock.counts(db, actor.shop_id, [variant.id])
    return CountLineOut(id=line.id, move_id=line.move_id, count=now)


def finish_count(
    db: Session, actor: Actor, count_id: UUID, data: FinishIn
) -> CountSessionOut:
    count = find(db, StockCount, actor.shop_id, count_id, "Count")
    if count.finished_at is None:
        count.finished_at = data.happened_at
        db.flush()
    return count_out(db, count)
