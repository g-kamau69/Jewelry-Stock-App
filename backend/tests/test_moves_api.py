"""Products, counts and everything that changes them, through the API."""
from uuid import uuid4

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext

from app.models import Base, SaleItem, Variant
from conftest import at


def test_health(api):
    answer = api.get("/api/v1/health")
    assert (answer.status_code, answer.json()) == (200, {"status": "ok"})


def test_models_match_the_database(session):
    context = MigrationContext.configure(session.connection())
    wrong = [
        difference
        for difference in compare_metadata(context, Base.metadata)
        # Indexes and links live only in the migrations.
        if not str(difference[0]).endswith(("_index", "_constraint", "_fk"))
    ]
    assert wrong == []


class TestProducts:
    def test_opening_counts(self, owner):
        product = owner.product(
            {"size": "S", "opening_count": 3}, {"size": "M", "opening_count": 0}
        )
        small, medium = product["variants"]
        assert (small["on_hand"], medium["on_hand"]) == (3, 0)
        assert medium["status"] == "sold_out"
        [move] = owner.get(f"/variants/{small['id']}/moves")
        assert (move["kind"], move["change"]) == ("opening", 3)
        assert owner.get(f"/variants/{medium['id']}/moves") == []

    def test_codes_have_no_gaps(self, owner):
        assert owner.product()["code"] == "NK-0001"
        owner.product(price_mode="weight", expect=422)
        assert owner.product()["code"] == "NK-0002"
        ring = owner.product(category_id=owner.category("RG"))
        assert ring["code"] == "RG-0001"

    def test_variant_codes(self, owner):
        product = owner.product(
            {"size": "S", "metal": "Gold"}, {"size": "S", "metal": "Silver"},
            {"size": "One size"}, {"colour": "Rose gold"},
        )
        codes = [(v["code"], v["label"], v["is_default"]) for v in product["variants"]]
        assert sorted(codes) == [
            ("NK-0001", "One size", True),
            ("NK-0001-ROSEGOLD", "Rose gold", False),
            ("NK-0001-S", "S Gold", False),
            ("NK-0001-S2", "S Silver", False),
        ]

    def test_no_variants_gives_standard(self, owner):
        [variant] = owner.product()["variants"]
        assert (variant["label"], variant["code"]) == ("Standard", "NK-0001")

    def test_weight_pricing(self, owner):
        owner.product(price_mode="weight", weight_g="2.5", expect=422)
        owner.product(price_mode="weight", purity="18K", expect=422)
        product = owner.product(
            {}, {"size": "L", "weight_g_override": "4.111"},
            price_mode="weight", weight_g="2.5", purity="18K", price_cents=750001,
        )
        prices = [v["selling_price_cents"] for v in product["variants"]]
        assert prices == [1875003, 3083254]  # rounded half up
        owner.patch(f"/products/{product['id']}", {"purity": None}, expect=422)
        assert owner.get(f"/products/{product['id']}")["purity"] == "18K"

    def test_edit_changes_only_what_is_sent(self, owner):
        product = owner.product(price_cents=5000, notes="Shiny")
        edited = owner.patch(f"/products/{product['id']}", {"name": "New", "notes": None})
        assert (edited["name"], edited["price_cents"], edited["notes"]) == (
            "New", 5000, None,
        )
        owner.patch(f"/products/{product['id']}", {"name": None}, expect=422)
        owner.patch(f"/products/{product['id']}", {"name": "  "}, expect=422)

    def test_list_and_search(self, owner):
        owner.product({"opening_count": 5}, name="Gold chain")
        owner.product({"opening_count": 1}, name="100% silver")
        owner.product({}, name="Beads")
        hidden = owner.product({}, name="Old gold")
        owner.patch(f"/products/{hidden['id']}", {"status": "archived"})

        def names(query):
            return [line["name"] for line in owner.get(f"/products?{query}")]

        assert names("") == ["Gold chain", "100% silver", "Beads"]
        assert names("q=GOLD") == ["Gold chain"]
        assert names("q=0002") == ["100% silver"]
        assert names("q=%25") == ["100% silver"]  # % is not a wildcard
        assert names("status=low") == ["100% silver"]
        assert names("status=sold_out") == ["Beads"]
        assert names("status=archived") == ["Old gold"]
        assert names("limit=1&offset=1") == ["100% silver"]
        assert names(f"category={owner.category('RG')}") == []

    def test_status_follows_low_level(self, owner):
        def status(count):
            return owner.look(owner.variant(count, low_level=2))[1]

        assert [status(3), status(2), status(0)] == ["ok", "low", "sold_out"]


