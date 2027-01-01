"""Tests for the stock_moves table itself. Run them from the backend folder:

    .\\.venv\\Scripts\\python -m pytest -k Part1    (one part)
    .\\.venv\\Scripts\\python -m pytest             (everything)
"""
import random
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from alembic import command
from psycopg import errors

from conftest import alembic_config, connect, new_database


# ---- Helpers ----------------------------------------------------------------


def add_shop(db, phone):
    """A shop with one user, category, product and place. They all share its id, which
    keeps the helpers below short."""
    shop = uuid4()
    db.execute("INSERT INTO shops (id, name) VALUES (%s, 'Test shop')", [shop])
    db.execute(
        "INSERT INTO users (id, shop_id, name, phone, pin_hash, role) "
        "VALUES (%s, %s, 'Owner', %s, 'x', 'owner')",
        [shop, shop, phone],
    )
    db.execute(
        "INSERT INTO categories (id, shop_id, name, code_prefix) "
        "VALUES (%s, %s, 'Necklaces', 'NK')",
        [shop, shop],
    )
    db.execute(
        "INSERT INTO products (id, shop_id, code, name, category_id, price_mode) "
        "VALUES (%s, %s, 'NK-0001', 'Chain', %s, 'piece')",
        [shop, shop, shop],
    )
    db.execute(
        "INSERT INTO places (id, shop_id, name, kind, is_main) "
        "VALUES (%s, %s, 'Main shop', 'shop', true)",
        [shop, shop],
    )
    return shop


@pytest.fixture
def shop(db):
    return add_shop(db, "+254700000001")


@pytest.fixture
def variant(db, shop):
    return add_variant(db, shop)


def add_variant(db, shop, label="S"):
    variant_id = uuid4()
    db.execute(
        "INSERT INTO variants (id, shop_id, product_id, label, code) "
        "VALUES (%s, %s, %s, %s, %s)",
        [variant_id, shop, shop, label, f"NK-0001-{label}"],
    )
    return variant_id


def add_move(db, shop, variant, kind, change, **other):
    """Save one move and return its id. A refused move leaves no trace."""
    row = {
        "id": uuid4(),
        "shop_id": shop,
        "variant_id": variant,
        "kind": kind,
        "change": change,
        "user_id": shop,
        "happened_at": datetime.now(timezone.utc),
        **other,
    }
    columns = ", ".join(row)
    values = ", ".join(f"%({name})s" for name in row)
    with db.transaction():
        db.execute(f"INSERT INTO stock_moves ({columns}) VALUES ({values})", row)
    return row["id"]


def on_hand(db, variant):
    row = db.execute(
        "SELECT on_hand FROM variant_stock WHERE variant_id = %s", [variant]
    ).fetchone()
    assert row is not None, "variant_stock has no row for this variant"
    return row[0]


# ---- Part 1: the table ------------------------------------------------------


class TestPart1Table:
    def test_columns(self, db):
        rows = db.execute(
            "SELECT column_name, data_type, is_nullable = 'NO' "
            "FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'stock_moves'"
        ).fetchall()
        time = "timestamp with time zone"
        assert {name: (kind, required) for name, kind, required in rows} == {
            "id": ("uuid", True),
            "shop_id": ("uuid", True),
            "variant_id": ("uuid", True),
            "place_id": ("uuid", True),
            "change": ("integer", True),
            "kind": ("text", True),
            "reason": ("text", False),
            "ref_type": ("text", False),
            "ref_id": ("uuid", False),
            "unit_cost_cents": ("bigint", False),
            "user_id": ("uuid", True),
            "device_id": ("text", False),
            "happened_at": (time, True),
            "received_at": (time, True),
            "change_seq": ("bigint", True),
        }

    def test_database_fills_in_received_at(self, db, shop, variant):
        move = add_move(db, shop, variant, "opening", 3)
        received = db.execute(
            "SELECT received_at FROM stock_moves WHERE id = %s", [move]
        ).fetchone()[0]
        assert received is not None

    def test_same_id_twice_is_refused(self, db, shop, variant):
        move = add_move(db, shop, variant, "opening", 3)
        with pytest.raises(errors.UniqueViolation):
            add_move(db, shop, variant, "opening", 3, id=move)

    def test_variant_must_exist(self, db, shop):
        with pytest.raises(errors.ForeignKeyViolation):
            add_move(db, shop, uuid4(), "opening", 3)

    def test_shop_must_exist(self, db, variant):
        with pytest.raises(errors.ForeignKeyViolation):
            add_move(db, uuid4(), variant, "opening", 3, place_id=uuid4())

    def test_variant_id_has_an_index(self, db):
        indexes = db.execute(
            "SELECT indexdef FROM pg_indexes WHERE tablename = 'stock_moves'"
        ).fetchall()
        assert any("(variant_id" in index for (index,) in indexes)


# ---- Part 2: the rules ------------------------------------------------------


