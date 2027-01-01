"""Step 2: shops, variants and stock_moves.

A migration is a script that changes the shape of the database.
upgrade() makes the change. downgrade() takes it back.

Tests: tests/test_stock_moves.py. From the backend folder:

    .\\.venv\\Scripts\\python -m pytest
"""
from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    # ---- shops ----------------------------------------------------------
    op.create_table(
        "shops",
        # The phone makes the id, so there is no default here.
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("name", sa.Text, nullable=False),
        # server_default means the database fills this in by itself.
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        # A check is a rule every row must pass. It is written in SQL.
        # btrim removes spaces from both ends, so "   " is refused too.
        sa.CheckConstraint("length(btrim(name)) > 0", name="shops_name_not_blank"),
    )

    # ---- variants -------------------------------------------------------
    # Only the columns we need today. Later migrations add product, price,
    # size and the rest.
    op.create_table(
        "variants",
        sa.Column("id", sa.Uuid, primary_key=True),
        # ForeignKey: this shop must exist in the shops table.
        sa.Column("shop_id", sa.Uuid, sa.ForeignKey("shops.id"), nullable=False),
        sa.Column("label", sa.Text, nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index("variants_shop_id_idx", "variants", ["shop_id"])

    # ---- Part 1 and 2: stock_moves and its rules -------------------------
    # Every change to a count is one row here. The count is their sum.
    op.create_table(
        "stock_moves",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("shop_id", sa.Uuid, sa.ForeignKey("shops.id"), nullable=False),
        sa.Column("variant_id", sa.Uuid, sa.ForeignKey("variants.id"), nullable=False),
        sa.Column("change", sa.Integer, nullable=False),  # +5 or -1
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("reason", sa.Text),
        # What caused the move, like "sale" and that sale's id. No foreign key,
        # because it can point to different tables.
        sa.Column("ref_type", sa.Text),
        sa.Column("ref_id", sa.Uuid),
        sa.Column("unit_cost_cents", sa.BigInteger),
        # The foreign key comes with the users table.
        sa.Column("user_id", sa.Uuid, nullable=False),
        sa.Column("device_id", sa.Text),
        # When it happened (from the phone), and when the server got it.
        sa.Column("happened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("change <> 0", name="stock_moves_change_not_zero"),
        # A kind that is not listed matches no line, so it is refused.
        sa.CheckConstraint(
            "(kind IN ('opening', 'intake', 'void', 'return') AND change > 0)"
            " OR (kind = 'sale' AND change < 0)"
            " OR kind = 'fix'",
            name="stock_moves_sign_matches_kind",
        ),
        # Without IS NOT NULL a missing reason would get through: the check
        # would come out as NULL, and only false is refused.
        sa.CheckConstraint(
            "kind <> 'fix' OR (reason IS NOT NULL AND length(btrim(reason)) > 0)",
            name="stock_moves_fix_has_reason",
        ),
    )
    # Finds one variant's moves without reading every row.
    op.create_index("stock_moves_variant_id_idx", "stock_moves", ["variant_id"])

    # ---- Part 3: moves are never changed or deleted -----------------------
    # The database runs this function by itself before any such change, and
    # the error stops the change.
    op.execute("""
        CREATE FUNCTION stock_moves_locked() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION
                'Stock moves are never changed or deleted. Add a new move instead.';
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER stock_moves_locked
        BEFORE UPDATE OR DELETE OR TRUNCATE ON stock_moves
        FOR EACH STATEMENT EXECUTE FUNCTION stock_moves_locked()
    """)

    # ---- Part 4: the count -----------------------------------------------
    # LEFT JOIN keeps variants that have no moves yet. Their sum is NULL, and
    # COALESCE turns that into 0.
    op.execute("""
        CREATE VIEW variant_stock AS
        SELECT v.id AS variant_id, v.shop_id,
               COALESCE(SUM(m.change), 0) AS on_hand
        FROM variants v
        LEFT JOIN stock_moves m ON m.variant_id = v.id
        GROUP BY v.id, v.shop_id
    """)


def downgrade():
    # Newest first: a table cannot be dropped while something still uses it.
    # The trigger, checks and index go away with their table.
    op.execute("DROP VIEW variant_stock")
    op.drop_table("stock_moves")
    op.execute("DROP FUNCTION stock_moves_locked()")
    op.drop_table("variants")
    op.drop_table("shops")