class TestSales:
    def test_sale(self, owner, session):
        variant = owner.variant(3, unit_cost_cents=60000)
        sale = owner.sell(variant, payment_method="mpesa", mpesa_ref="QWE123")
        assert sale["total_cents"] == 100000
        assert sale["counts"] == [{"variant_id": variant, "on_hand": 2, "status": "ok"}]
        [item] = session.query(SaleItem).all()
        assert item.unit_cost_cents == 60000

    def test_prices_by_size(self, owner, session):
        product = owner.product(
            {"size": "S", "price_cents": 80000, "unit_cost_cents": 50000, "opening_count": 4},
            {"size": "L", "price_cents": 120000, "unit_cost_cents": 80000, "opening_count": 2},
        )
        small, large = [v["id"] for v in product["variants"]]
        sale = owner.sell(large, items=[{"variant_id": large}])
        assert sale["total_cents"] == 120000
        assert session.query(SaleItem).one().unit_cost_cents == 80000
        assert (owner.look(small)[0], owner.look(large)[0]) == (4, 1)

    def test_same_sale_twice_is_done_once(self, owner):
        variant = owner.variant(3)
        sale_id = str(uuid4())
        first = owner.sell(variant, id=sale_id)
        owner.sell(variant)
        assert owner.sell(variant, id=sale_id) == first
        assert owner.look(variant)[0] == 1

    def test_selling_more_than_there_is(self, owner):
        variant = owner.variant(1)
        owner.sell(variant)
        owner.sell(variant)
        assert owner.look(variant) == (-1, "check")

    def test_typed_price_leaves_list_price(self, owner, session):
        variant = owner.variant(3)
        item = {"variant_id": variant, "unit_price_cents": 70000}
        assert owner.sell(variant, items=[item])["total_cents"] == 70000
        assert session.get(Variant, variant).price_cents == 100000

    def test_archived_item_can_still_be_sold(self, owner):
        product = owner.product({"opening_count": 3})
        variant = product["variants"][0]["id"]
        owner.patch(f"/products/{product['id']}", {"status": "archived"})
        owner.sell(variant)
        assert owner.look(variant) == (2, "check")
        assert len(owner.get("/alerts")["check"]) == 1

    def test_bad_sales_save_nothing(self, owner):
        variant = owner.variant(3)
        bad = {"variant_id": str(uuid4()), "unit_price_cents": 1}
        owner.sell(variant, items=[{"variant_id": variant}, bad], expect=404)
        owner.sell(variant, qty=0, expect=422)
        owner.sell(variant, items=[], expect=422)
        owner.sell(variant, happened_at="2027-01-09T14:00:00", expect=422)
        assert owner.look(variant)[0] == 3

    def test_void(self, owner):
        variant = owner.variant(5)
        sale = owner.sell(variant, qty=2)
        undone = owner.post(f"/sales/{sale['id']}/void", {"reason": "Mistake"})
        assert (undone["status"], undone["void_reason"]) == ("voided", "Mistake")
        again = owner.post(f"/sales/{sale['id']}/void", {"reason": "Again"})
        assert again == undone
        assert owner.look(variant)[0] == 5
        owner.post(
            f"/sales/{sale['id']}/returns", {"items": [{"variant_id": variant}]}, 409
        )

    def test_return(self, owner):
        variant = owner.variant(5)
        sale = owner.sell(variant, qty=2)
        path = f"/sales/{sale['id']}/returns"

        def give_back(qty, expect=200):
            owner.post(path, {"items": [{"variant_id": variant, "qty": qty}]}, expect)

        give_back(3, expect=422)
        give_back(1)
        assert owner.look(variant)[0] == 4
        give_back(2, expect=422)  # one is already back
        # Undoing now only brings back the piece that is still out.
        owner.post(f"/sales/{sale['id']}/void")
        assert owner.look(variant)[0] == 5

    def test_return_of_another_item_is_refused(self, owner):
        sold, other = owner.variant(2), owner.variant(2)
        sale = owner.sell(sold)
        body = {"items": [{"variant_id": other}]}
        owner.post(f"/sales/{sale['id']}/returns", body, expect=422)


