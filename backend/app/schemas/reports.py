"""The sales page and the spreadsheet."""
from datetime import date
from uuid import UUID

from pydantic import BaseModel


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
    places: list[NamedTotal]
    stock: StockValue


class SheetOut(BaseModel):
    headings: list[str]
    rows: list[list[str]]
