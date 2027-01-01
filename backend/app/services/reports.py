"""The numbers on the sales page. Undone sales and returned pieces are left out."""
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.errors import Problem
from app.models import Channel, Place, Product, Sale, SaleItem, StockMove, Variant
from app.schemas import BestSeller, DayOut, NamedTotal, ReportOut, StockValue, now
from app.services.catalog import selling_price
from app.services.export import KENYA
from app.services.ops import Actor
from app.services.stock import variants_with_stock

MAX_DAYS = 366
BEST = 10


class Total:
    def __init__(self):
        self.pieces = self.cents = self.profit = self.no_cost = 0

    def add(self, qty: int, price: int, cost: int | None) -> None:
        self.pieces += qty
        self.cents += qty * price
        if cost is None:
            self.no_cost += qty  # nobody knows the profit on these
        else:
            self.profit += qty * (price - cost)


def sales_report(db: Session, actor: Actor, start: date | None, end: date | None) -> ReportOut:
    today = now().astimezone(KENYA).date()
    end = end or today
    start = start or end - timedelta(days=29)
    if not 0 <= (end - start).days < MAX_DAYS:
        raise Problem(422, "Pick at most one year")
    first = datetime.combine(start, time(), KENYA)
    last = datetime.combine(end + timedelta(days=1), time(), KENYA)
    in_period = (
        Sale.shop_id == actor.shop_id,
        Sale.status != "voided",
        Sale.happened_at >= first,
        Sale.happened_at < last,
    )
    back: dict[tuple[UUID, UUID], int] = defaultdict(int)
    for sale_id, variant_id, qty in db.execute(
        select(StockMove.ref_id, StockMove.variant_id, func.sum(StockMove.change))
        .join(Sale, (Sale.id == StockMove.ref_id) & (Sale.shop_id == StockMove.shop_id))
        .where(StockMove.kind == "return", *in_period)
        .group_by(StockMove.ref_id, StockMove.variant_id)
    ):
        back[sale_id, variant_id] = qty

    days = {start + timedelta(days=n): Total() for n in range((end - start).days + 1)}
    total, products = Total(), defaultdict(Total)
    channels, payments, places = defaultdict(Total), defaultdict(Total), defaultdict(Total)
    lines = (
        select(Sale, SaleItem, Variant.product_id)
        .join(SaleItem, (SaleItem.sale_id == Sale.id) & (SaleItem.shop_id == Sale.shop_id))
        .join(
            Variant,
            (Variant.id == SaleItem.variant_id) & (Variant.shop_id == SaleItem.shop_id),
        )
        .where(*in_period)
        .order_by(SaleItem.created_at, SaleItem.id)
    )
    for sale, item, product_id in db.execute(lines):
        came_back = min(item.qty, back[sale.id, item.variant_id])
        back[sale.id, item.variant_id] -= came_back
        qty = item.qty - came_back
        if not qty:
            continue
        for part in (
            total,
            days[sale.happened_at.astimezone(KENYA).date()],
            products[product_id],
            channels[sale.channel_id],
            payments[sale.payment_method],
            places[sale.place_id],
        ):
            part.add(qty, item.unit_price_cents, item.unit_cost_cents)

    names = dict(
        db.execute(select(Channel.id, Channel.name).where(Channel.shop_id == actor.shop_id)).all()
    )
    place_names = dict(
        db.execute(select(Place.id, Place.name).where(Place.shop_id == actor.shop_id)).all()
    )
    best = sorted(products.items(), key=lambda pair: (-pair[1].pieces, -pair[1].cents))[:BEST]

    def by_money(totals, name):
        rows = [
            NamedTotal(name=name(key), pieces=part.pieces, total_cents=part.cents)
            for key, part in totals.items()
        ]
        return sorted(rows, key=lambda row: -row.total_cents)

    return ReportOut(
        start=start,
        end=end,
        total_cents=total.cents,
        pieces=total.pieces,
        profit_cents=total.profit,
        pieces_without_cost=total.no_cost,
        days=[
            DayOut(day=day, total_cents=part.cents, pieces=part.pieces, profit_cents=part.profit)
            for day, part in days.items()
        ],
        best=[
            BestSeller(product_id=key, pieces=part.pieces, total_cents=part.cents)
            for key, part in best
        ],
        channels=by_money(channels, names.__getitem__),
        payments=by_money(payments, str),
        places=by_money(places, place_names.__getitem__),
        stock=stock_value(db, actor.shop_id),
    )


def stock_value(db: Session, shop_id: UUID) -> StockValue:
    value = StockValue(pieces=0, cost_cents=0, price_cents=0, without_cost=0, without_price=0)
    rows = db.execute(
        variants_with_stock(shop_id)
        .join(
            Product,
            (Product.id == Variant.product_id) & (Product.shop_id == Variant.shop_id),
        )
        .add_columns(Product)
        .where(Product.status == "active")
    )
    for variant, amount, _, product in rows:
        if amount <= 0:
            continue
        price = selling_price(product, variant)
        value.pieces += amount
        value.cost_cents += amount * (variant.avg_cost_cents or 0)
        value.price_cents += amount * (price or 0)
        value.without_cost += amount if variant.avg_cost_cents is None else 0
        value.without_price += amount if price is None else 0
    return value
