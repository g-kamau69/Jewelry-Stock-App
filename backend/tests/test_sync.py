"""Offline sync, photos, the Excel file, and many phones at once."""
import random
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from uuid import NAMESPACE_OID, uuid4, uuid5

import openpyxl
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.schemas import ProductIn, SaleIn, SaleItemIn, now
from app.services import catalog, sales
from app.services.ops import Actor, run_op
from app.services.shops import open_shop
from conftest import alembic_config, at, command, new_database
from settings import database_url


def make_op(person, op_type, payload, hours=1, **other):
    return {
        "op_id": str(uuid4()), "op_type": op_type, "payload": payload,
        "user_id": str(person.id), "device_id": "phone-1", "happened_at": at(hours),
    } | other


def sale_op(person, variant, qty=1, **other):
    item = {"variant_id": variant, "qty": qty, "unit_price_cents": 5000}
    return make_op(person, "sale", {"items": [item]}, **other)


def push(person, *ops):
    results = person.call("POST", "/sync/push", {"ops": list(ops)})["results"]
    return [result["status"] for result in results]


class TestPush:
    def test_outbox_sent_twice_changes_nothing(self, owner):
        product, variant = str(uuid4()), str(uuid4())
        new = {"category_id": owner.category(), "name": "Chain"}
        new["variants"] = [{"id": variant, "opening_count": 5}]
        ops = [
            make_op(owner, "create_product", new, op_id=product),
            sale_op(owner, variant),
            sale_op(owner, variant, qty=2),
        ]
        ops.append(make_op(owner, "void_sale", {"sale_id": ops[1]["op_id"]}))
        assert push(owner, *ops) == ["ok"] * 4
        assert push(owner, *ops) == ["duplicate"] * 4
        assert owner.look(variant)[0] == 3

    def test_a_bad_op_does_not_stop_the_others(self, owner):
        variant = owner.variant(5)
        good = sale_op(owner, variant)
        assert push(
            owner,
            {},
            {"op_id": 7},
            make_op(owner, "dance", {}),
            make_op(owner, "sale", {"items": "x"}),
            make_op(owner, "void_sale", {}),
            sale_op(owner, str(uuid4())),
            make_op(owner, "intake", {"lines": [{"variant_id": variant, "qty": 1,
                                                 "unit_cost_cents": 10**30}]}),
            good,
        ) == ["rejected"] * 7 + ["ok"]
        assert owner.look(variant)[0] == 4

    def test_rejected_op_can_be_sent_again(self, owner):
        op = make_op(owner, "edit_product", {"product_id": str(uuid4()), "name": "X"})
        assert push(owner, op) == ["rejected"]
        op["payload"]["product_id"] = owner.product()["id"]
        assert push(owner, op) == ["ok"]

    def test_shared_phone_keeps_who_did_it(self, owner, staff):
        variant = owner.variant(5)
        assert push(owner, sale_op(staff, variant)) == ["ok"]
        [move, _] = owner.get(f"/variants/{variant}/moves")
        assert move["user_id"] == str(staff.id)

    def test_staff_cannot_borrow_the_owners_name(self, owner, staff, other_owner):
        assert push(staff, make_op(owner, "start_count", {})) == ["rejected"]
        assert push(owner, make_op(staff, "start_count", {})) == ["rejected"]
        assert push(owner, make_op(owner, "start_count", {})) == ["ok"]
        variant = owner.variant(5)
        assert push(owner, sale_op(other_owner, variant)) == ["rejected"]

    def test_500_random_ops_in_a_new_order(self, owner, other_owner):
        """Two shops get the same ops, the second one shuffled and repeated.
        A sale still comes before its own undo or return."""
        rng = random.Random(7)
        plan = []  # (place in line, name, type, item, qty, sale it is about)
        for number in range(420):
            kind = rng.choice(["sale", "sale", "sale", "intake", "count_line"])
            place, item, qty = rng.random(), rng.randrange(5), rng.randint(1, 4)
            plan.append((place, f"op{number}", kind, item, qty, None))
            if kind == "sale" and len(plan) < 500 and rng.random() < 0.5:
                after = rng.choice(["void_sale", "return"])
                later = rng.uniform(place, 1)
                plan.append((later, f"op{number}b", after, item, qty, f"op{number}"))
        plan = plan[:500]
        assert len(plan) == 500

        def run(person, lines):
            items = [person.variant(10) for _ in range(5)]
            count = person.post("/counts")["id"]

            def key(name):
                return str(uuid5(NAMESPACE_OID, f"{person.shop_id}{name}"))

            ops = []
            for _, name, kind, item, qty, sale in lines:
                line = {"variant_id": items[item], "qty": qty}
                payload = {
                    "sale": {"items": [line | {"unit_price_cents": 1}]},
                    "intake": {"lines": [line | {"unit_cost_cents": 100}]},
                    "count_line": {
                        "count_id": count, "variant_id": items[item],
                        "expected": 5, "counted": 3 + qty, "reason": "Typing mistake",
                    },
                    "void_sale": {"sale_id": key(sale)},
                    "return": {"sale_id": key(sale), "items": [line]},
                }[kind]
                ops.append(make_op(person, kind, payload, op_id=key(name)))
            for start in range(0, len(ops), 50):
                assert "rejected" not in push(person, *ops[start : start + 50])
            return [person.look(item)[0] for item in items]

        shuffled = sorted(plan)
        for _ in range(100):
            spot = rng.randrange(len(shuffled))
            shuffled.insert(rng.randint(spot + 1, len(shuffled)), shuffled[spot])
        assert run(owner, plan) == run(other_owner, shuffled)