class TestIntake:
    def restock(self, owner, variant, qty, cost=None):
        line = {"variant_id": variant, "qty": qty, "unit_cost_cents": cost}
        owner.post("/intakes", {"lines": [line], "happened_at": at(2)})

    @pytest.mark.parametrize(
        "count, old, qty, price, new_count, new",
        [
            (2, 100000, 5, 130000, 7, 121429),
            (2, 100000, 4, None, 6, 100000),
            (-1, 100000, 3, 90000, 2, 90000),
            (2, None, 5, 130000, 7, 130000),
        ],
        ids=["average", "no price", "below zero", "no earlier price"],
    )
    def test_average_cost(
        self, owner, session, count, old, qty, price, new_count, new
    ):
        variant = owner.variant(max(count, 0), unit_cost_cents=old)
        if count < 0:
            owner.sell(variant, qty=-count)
        self.restock(owner, variant, qty, price)
        assert owner.look(variant)[0] == new_count
        assert session.get(Variant, variant).avg_cost_cents == new


class TestCounts:
    def count(self, owner, variant, expected, counted, reason=None, when=3, expect=200):
        count = owner.post("/counts", {"happened_at": at(when)})
        body = {
            "variant_id": variant, "expected": expected, "counted": counted,
            "reason": reason, "happened_at": at(when),
        }
        line = owner.post(f"/counts/{count['id']}/lines", body, expect)
        return line, owner.post(f"/counts/{count['id']}/finish")

    def test_fix(self, owner):
        variant = owner.variant(4)
        line, summary = self.count(owner, variant, 4, 3, "Lost or stolen")
        [move, _] = owner.get(f"/variants/{variant}/moves")
        assert (move["change"], move["reason"]) == (-1, "Lost or stolen")
        assert line["move_id"] == move["id"]
        assert (summary["counted"], summary["fixed"], summary["net_change"]) == (1, 1, -1)
        assert owner.look(variant) == (3, "ok")

    def test_fix_needs_a_reason(self, owner):
        variant = owner.variant(4)
        self.count(owner, variant, 4, 3, expect=422)
        self.count(owner, variant, 4, 3, "  ", expect=422)
        assert owner.look(variant)[0] == 4

    def test_match_makes_no_move(self, owner):
        variant = owner.variant(4)
        line, _ = self.count(owner, variant, 4, 4)
        assert line["move_id"] is None
        assert len(owner.get(f"/variants/{variant}/moves")) == 1

    def test_finished_count_takes_no_more_lines(self, owner):
        variant = owner.variant(4)
        _, summary = self.count(owner, variant, 4, 4)
        body = {"variant_id": variant, "expected": 4, "counted": 4}
        owner.post(f"/counts/{summary['id']}/lines", body, expect=409)

    def test_sale_from_before_the_count_arrives_late(self, owner):
        variant = owner.variant(4)
        self.count(owner, variant, 4, 3, "Missed sale", when=3)
        owner.sell(variant, happened_at=at(2))
        assert owner.look(variant) == (2, "check")
        self.count(owner, variant, 2, 3, "Found extra", when=4)
        assert owner.look(variant) == (3, "ok")

    def test_count_arrives_after_a_later_sale(self, owner):
        variant = owner.variant(5)
        owner.sell(variant, happened_at=at(4))
        self.count(owner, variant, 5, 5, when=3)
        assert owner.look(variant) == (4, "ok")

    def test_count_from_a_phone_that_missed_a_sale(self, owner):
        variant = owner.variant(5)
        owner.sell(variant, happened_at=at(2))
        self.count(owner, variant, 5, 4, "Missed sale", when=3)
        assert owner.look(variant) == (3, "check")


def test_alerts(owner):
    owner.variant(5)
    low, sold_out = owner.variant(1), owner.variant(0)
    alerts = owner.get("/alerts")
    assert [line["variant_id"] for line in alerts["low"]] == [low]
    assert [line["variant_id"] for line in alerts["sold_out"]] == [sold_out]
    assert alerts["check"] == []