class TestPart2Rules:
    @pytest.mark.parametrize(
        "kind, change",
        [
            ("opening", 3),
            ("intake", 5),
            ("sale", -1),
            ("void", 2),
            ("return", 1),
            ("fix", 1),
            ("fix", -1),
        ],
    )
    def test_good_moves_are_saved(self, db, shop, variant, kind, change):
        reason = "Found extra" if kind == "fix" else None
        add_move(db, shop, variant, kind, change, reason=reason)

    @pytest.mark.parametrize(
        "kind, change",
        [
            ("opening", -3),
            ("intake", -5),
            ("sale", 1),
            ("void", -2),
            ("return", -1),
        ],
    )
    def test_wrong_sign_is_refused(self, db, shop, variant, kind, change):
        with pytest.raises(errors.CheckViolation):
            add_move(db, shop, variant, kind, change)

    @pytest.mark.parametrize(
        "kind", ["opening", "intake", "sale", "void", "return", "fix"]
    )
    def test_zero_is_refused(self, db, shop, variant, kind):
        with pytest.raises(errors.CheckViolation):
            add_move(db, shop, variant, kind, 0, reason="Typing mistake")

    @pytest.mark.parametrize("change", [1, -1])
    def test_unknown_kind_is_refused(self, db, shop, variant, change):
        with pytest.raises(errors.CheckViolation):
            add_move(db, shop, variant, "gift", change, reason="Given away")

    @pytest.mark.parametrize("reason", [None, "", "   "])
    def test_fix_without_a_reason_is_refused(self, db, shop, variant, reason):
        with pytest.raises(errors.CheckViolation):
            add_move(db, shop, variant, "fix", -1, reason=reason)


# ---- Part 3: moves are never changed or deleted -----------------------------


class TestPart3Locked:
    @pytest.mark.parametrize(
        "statement",
        [
            "UPDATE stock_moves SET change = 99",
            "DELETE FROM stock_moves",
            "TRUNCATE stock_moves CASCADE",
        ],
        ids=["update", "delete", "truncate"],
    )
    def test_blocked(self, db, shop, variant, statement):
        move = add_move(db, shop, variant, "opening", 3)
        with pytest.raises(errors.RaiseException):
            with db.transaction():
                db.execute(statement)
        saved = db.execute("SELECT id, change FROM stock_moves").fetchall()
        assert saved == [(move, 3)]


# ---- Part 4: the count ------------------------------------------------------


class TestPart4Count:
    def test_no_moves_means_zero(self, db, variant):
        assert on_hand(db, variant) == 0

    def test_count_is_the_sum_of_moves(self, db, shop, variant):
        add_move(db, shop, variant, "opening", 3)
        add_move(db, shop, variant, "sale", -1)
        add_move(db, shop, variant, "intake", 5)
        assert on_hand(db, variant) == 7

    def test_a_void_puts_the_count_back(self, db, shop, variant):
        add_move(db, shop, variant, "opening", 3)
        add_move(db, shop, variant, "sale", -2)
        add_move(db, shop, variant, "void", 2)
        assert on_hand(db, variant) == 3

    def test_two_sales_of_the_last_piece_are_both_kept(self, db, shop, variant):
        add_move(db, shop, variant, "opening", 1)
        add_move(db, shop, variant, "sale", -1)
        add_move(db, shop, variant, "sale", -1)
        assert on_hand(db, variant) == -1

    def test_each_size_has_its_own_count(self, db, shop):
        small, large = add_variant(db, shop, "S"), add_variant(db, shop, "L")
        add_move(db, shop, small, "opening", 4)
        add_move(db, shop, large, "opening", 2)
        add_move(db, shop, large, "sale", -1)
        assert (on_hand(db, small), on_hand(db, large)) == (4, 1)

    def test_view_shows_the_shop(self, db, shop, variant):
        rows = db.execute(
            "SELECT variant_id, on_hand FROM variant_stock WHERE shop_id = %s", [shop]
        ).fetchall()
        assert rows == [(variant, 0)]

    def test_random_moves_always_add_up(self, db, shop):
        rng = random.Random(42)
        expected = {add_variant(db, shop, size): 0 for size in "SML"}
        for _ in range(100):
            variant = rng.choice(list(expected))
            kind = rng.choice(["intake", "sale", "void", "return", "fix"])
            amount = rng.randint(1, 5)
            if kind == "sale" or (kind == "fix" and rng.random() < 0.5):
                amount = -amount
            reason = "Typing mistake" if kind == "fix" else None
            add_move(db, shop, variant, kind, amount, reason=reason)
            expected[variant] += amount
        assert {v: on_hand(db, v) for v in expected} == expected


# ---- Shop safety: one shop never touches another shop's stock ---------------


class TestShopSafety:
    @pytest.fixture
    def other_shop(self, db):
        return add_shop(db, "+254700000002")

    def test_move_for_another_shops_variant_is_refused(self, db, variant, other_shop):
        with pytest.raises(errors.ForeignKeyViolation):
            add_move(db, other_shop, variant, "opening", 3)
        assert on_hand(db, variant) == 0

    def test_variant_with_moves_cannot_switch_shop(
        self, db, shop, variant, other_shop
    ):
        add_move(db, shop, variant, "opening", 3)
        with pytest.raises(errors.ForeignKeyViolation):
            with db.transaction():
                db.execute(
                    "UPDATE variants SET shop_id = %s WHERE id = %s",
                    [other_shop, variant],
                )


# ---- Part 5: undoing the migration ------------------------------------------


class TestPart5Downgrade:
    def test_down_leaves_nothing_and_up_works_again(self):
        name = "jewelry_test_downgrade"
        new_database(name)
        config = alembic_config(name)
        command.upgrade(config, "head")
        with connect(name) as db:
            assert db.execute("SELECT to_regclass('stock_moves')").fetchone()[0], (
                "There is no stock_moves table yet. Finish Part 1 first."
            )
        command.downgrade(config, "base")
        with connect(name) as db:
            left = db.execute(
                "SELECT relname FROM pg_class "
                "WHERE relnamespace = 'public'::regnamespace "
                "AND relkind IN ('r', 'v') AND relname <> 'alembic_version' "
                "UNION ALL SELECT proname FROM pg_proc "
                "WHERE pronamespace = 'public'::regnamespace"
            ).fetchall()
        assert left == []
        command.upgrade(config, "head")