class TestPull:
    def test_only_what_changed(self, owner, staff):
        quiet, busy = owner.variant(5), owner.variant(5)
        first = staff.get("/sync/pull")
        assert {row["id"] for row in first["variants"]} == {quiet, busy}
        assert len(first["channels"]) == 21
        since = first["next_since"]
        assert staff.get(f"/sync/pull?since={since}")["variants"] == []

        owner.sell(busy)
        news = staff.get(f"/sync/pull?since={since}")
        assert [(row["id"], row["on_hand"]) for row in news["variants"]] == [(busy, 4)]
        assert news["products"] == news["categories"] == news["channels"] == []
        assert news["next_since"] > since
        assert len(owner.get(f"/products?since={since}")) == 1

        channel = first["channels"][0]["id"]
        owner.patch(f"/channels/{channel}", {"active": False})
        [changed] = staff.get(f"/sync/pull?since={news['next_since']}")["channels"]
        assert changed["active"] is False


class TestPhotos:
    @pytest.fixture
    def bucket(self, monkeypatch):
        for name, value in {
            "S3_BUCKET": "photos", "S3_ENDPOINT": "https://bucket.example",
            "S3_KEY_ID": "id", "S3_SECRET": "secret", "S3_REGION": "auto",
        }.items():
            monkeypatch.setenv(name, value)

    def start(self, person, product, expect=200, **other):
        body = {"product_id": product, "bytes": 200000, "thumb_bytes": 20000}
        return person.post("/photos/upload-url", body | other, expect)

    def test_upload_cover_and_remove(self, owner, bucket):
        product = owner.product()["id"]
        photo_id = str(uuid4())
        first = self.start(owner, product, id=photo_id)
        assert first["upload_url"].startswith("https://bucket.example/photos/shops/")
        assert "content-length" in first["upload_url"]
        assert self.start(owner, product, id=photo_id)["photo"] == first["photo"]
        assert owner.get(f"/products/{product}")["photos"][0]["url"] is None

        owner.post(f"/photos/{photo_id}/confirm")
        second = self.start(owner, product)["photo"]
        assert (first["photo"]["is_cover"], second["is_cover"]) == (True, False)
        assert owner.get("/products")[0]["cover_thumb_url"]

        owner.patch(f"/photos/{second['id']}", {"is_cover": True})
        covers = {p["id"]: p["is_cover"] for p in owner.get(f"/products/{product}")["photos"]}
        assert covers == {photo_id: False, second["id"]: True}

        owner.call("DELETE", f"/photos/{second['id']}")
        [left] = owner.get(f"/products/{product}")["photos"]
        assert (left["id"], left["is_cover"]) == (photo_id, True)
        removed = [p for p in owner.get("/sync/pull")["photos"] if p["status"] == "removed"]
        assert [p["id"] for p in removed] == [second["id"]]

    def test_at_most_twenty(self, owner, bucket):
        product = owner.product()["id"]
        for _ in range(20):
            self.start(owner, product)
        self.start(owner, product, expect=422)

    def test_no_bucket_yet(self, owner, monkeypatch):
        monkeypatch.delenv("S3_BUCKET", raising=False)
        self.start(owner, owner.product()["id"], expect=503)


