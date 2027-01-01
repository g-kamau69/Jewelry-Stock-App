"""Stock in several places, and pieces that are one of a kind.

Three things are now kept apart:

- products and variants: what a piece is.
- inventory: in which places it is kept. The number there is still the sum of
  its stock moves, in the place_stock view, so it can never drift.
- stock_moves: what happened, and in which place.

Every shop starts with one main place, and everything from before is put there.
A phone with an older app does not know about places. The database then fills in
the main place by itself.
"""
from alembic import op
import sqlalchemy as sa

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

# What happens in a place. Each one gets a place_id.
WITH_PLACE = ["stock_moves", "sales", "holds", "stock_counts"]


def link(table, column, parent):
    """This column points to a row of the same shop."""
    return sa.ForeignKeyConstraint(
        ["shop_id", column],
        [f"{parent}.shop_id", f"{parent}.id"],
        name=f"{table}_{column}_fkey",
    )


def shop():
    return sa.Column("shop_id", sa.Uuid, sa.ForeignKey("shops.id"), nullable=False)


def flag(name, default="false"):
    return sa.Column(name, sa.Boolean, nullable=False, server_default=sa.text(default))


def created():
    return sa.Column(
        "created_at", sa.DateTime(timezone=True),
        nullable=False, server_default=sa.func.now(),
    )


def seq():
    return sa.Column(
        "change_seq", sa.BigInteger, nullable=False, server_default=sa.text("0")
    )


def sync(table):
    op.execute(f"""
        CREATE TRIGGER {table}_change_seq BEFORE INSERT OR UPDATE ON {table}
        FOR EACH ROW EXECUTE FUNCTION set_change_seq()
    """)
    op.create_index(f"{table}_change_seq_idx", table, ["shop_id", "change_seq"])


def sign_rule(more=""):
    op.drop_constraint("stock_moves_sign_matches_kind", "stock_moves", type_="check")
    op.create_check_constraint(
        "stock_moves_sign_matches_kind",
        "stock_moves",
        "(kind IN ('opening', 'intake', 'void', 'return') AND change > 0)"
        " OR (kind = 'sale' AND change < 0)"
        f" OR kind IN ('fix'{more})",
    )


