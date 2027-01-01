"""One business with several shops and a storage room, and one of a kind pieces."""
from uuid import uuid4

from alembic import command

from conftest import alembic_config, at, connect, new_database
from test_sync import make_op, push


def place(person, name, **fields):
    return person.post("/places", {"name": name} | fields)["id"]


def main_place(person):
    [found] = [row["id"] for row in person.get("/places") if row["is_main"]]
    return found


def where(person, variant):
    """The count in each place, after checking it against the moves."""
    [row] = [row for row in person.get("/sync/pull")["variants"] if row["id"] == variant]
    moves = person.get(f"/variants/{variant}/moves")
    for spot in row["places"]:
        here = [m["change"] for m in moves if m["place_id"] == spot["place_id"]]
        assert spot["on_hand"] == sum(here)
    assert row["on_hand"] == sum(spot["on_hand"] for spot in row["places"])
    return {spot["place_id"]: spot["on_hand"] for spot in row["places"]}


def move(person, variant, source, target, qty=1, expect=200, **other):
    lines = [{"variant_id": variant, "qty": qty}]
    body = {"from_place_id": source, "to_place_id": target, "lines": lines}
    return person.post("/transfers", body | {"happened_at": at(1)} | other, expect)


class TestPlaces:
    def test_one_product_in_three_places(self, owner, staff):
        """10 in Shop A, 5 in Shop B and 3 in storage, as one product."""
        a, b = main_place(owner), place(owner, "Shop B")
        storage = place(owner, "Storage", kind="storage")
        variant = owner.variant(18)
        move(staff, variant, a, b, 5)
        move(staff, variant, a, storage, 3)
        assert where(owner, variant) == {a: 10, b: 5, storage: 3}
        assert owner.look(variant) == (18, "ok")
        assert len(owner.get("/products")) == 1

        owner.sell(variant, 2, place_id=b)
        assert where(owner, variant) == {a: 10, b: 3, storage: 3}
        line = {"variant_id": variant, "qty": 4}
        owner.post("/intakes", {"place_id": storage, "lines": [line]})
        assert where(owner, variant) == {a: 10, b: 3, storage: 7}

    def test_a_phone_that_knows_no_places_uses_the_main_one(self, owner):
        place(owner, "Shop B")
        variant = owner.variant(3)
        sale = owner.sell(variant)
        owner.post(f"/sales/{sale['id']}/void")
        owner.post("/holds", {"variant_id": variant, "customer": "Mary"})
        assert sale["place_id"] == main_place(owner)
        assert where(owner, variant) == {main_place(owner): 3}

    def test_new_pieces_start_where_they_are(self, owner):
        b = place(owner, "Shop B")
        made = owner.product({"opening_count": 4}, place_id=b)
        assert where(owner, made["variants"][0]["id"]) == {b: 4}
        more = {"size": "L", "opening_count": 2, "place_id": b}
        sizes = owner.post(f"/products/{made['id']}/variants", more)["variants"]
        assert where(owner, sizes[1]["id"]) == {b: 2}

    def test_undo_and_return_go_to_the_right_place(self, owner):
        a, b = main_place(owner), place(owner, "Shop B")
        variant = owner.variant(2)
        move(owner, variant, a, b, 2)
        sale = owner.sell(variant, 2, place_id=b)
        back = {"items": [{"variant_id": variant}], "place_id": a}
        owner.post(f"/sales/{sale['id']}/returns", back)
        assert where(owner, variant) == {a: 1, b: 0}
        owner.post(f"/sales/{sale['id']}/void")
        assert where(owner, variant) == {a: 1, b: 1}

    def test_below_zero_in_one_place_is_not_hidden_by_another(self, owner):
        a, b = main_place(owner), place(owner, "Shop B")
        variant = owner.variant(5)
        owner.sell(variant, place_id=b)
        assert owner.look(variant) == (4, "check")
        assert [line["on_hand"] for line in owner.get("/alerts")["check"]] == [4]
        move(owner, variant, a, b, 1)
        assert owner.look(variant) == (4, "ok")

    def test_only_what_changed_is_sent(self, owner):
        since = owner.get("/sync/pull")["next_since"]
        b = place(owner, "Shop B")
        news = owner.get(f"/sync/pull?since={since}")
        assert [(row["id"], row["name"]) for row in news["places"]] == [(b, "Shop B")]


