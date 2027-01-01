"""The Excel file: products, variants with counts, sales and moves."""
from datetime import datetime, timedelta, timezone
from io import BytesIO

import xlsxwriter
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Category,
    Channel,
    Hold,
    Place,
    Product,
    Sale,
    SaleItem,
    StockMove,
    User,
    Variant,
)
from app.services.catalog import selling_price
from app.services.ops import Actor
from app.services.stock import place_stock, variants_with_stock

KENYA = timezone(timedelta(hours=3))


def shillings(cents: int | None) -> float | None:
    return None if cents is None else cents / 100


def local(when: datetime) -> datetime:
    return when.astimezone(KENYA).replace(tzinfo=None)  # Excel has no time zones


def export(db: Session, actor: Actor) -> bytes:
    shop_id = actor.shop_id
    file = BytesIO()
    book = xlsxwriter.Workbook(
        file,
        {
            "in_memory": True,
            # Text stays text, so a name like "=1+1" is never run as a formula.
            "strings_to_formulas": False,
            "strings_to_urls": False,
            "default_date_format": "yyyy-mm-dd hh:mm",
        },
    )
    bold = book.add_format({"bold": True})

    def sheet(name, headings, rows):
        page = book.add_worksheet(name)
        page.write_row(0, 0, headings, bold)
        page.freeze_panes(1, 0)
        page.set_column(0, len(headings) - 1, 18)
        for number, row in enumerate(rows, start=1):
            page.write_row(number, 0, row)

    categories = {
        row.id: row.name
        for row in db.scalars(select(Category).where(Category.shop_id == shop_id))
    }
    channels = {
        row.id: row.name
        for row in db.scalars(select(Channel).where(Channel.shop_id == shop_id))
    }
    places = {
        row.id: row.name
        for row in db.scalars(select(Place).where(Place.shop_id == shop_id))
    }
    people = {
        row.id: row.name for row in db.scalars(select(User).where(User.shop_id == shop_id))
    }
    products = {
        row.id: row
        for row in db.scalars(
            select(Product).where(Product.shop_id == shop_id).order_by(Product.code)
        )
    }
    variants = list(db.execute(variants_with_stock(shop_id).order_by(Variant.code)))
    codes = {variant.id: variant.code for variant, _, _ in variants}
    names = {v.id: (products[v.product_id].name, v.label) for v, _, _ in variants}

    sheet(
        "Products",
        ["Code", "Name", "Category", "Price by", "Price (KSh)", "Metal",
         "Weight (g)", "Purity", "Type", "Gender", "Status", "Notes", "One of a kind"],
        (
            [p.code, p.name, categories[p.category_id], p.price_mode,
             shillings(p.price_cents), p.metal,
             None if p.weight_g is None else float(p.weight_g), p.purity, p.kind, p.gender, p.status,
             p.notes, "Yes" if p.one_of_a_kind else None]
            for p in products.values()
        ),
    )
    sheet(
        "Variants and counts",
        ["Code", "Product", "Label", "Size", "Colour", "Metal", "Count", "Status",
         "Low level", "Selling price (KSh)", "Average buying price (KSh)"],
        (
            [v.code, products[v.product_id].name, v.label, v.size, v.colour, v.metal,
             amount, status.replace("_", " "), v.low_level,
             shillings(selling_price(products[v.product_id], v)),
             shillings(v.avg_cost_cents)]
            for v, amount, status in variants
        ),
    )
    sheet(
        "Places",
        ["Code", "Product", "Label", "Place", "Count"],
        sorted(
            [codes[row.variant_id], names[row.variant_id][0], names[row.variant_id][1],
             places[row.place_id], row.on_hand]
            for row in db.execute(
                select(place_stock).where(
                    place_stock.c.shop_id == shop_id, place_stock.c.on_hand != 0
                )
            )
        ),
    )
    sheet(
        "Sales",
        ["When", "Item", "Pieces", "Price each (KSh)", "Total (KSh)",
         "Buying price each (KSh)", "Channel", "Payment", "M-Pesa code", "Status",
         "Undo reason", "Sold by", "Sale id", "Place"],
        (
            [local(s.happened_at), codes[i.variant_id], i.qty,
             shillings(i.unit_price_cents), shillings(i.qty * i.unit_price_cents),
             shillings(i.unit_cost_cents), channels[s.channel_id], s.payment_method,
             s.mpesa_ref, s.status, s.void_reason, people[s.user_id], str(s.id),
             places[s.place_id]]
            for s, i in db.execute(
                select(Sale, SaleItem)
                .join(
                    SaleItem,
                    (SaleItem.sale_id == Sale.id) & (SaleItem.shop_id == Sale.shop_id),
                )
                .where(Sale.shop_id == shop_id)
                .order_by(Sale.happened_at, Sale.id)
            )
        ),
    )
    sheet(
        "Reserved",
        ["Since", "Item", "Pieces", "Customer", "Until", "By", "Place"],
        (
            [local(h.happened_at), codes[h.variant_id], h.qty, h.customer,
             h.until and local(h.until), people[h.user_id], places[h.place_id]]
            for h in db.scalars(
                select(Hold)
                .where(Hold.shop_id == shop_id, Hold.status == "open")
                .order_by(Hold.happened_at)
            )
        ),
    )
    sheet(
        "Moves",
        ["When", "Item", "Change", "Kind", "Reason", "By", "Reached server", "Place"],
        (
            [local(m.happened_at), codes[m.variant_id], m.change, m.kind, m.reason,
             people[m.user_id], local(m.received_at), places[m.place_id]]
            for m in db.scalars(
                select(StockMove)
                .where(StockMove.shop_id == shop_id)
                .order_by(StockMove.happened_at, StockMove.change_seq)
            )
        ),
    )
    book.close()
    return file.getvalue()
