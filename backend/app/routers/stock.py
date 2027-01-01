"""Everything that changes a count, plus alerts, sync and the Excel file."""
from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Body, Query, Response

from app.auth import Anyone, Db, Owner
from app.limits import FileTurn
from app.schemas import (
    AlertsOut,
    CloseHoldIn,
    CountIn,
    CountLineIn,
    CountLineOut,
    CountSessionOut,
    FinishIn,
    HoldIn,
    HoldOut,
    IntakeIn,
    IntakeOut,
    PullOut,
    PushIn,
    PushOut,
    ReportOut,
    ReturnIn,
    SaleIn,
    SaleOut,
    SheetOut,
    TransferIn,
    TransferOut,
    VoidIn,
)
from app.services import export, holds, importer, places, reports, sales, stock, sync
from app.services.ops import run_op

router = APIRouter()

# Far enough both ways, and the days around them can still be counted.
Day = Annotated[date, Query(ge=date(1900, 1, 1), le=date(2999, 12, 31))]
EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@router.post("/sales", response_model=SaleOut, tags=["sales"])
def add_sale(data: SaleIn, actor: Anyone, db: Db):
    work = lambda: sales.add_sale(db, actor, data)
    return run_op(db, actor, data.id, "sale", work).result


@router.post("/sales/{sale_id}/void", response_model=SaleOut, tags=["sales"])
def void_sale(sale_id: UUID, data: VoidIn, actor: Anyone, db: Db):
    work = lambda: sales.void_sale(db, actor, sale_id, data)
    return run_op(db, actor, data.id, "void_sale", work).result


@router.post("/sales/{sale_id}/returns", response_model=SaleOut, tags=["sales"])
def return_items(sale_id: UUID, data: ReturnIn, actor: Anyone, db: Db):
    work = lambda: sales.return_items(db, actor, sale_id, data)
    return run_op(db, actor, data.id, "return", work).result


@router.post("/holds", response_model=HoldOut, tags=["sales"])
def add_hold(data: HoldIn, actor: Anyone, db: Db):
    work = lambda: holds.add_hold(db, actor, data)
    return run_op(db, actor, data.id, "hold", work).result


@router.post("/holds/{hold_id}/close", response_model=HoldOut, tags=["sales"])
def close_hold(hold_id: UUID, data: CloseHoldIn, actor: Anyone, db: Db):
    work = lambda: holds.close_hold(db, actor, hold_id, data)
    return run_op(db, actor, data.id, "close_hold", work).result


@router.post("/intakes", response_model=IntakeOut, tags=["stock"])
def add_intake(data: IntakeIn, actor: Anyone, db: Db):
    work = lambda: sales.add_intake(db, actor, data)
    return run_op(db, actor, data.id, "intake", work).result


@router.post("/transfers", response_model=TransferOut, tags=["stock"])
def add_transfer(data: TransferIn, actor: Anyone, db: Db):
    work = lambda: places.add_transfer(db, actor, data)
    return run_op(db, actor, data.id, "transfer", work).result


@router.post("/counts", response_model=CountSessionOut, tags=["stock"])
def start_count(data: CountIn, actor: Owner, db: Db):
    work = lambda: sales.start_count(db, actor, data)
    return run_op(db, actor, data.id, "start_count", work).result


@router.post("/counts/{count_id}/lines", response_model=CountLineOut, tags=["stock"])
def count_line(count_id: UUID, data: CountLineIn, actor: Owner, db: Db):
    work = lambda: sales.count_line(db, actor, count_id, data)
    return run_op(db, actor, data.id, "count_line", work).result


@router.post("/counts/{count_id}/finish", response_model=CountSessionOut, tags=["stock"])
def finish_count(count_id: UUID, data: FinishIn, actor: Owner, db: Db):
    work = lambda: sales.finish_count(db, actor, count_id, data)
    return run_op(db, actor, data.id, "finish_count", work).result


@router.get("/alerts", tags=["stock"])
def alerts(actor: Anyone, db: Db) -> AlertsOut:
    return stock.alerts(db, actor.shop_id)


@router.post("/sync/push", tags=["sync"])
def push(data: PushIn, actor: Anyone, db: Db) -> PushOut:
    return sync.push(db, actor, data.ops)


@router.get("/sync/pull", tags=["sync"])
def pull(
    actor: Anyone, db: Db, since: Annotated[int, Query(ge=0, lt=2**63)] = 0
) -> PullOut:
    return sync.pull(db, actor, since)


@router.get("/export.xlsx", response_class=Response, tags=["export"], dependencies=[FileTurn])
def export_excel(actor: Owner, db: Db):
    return Response(
        export.export(db, actor),
        media_type=EXCEL,
        headers={"Content-Disposition": 'attachment; filename="stock.xlsx"'},
    )


@router.get("/reports/sales", tags=["reports"], dependencies=[FileTurn])
def sales_report(
    actor: Owner, db: Db, start: Day | None = None, end: Day | None = None
) -> ReportOut:
    return reports.sales_report(db, actor, start, end)


@router.post("/import/read", tags=["import"], dependencies=[FileTurn])
def read_sheet(
    actor: Owner, data: Annotated[bytes, Body(media_type="application/octet-stream")]
) -> SheetOut:
    """Turns a spreadsheet into rows of text. Saves nothing."""
    return importer.read(data)


@router.get("/import/template.xlsx", response_class=Response, tags=["import"])
def empty_sheet(actor: Owner, db: Db):
    return Response(
        importer.template(db, actor),
        media_type=EXCEL,
        headers={"Content-Disposition": 'attachment; filename="pieces.xlsx"'},
    )
