"""Reads a spreadsheet of existing stock, and makes an empty one to fill in.

Nothing is saved here. The app shows the rows first, and then adds the pieces
the same way as any other new piece.
"""
import csv
import zipfile
from datetime import date
from io import BytesIO, StringIO

import xlsxwriter
from openpyxl import load_workbook
from sqlalchemy.orm import Session

from app.errors import Problem
from app.services.catalog import list_categories
from app.services.ops import Actor

MAX_BYTES = 5_000_000
MAX_UNPACKED = 60_000_000  # an Excel file is a zip, and a tiny one can hide a huge one
MAX_ROWS = 2_000
MAX_COLUMNS = 40
MAX_TEXT = 200

HEADINGS = [
    "Name", "Category", "Selling price", "Buying price", "How many",
    "Size", "Colour", "Type", "Gender", "Metal",
]


def text(value) -> str:
    if value is None or isinstance(value, bool):
        return ""
    if isinstance(value, float):
        value = int(value) if value == int(value) else round(value, 3)
    if isinstance(value, date):
        value = value.isoformat()
    return " ".join(str(value).replace("\x00", "").split())[:MAX_TEXT]


def read_excel(data: bytes):
    with zipfile.ZipFile(BytesIO(data)) as packed:
        if sum(part.file_size for part in packed.infolist()) > MAX_UNPACKED:
            raise Problem(413, "This file is too big. Split it into smaller ones")
    book = load_workbook(BytesIO(data), read_only=True, data_only=True)
    try:
        page = book.worksheets[0]
        page.reset_dimensions()  # some programs write the wrong size in the file
        yield from page.iter_rows(values_only=True, max_col=MAX_COLUMNS)
    finally:
        book.close()


def read_csv(data: bytes):
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            words = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    first = words.partition("\n")[0]
    mark = max(",;\t", key=first.count)
    for row in csv.reader(StringIO(words), delimiter=mark):
        yield row[:MAX_COLUMNS]


def read(data: bytes) -> dict:
    """The headings, and every row that has something in it, all as text."""
    if not data:
        raise Problem(422, "This file is empty")
    if len(data) > MAX_BYTES:
        raise Problem(413, "This file is too big. The most is 5 MB")
    if data[:4] == b"\xd0\xcf\x11\xe0":
        raise Problem(422, "This is an old Excel file. Save it as .xlsx and try again")
    excel = data[:4] == b"PK\x03\x04"
    if not excel and b"\x00" in data[:1000]:
        raise Problem(422, "Pick an Excel (.xlsx) or CSV file")
    rows, empty = [], 0
    try:
        for row in read_excel(data) if excel else read_csv(data):
            cells = [text(value) for value in row]
            if any(cells):
                rows.append(cells)
                empty = 0
            else:
                empty += 1
            if len(rows) > MAX_ROWS + 1:
                raise Problem(413, f"The most is {MAX_ROWS} rows. Split the file")
            if empty > 1_000:
                break  # a sheet can go on for a million empty rows
    except Problem:
        raise
    except Exception as error:  # a broken file can fail in many ways
        raise Problem(422, "This file cannot be read. Save it as .xlsx and try again") from error
    if len(rows) < 2:
        raise Problem(422, "There is nothing to add. The first row should be the headings")
    width = max(max(i for i, cell in enumerate(row) if cell) for row in rows) + 1
    rows = [(row + [""] * width)[:width] for row in rows]
    return {"headings": rows[0], "rows": rows[1:]}


def template(db: Session, actor: Actor) -> bytes:
    names = [category.name for category in list_categories(db, actor.shop_id)]
    file = BytesIO()
    book = xlsxwriter.Workbook(file, {"in_memory": True, "strings_to_formulas": False})
    bold = book.add_format({"bold": True, "bg_color": "#F1F4EC", "bottom": 1})
    page = book.add_worksheet("Pieces")
    page.write_row(0, 0, HEADINGS, bold)
    page.freeze_panes(1, 0)
    page.set_column(0, 0, 32)
    page.set_column(1, len(HEADINGS) - 1, 15)
    lists = book.add_worksheet("Lists")
    lists.write_column(0, 0, names)
    lists.hide()
    page.data_validation(
        1, 1, MAX_ROWS, 1,
        {"validate": "list", "source": f"=Lists!$A$1:$A${len(names)}", "error_type": "warning"},
    )
    page.data_validation(
        1, 8, MAX_ROWS, 8,
        {"validate": "list", "source": ["Women", "Men", "Unisex"], "error_type": "warning"},
    )
    help_page = book.add_worksheet("How to fill it")
    help_page.set_column(0, 0, 100)
    help_page.write_column(0, 0, [
        "One row for each piece. Only Name and Category must be filled in.",
        "If a piece comes in several colours or sizes, give each one its own row with the same name.",
        "Prices are in shillings, like 1200.",
        "Type and Gender are for watches.",
        "Example:  Slim watch | Watches | 2500 | 1400 | 3 |  | Gold | Chain | Women |",
        "Example:  Slim watch | Watches | 2500 | 1400 | 1 |  | Black | Chain | Women |",
    ])
    book.close()
    return file.getvalue()