def test_excel_file(owner):
    for number in range(20):
        sizes = [{"size": "S", "opening_count": number}]
        if number < 10:
            sizes.append({"size": "M", "opening_count": 2})
        owner.product(*sizes, name="=1+1", price_cents=125050)
    sold = owner.get("/products")[5]["variants"][0]["id"]
    owner.sell(sold)

    book = openpyxl.load_workbook(BytesIO(owner.get("/export.xlsx")))
    assert book.sheetnames == [
        "Products", "Variants and counts", "Places", "Sales", "Reserved", "Moves",
    ]
    sheets = {page.title: list(page.values)[1:] for page in book}
    assert len(sheets["Products"]) == 20
    assert book["Products"]["B2"].data_type == "s"  # text, not a formula
    assert sheets["Products"][0][4] == 1250.5
    in_app = {
        variant["code"]: variant["on_hand"]
        for product in owner.get("/products")
        for variant in product["variants"]
    }
    assert {row[0]: row[6] for row in sheets["Variants and counts"]} == in_app
    assert len(in_app) == 30
    [sale] = sheets["Sales"]
    assert sale[0].hour == 16  # 13:00 UTC, shown in Kenyan time


def test_many_phones_at_once():
    """Real connections side by side, in a database of its own."""
    name = "jewelry_test_together"
    new_database(name)
    command.upgrade(alembic_config(name), "head")
    engine = create_engine(database_url(name), pool_size=8)
    try:
        with Session(engine) as db:
            user = open_shop(db, "Shop", "Owner", "0712000001", "1234")
            actor = Actor(user.id, user.shop_id, "owner")
            category = catalog.list_categories(db, actor.shop_id)[0].id

        def add(_):
            data = ProductIn(id=uuid4(), category_id=category, name="Chain")
            with Session(engine) as db:
                work = lambda: catalog.add_product(db, actor, data)
                return run_op(db, actor, data.id, "create_product", work).result

        with ThreadPoolExecutor(8) as phones:
            products = list(phones.map(add, range(24)))
        numbers = sorted(int(product["code"][-4:]) for product in products)
        assert numbers == list(range(1, 25))

        # The same sale from eight phones is one sale.
        variant = products[0]["variants"][0]["id"]
        item = SaleItemIn(variant_id=variant, unit_price_cents=1)
        sale = SaleIn(id=uuid4(), items=[item], happened_at=now())

        def sell(_):
            with Session(engine) as db:
                work = lambda: sales.add_sale(db, actor, sale)
                return run_op(db, actor, sale.id, "sale", work)

        with ThreadPoolExecutor(8) as phones:
            done = list(phones.map(sell, range(8)))
        assert sorted(d.duplicate for d in done) == [False] + [True] * 7
        assert all(d.result == done[0].result for d in done)
        assert done[0].result["counts"][0]["on_hand"] == -1
    finally:
        engine.dispose()
