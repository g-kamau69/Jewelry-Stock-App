"""Reservations, watch details, the sales page and the spreadsheet."""
from io import BytesIO
from uuid import uuid4

import xlsxwriter
from openpyxl import load_workbook

from tests.conftest import at


def send(person, data, expect=200):
    answer = person.api.post(
        "/api/v1/import/read", content=data,
        headers=person.headers | {"Content-Type": "application/octet-stream"},
    )
    assert answer.status_code == expect, answer.text
    return answer.json()


def excel(*rows):
    file = BytesIO()
    book = xlsxwriter.Workbook(file, {"in_memory": True})
    page = book.add_worksheet()
    for number, row in enumerate(rows):
        page.write_row(number, 0, row)
    book.close()
    return file.getvalue()


class TestHolds:
    def test_a_hold_leaves_the_count_alone(self, owner, staff):
        variant = owner.variant(2)
        since = owner.get("/sync/pull")["next_since"]
        hold = staff.post("/holds", {"variant_id": variant, "customer": " Mary ", "until": at(24)})
        assert (hold["customer"], hold["status"], hold["qty"]) == ("Mary", "open", 1)
        assert owner.look(variant)[0] == 2
        assert owner.get(f"/sync/pull?since={since}")["holds"] == [hold]
        closed = owner.post(f"/holds/{hold['id']}/close", {"sold": True})
        assert closed["status"] == "sold"
        assert owner.post(f"/holds/{hold['id']}/close")["status"] == "sold"

    def test_other_shops_cannot_touch_it(self, owner, other_owner):
        variant = owner.variant(1)
        other_owner.post("/holds", {"variant_id": variant, "customer": "X"}, expect=404)
        hold = owner.post("/holds", {"variant_id": variant, "customer": "Mary"})
        other_owner.post(f"/holds/{hold['id']}/close", expect=404)
        assert other_owner.get("/sync/pull")["holds"] == []

    def test_from_a_phone(self, owner):
        variant, op = owner.variant(1), str(uuid4())
        about = {"user_id": str(owner.id), "happened_at": at(1)}
        ops = [
            {"op_id": op, "op_type": "hold", "payload": {"variant_id": variant, "customer": "Jo"}},
            {"op_id": str(uuid4()), "op_type": "close_hold", "payload": {"hold_id": op}},
        ]
        answer = owner.post("/sync/push", {"ops": [o | about for o in ops]})
        assert [r["status"] for r in answer["results"]] == ["ok", "ok"]
        assert answer["results"][1]["result"]["status"] == "released"


class TestWatches:
    def test_type_and_gender(self, owner):
        watch = owner.product(category_id=owner.category("WT"), kind="Chain", gender="women")
        assert (watch["code"], watch["kind"], watch["gender"]) == ("WT-0001", "Chain", "women")
        assert owner.patch(f"/products/{watch['id']}", {"gender": "men"})["gender"] == "men"
        owner.patch(f"/products/{watch['id']}", {"gender": "x"}, expect=422)


class TestSalesPage:
    def test_the_sums(self, owner):
        costed = owner.variant(10, unit_cost_cents=40000)
        other = owner.variant(5)
        sale = owner.sell(costed, 3, payment_method="cash")
        owner.post(f"/sales/{sale['id']}/returns", {"items": [{"variant_id": costed}], "happened_at": at(2)})
        owner.sell(other, 1, payment_method="mpesa", happened_at=at(24))
        undone = owner.sell(other, 4)
        owner.post(f"/sales/{undone['id']}/void")
        report = owner.get("/reports/sales?start=2027-01-08&end=2027-01-10")
        assert (report["pieces"], report["total_cents"]) == (3, 300000)
        assert (report["profit_cents"], report["pieces_without_cost"]) == (120000, 1)
        assert [d["total_cents"] for d in report["days"]] == [0, 200000, 100000]
        assert [b["pieces"] for b in report["best"]] == [2, 1]
        assert {p["name"]: p["total_cents"] for p in report["payments"]} == {"cash": 200000, "mpesa": 100000}
        assert report["stock"] == {
            "pieces": 12, "cost_cents": 320000, "price_cents": 1200000,
            "without_cost": 4, "without_price": 0,
        }

    def test_days_are_kenyan_days(self, owner):
        owner.sell(owner.variant(1), happened_at="2027-01-09T21:30:00Z")
        report = owner.get("/reports/sales?start=2027-01-09&end=2027-01-10")
        assert [d["pieces"] for d in report["days"]] == [0, 1]

    def test_only_the_owner_and_only_your_shop(self, owner, staff, other_owner):
        owner.sell(owner.variant(1))
        staff.get("/reports/sales", expect=403)
        report = other_owner.get("/reports/sales?start=2027-01-09&end=2027-01-10")
        assert (report["pieces"], report["stock"]["pieces"], report["best"]) == (0, 0, [])
        owner.get("/reports/sales?start=2020-01-01&end=2027-01-01", expect=422)
        owner.get("/reports/sales?start=2027-01-02&end=2027-01-01", expect=422)


class TestSpreadsheet:
    def test_excel_and_csv(self, owner):
        data = excel(["Name", "Price", ""], [], ["Slim  watch", 2500.0], ["Ring", 99.5])
        want = {"headings": ["Name", "Price"], "rows": [["Slim watch", "2500"], ["Ring", "99.5"]]}
        assert send(owner, data) == want
        assert send(owner, "\ufeffName;Price\nSlim watch;2500\nRing;99.5\n".encode()) == want

    def test_wrong_files(self, owner, staff):
        send(owner, b"PK\x03\x04 broken", 422)
        send(owner, b"\xd0\xcf\x11\xe0 old", 422)
        send(owner, b"\xff\xd8\xff\xe0\x00\x10JFIF", 422)
        send(owner, b"Name\n", 422)
        send(owner, b"Name\n" + b"x\n" * 2_100, 413)
        send(owner, b"x" * 5_000_001, 413)
        send(staff, b"Name\nx\n", 403)

    def test_the_empty_one_can_be_read_back(self, owner):
        book = load_workbook(BytesIO(owner.get("/import/template.xlsx")))
        assert [cell.value for cell in book["Pieces"][1]][:2] == ["Name", "Category"]
        assert "Watches" in [row[0].value for row in book["Lists"].iter_rows()]