def upgrade():
    op.add_column("products", flag("one_of_a_kind"))

    # ---- Places -----------------------------------------------------------
    op.create_table(
        "places",
        sa.Column("id", sa.Uuid, primary_key=True),
        shop(),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        flag("is_main"),
        flag("active", "true"),
        created(),
        seq(),
        sa.UniqueConstraint("shop_id", "id", name="places_shop_id_id_key"),
        sa.UniqueConstraint("shop_id", "name", name="places_name_key"),
        sa.CheckConstraint("kind IN ('shop', 'storage')", name="places_kind"),
        sa.CheckConstraint("active OR NOT is_main", name="places_main_is_active"),
    )
    op.create_index(
        "places_one_main_idx", "places", ["shop_id"], unique=True,
        postgresql_where=sa.text("is_main"),
    )
    sync("places")
    op.execute("""
        INSERT INTO places (id, shop_id, name, kind, is_main)
        SELECT gen_random_uuid(), id, 'Main shop', 'shop', true FROM shops
    """)

    # ---- Where everything happened ------------------------------------------
    op.execute("""
        CREATE FUNCTION set_main_place() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.place_id IS NULL THEN
                SELECT id INTO NEW.place_id FROM places
                WHERE shop_id = NEW.shop_id AND is_main;
            END IF;
            RETURN NEW;
        END
        $$
    """)
    for table in WITH_PLACE:
        op.add_column(table, sa.Column("place_id", sa.Uuid))
        # Moves are locked and never change. This only adds where they were,
        # and the lock is back before anyone else can reach the table.
        op.execute(f"ALTER TABLE {table} DISABLE TRIGGER USER")
        op.execute(f"""
            UPDATE {table} t SET place_id = p.id
            FROM places p WHERE p.shop_id = t.shop_id AND p.is_main
        """)
        op.execute(f"ALTER TABLE {table} ENABLE TRIGGER USER")
        op.alter_column(table, "place_id", nullable=False)
        op.create_foreign_key(
            f"{table}_place_id_fkey", table, "places",
            ["shop_id", "place_id"], ["shop_id", "id"],
        )
        op.execute(f"""
            CREATE TRIGGER {table}_main_place BEFORE INSERT ON {table}
            FOR EACH ROW EXECUTE FUNCTION set_main_place()
        """)

    # ---- Moving stock between places ----------------------------------------
    # What was moved is in stock_moves: one move out and one move in.
    op.create_table(
        "transfers",
        sa.Column("id", sa.Uuid, primary_key=True),
        shop(),
        sa.Column("from_place_id", sa.Uuid, nullable=False),
        sa.Column("to_place_id", sa.Uuid, nullable=False),
        sa.Column("note", sa.Text),
        sa.Column("user_id", sa.Uuid, nullable=False),
        sa.Column("device_id", sa.Text),
        sa.Column("happened_at", sa.DateTime(timezone=True), nullable=False),
        created(),
        link("transfers", "from_place_id", "places"),
        link("transfers", "to_place_id", "places"),
        link("transfers", "user_id", "users"),
        sa.CheckConstraint("from_place_id <> to_place_id", name="transfers_two_places"),
    )
    sign_rule(", 'transfer'")

    # ---- Inventory: where a size is kept ------------------------------------
    op.create_table(
        "inventory",
        shop(),
        sa.Column("variant_id", sa.Uuid, nullable=False),
        sa.Column("place_id", sa.Uuid, nullable=False),
        # True when a late sale means the last count here may be wrong.
        flag("needs_check"),
        seq(),
        sa.PrimaryKeyConstraint("shop_id", "variant_id", "place_id"),
        link("inventory", "variant_id", "variants"),
        link("inventory", "place_id", "places"),
    )
    op.execute("""
        INSERT INTO inventory (shop_id, variant_id, place_id, needs_check)
        SELECT v.shop_id, v.id, p.id, v.needs_check
        FROM variants v JOIN places p ON p.shop_id = v.shop_id AND p.is_main
    """)
    sync("inventory")
    op.execute("""
        CREATE FUNCTION add_inventory() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT FROM inventory WHERE shop_id = NEW.shop_id
                AND variant_id = NEW.variant_id AND place_id = NEW.place_id
            ) THEN
                INSERT INTO inventory (shop_id, variant_id, place_id)
                VALUES (NEW.shop_id, NEW.variant_id, NEW.place_id)
                ON CONFLICT DO NOTHING;
            END IF;
            RETURN NULL;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER stock_moves_inventory AFTER INSERT ON stock_moves
        FOR EACH ROW EXECUTE FUNCTION add_inventory()
    """)

    # ---- The counts -------------------------------------------------------
    op.execute("""
        CREATE VIEW place_stock AS
        SELECT i.shop_id, i.variant_id, i.place_id, i.needs_check,
               COALESCE(m.on_hand, 0) AS on_hand
        FROM inventory i
        LEFT JOIN LATERAL (
            SELECT SUM(change) AS on_hand FROM stock_moves
            WHERE shop_id = i.shop_id AND variant_id = i.variant_id
            AND place_id = i.place_id
        ) m ON true
    """)
    # A count below zero in one place needs a look, also when another place has
    # enough to hide it in the sum.
    op.execute("""
        CREATE OR REPLACE VIEW variant_stock AS
        SELECT v.id AS variant_id, v.shop_id,
               COALESCE(SUM(s.on_hand), 0)::bigint AS on_hand,
               COALESCE(BOOL_OR(s.needs_check OR s.on_hand < 0), false) AS needs_check
        FROM variants v
        LEFT JOIN place_stock s ON s.variant_id = v.id AND s.shop_id = v.shop_id
        GROUP BY v.id, v.shop_id
    """)


def downgrade():
    op.execute("""
        UPDATE variants v SET needs_check = s.needs_check
        FROM variant_stock s
        WHERE s.variant_id = v.id AND s.needs_check <> v.needs_check
    """)
    op.execute("DROP VIEW variant_stock")
    op.execute("""
        CREATE VIEW variant_stock AS
        SELECT v.id AS variant_id, v.shop_id,
               COALESCE(SUM(m.change), 0) AS on_hand
        FROM variants v
        LEFT JOIN stock_moves m ON m.variant_id = v.id AND m.shop_id = v.shop_id
        GROUP BY v.id, v.shop_id
    """)
    op.execute("DROP VIEW place_stock")
    op.execute("DROP TRIGGER stock_moves_inventory ON stock_moves")
    op.execute("DROP FUNCTION add_inventory()")
    op.drop_table("inventory")
    # Without places, a transfer is a move out and a move in of the same size.
    # Together they are zero, so no count changes when they go.
    op.execute("ALTER TABLE stock_moves DISABLE TRIGGER USER")
    op.execute("DELETE FROM stock_moves WHERE kind = 'transfer'")
    op.execute("ALTER TABLE stock_moves ENABLE TRIGGER USER")
    sign_rule()
    op.drop_table("transfers")
    for table in WITH_PLACE:
        op.execute(f"DROP TRIGGER {table}_main_place ON {table}")
        op.drop_column(table, "place_id")
    op.execute("DROP FUNCTION set_main_place()")
    op.drop_table("places")
    op.drop_column("products", "one_of_a_kind")