class TestManagingPlaces:
    def test_names_and_hiding(self, owner):
        a, b = main_place(owner), place(owner, "Shop B")
        owner.post("/places", {"name": "shop b"}, expect=409)
        owner.post("/places", {"name": "X", "kind": "boat"}, expect=422)
        owner.patch(f"/places/{b}", {"name": "main SHOP"}, expect=409)
        assert owner.patch(f"/places/{b}", {"name": "Shop b"})["name"] == "Shop b"
        owner.patch(f"/places/{a}", {"active": False}, expect=422)

        variant = owner.variant(1)
        move(owner, variant, a, b)
        owner.patch(f"/places/{b}", {"active": False}, expect=422)
        move(owner, variant, b, a)
        assert owner.patch(f"/places/{b}", {"active": False})["active"] is False
        owner.sell(variant, place_id=b)  # made before it was hidden, sent later

    def test_there_is_a_most(self, owner):
        for number in range(29):
            place(owner, f"Shop {number}")
        owner.post("/places", {"name": "One more"}, expect=422)

    def test_staff_use_them_but_do_not_change_them(self, owner, staff):
        staff.post("/places", {"name": "Mine"}, expect=403)
        staff.patch(f"/places/{main_place(owner)}", {"name": "Mine"}, expect=403)
        assert len(staff.get("/places")) == 1

    def test_another_business_cannot_reach_them(self, owner, other_owner):
        mine, theirs = main_place(owner), main_place(other_owner)
        variant = owner.variant(5)
        b = place(owner, "Shop B")
        owner.sell(variant, place_id=theirs, expect=404)
        owner.post("/holds", {"variant_id": variant, "customer": "X", "place_id": theirs}, expect=404)
        owner.post("/counts", {"place_id": theirs}, expect=404)
        owner.post("/intakes", {"place_id": theirs, "lines": [{"variant_id": variant, "qty": 1}]}, expect=404)
        owner.product({"opening_count": 1}, place_id=theirs, expect=404)
        move(owner, variant, mine, theirs, expect=404)
        move(other_owner, variant, mine, b, expect=404)
        move(other_owner, variant, theirs, place(other_owner, "Shop B"), expect=404)
        other_owner.patch(f"/places/{b}", {"name": "Taken"}, expect=404)
        assert [row["id"] for row in other_owner.get("/places")].count(b) == 0
        assert owner.look(variant)[0] == 5


class TestTransfers:
    def test_sent_twice_moves_once(self, owner, staff):
        a, b = main_place(owner), place(owner, "Shop B")
        variant = owner.variant(5)
        lines = [{"variant_id": variant, "qty": 2}]
        payload = {"from_place_id": a, "to_place_id": b, "lines": lines}
        op = make_op(staff, "transfer", payload)
        assert push(staff, op) == ["ok"]
        assert push(staff, op) == ["duplicate"]
        assert where(owner, variant) == {a: 3, b: 2}

    def test_more_than_there_is_is_saved_and_flagged(self, owner):
        a, b = main_place(owner), place(owner, "Shop B")
        variant = owner.variant(1)
        move(owner, variant, a, b, 3)
        assert where(owner, variant) == {a: -2, b: 3}
        assert owner.look(variant) == (1, "check")

    def test_wrong_ones(self, owner):
        a, b = main_place(owner), place(owner, "Shop B")
        variant = owner.variant(1)
        move(owner, variant, a, a, expect=422)
        move(owner, variant, a, b, 0, expect=422)
        move(owner, variant, a, str(uuid4()), expect=404)
        owner.post("/transfers", {"from_place_id": a, "to_place_id": b, "lines": []}, expect=422)


class TestCounting:
    def test_each_place_is_counted_apart(self, owner):
        a, b = main_place(owner), place(owner, "Shop B")
        variant = owner.variant(5)
        move(owner, variant, a, b, 2)
        count = owner.post("/counts", {"place_id": b, "happened_at": at(2)})["id"]
        line = {"variant_id": variant, "expected": 2, "counted": 1, "reason": "Lost or stolen"}
        owner.post(f"/counts/{count}/lines", line | {"happened_at": at(3)})
        assert where(owner, variant) == {a: 3, b: 1}
        assert owner.look(variant) == (4, "ok")

        # A late sale from before the count matters only where it was counted.
        owner.sell(variant, place_id=a, happened_at=at(2.5))
        assert owner.look(variant) == (3, "ok")
        owner.sell(variant, place_id=b, happened_at=at(2.5))
        assert owner.look(variant)[1] == "check"

        # Counting another place does not clear it.
        other = owner.post("/counts", {"place_id": a, "happened_at": at(4)})["id"]
        same = {"variant_id": variant, "expected": 2, "counted": 2, "happened_at": at(4)}
        owner.post(f"/counts/{other}/lines", same)
        assert owner.look(variant)[1] == "check"
        again = owner.post("/counts", {"place_id": b, "happened_at": at(5)})["id"]
        same = {"variant_id": variant, "expected": 0, "counted": 0, "happened_at": at(5)}
        owner.post(f"/counts/{again}/lines", same)
        assert owner.look(variant) == (2, "ok")


class TestOneOfAKind:
    def test_one_piece_that_never_runs_low(self, owner):
        ring = owner.product({"opening_count": 1}, one_of_a_kind=True)
        variant = ring["variants"][0]["id"]
        assert ring["one_of_a_kind"] is True
        assert owner.look(variant) == (1, "ok")
        owner.sell(variant)
        assert owner.look(variant) == (0, "sold_out")

    def test_there_can_only_be_one(self, owner):
        owner.product({"opening_count": 2}, one_of_a_kind=True, expect=422)
        owner.product({"size": "S"}, {"size": "M"}, one_of_a_kind=True, expect=422)
        ring = owner.product({"opening_count": 1}, one_of_a_kind=True)
        owner.post(f"/products/{ring['id']}/variants", {"size": "L"}, expect=422)
        variant = ring["variants"][0]["id"]
        owner.post("/intakes", {"lines": [{"variant_id": variant, "qty": 1}]})
        assert owner.look(variant) == (2, "check")

    def test_changing_it_later(self, owner):
        many = owner.product({"opening_count": 3})
        owner.patch(f"/products/{many['id']}", {"one_of_a_kind": True}, expect=422)
        one = owner.product({"opening_count": 1})
        assert one["variants"][0]["status"] == "low"
        changed = owner.patch(f"/products/{one['id']}", {"one_of_a_kind": True})
        assert changed["variants"][0]["status"] == "ok"
        owner.patch(f"/products/{one['id']}", {"one_of_a_kind": False})
        owner.post(f"/products/{one['id']}/variants", {"size": "L"})


def test_sales_page_shows_each_place(owner):
    b = place(owner, "Shop B")
    variant = owner.variant(5)
    owner.sell(variant)
    owner.sell(variant, 2, place_id=b)
    report = owner.get("/reports/sales?start=2027-01-08&end=2027-01-10")
    assert [(p["name"], p["pieces"]) for p in report["places"]] == [("Shop B", 2), ("Main shop", 1)]


def test_stock_from_before_goes_to_the_main_place():
    """Runs the migration on a shop that already has sales, and back again."""
    name = "jewelry_test_places"
    new_database(name)
    config = alembic_config(name)
    command.upgrade(config, "0008")
    shop, plain, flagged = uuid4(), uuid4(), uuid4()

    def counts(db):
        query = "SELECT variant_id, on_hand FROM variant_stock"
        return dict(db.execute(query).fetchall())

    with connect(name) as db:
        db.execute("INSERT INTO shops (id, name) VALUES (%s, 'Old shop')", [shop])
        db.execute(
            "INSERT INTO users (id, shop_id, name, phone, pin_hash, role) "
            "VALUES (%s, %s, 'Owner', '1', 'x', 'owner')", [shop, shop],
        )
        db.execute(
            "INSERT INTO categories (id, shop_id, name, code_prefix) "
            "VALUES (%s, %s, 'Rings', 'RG')", [shop, shop],
        )
        db.execute(
            "INSERT INTO products (id, shop_id, code, name, category_id, price_mode) "
            "VALUES (%s, %s, 'RG-1', 'Ring', %s, 'piece')", [shop, shop, shop],
        )
        old_move = (
            "INSERT INTO stock_moves (id, shop_id, variant_id, change, kind, user_id, happened_at) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, now())"
        )
        for variant, check in ((plain, False), (flagged, True)):
            db.execute(
                "INSERT INTO variants (id, shop_id, product_id, label, code, needs_check) "
                "VALUES (%s, %s, %s, 'S', %s, %s)", [variant, shop, shop, str(variant), check],
            )
            db.execute(old_move, [shop, variant, 5, "opening", shop])
            db.execute(old_move, [shop, variant, -2, "sale", shop])
        db.commit()
        before = counts(db)

    command.upgrade(config, "head")
    with connect(name) as db:
        assert counts(db) == before == {plain: 3, flagged: 3}
        [(main,)] = db.execute("SELECT id FROM places WHERE is_main").fetchall()
        rows = db.execute("SELECT variant_id, place_id, on_hand, needs_check FROM place_stock")
        assert set(rows) == {(plain, main, 3, False), (flagged, main, 3, True)}
        # A server from before the update still runs for a moment.
        db.execute(old_move, [shop, plain, -1, "sale", shop])
        other = uuid4()
        db.execute(
            "INSERT INTO places (id, shop_id, name, kind) VALUES (%s, %s, 'B', 'shop')",
            [other, shop],
        )
        for spot, change in ((main, -1), (other, 1)):
            db.execute(
                "INSERT INTO stock_moves (id, shop_id, variant_id, place_id, change, kind, user_id, happened_at) "
                "VALUES (gen_random_uuid(), %s, %s, %s, %s, 'transfer', %s, now())",
                [shop, plain, spot, change, shop],
            )
        db.commit()
        assert counts(db) == {plain: 2, flagged: 3}

    command.downgrade(config, "0008")
    with connect(name) as db:
        assert counts(db) == {plain: 2, flagged: 3}
        flags = db.execute("SELECT id, needs_check FROM variants").fetchall()
        assert dict(flags) == {plain: False, flagged: True}
