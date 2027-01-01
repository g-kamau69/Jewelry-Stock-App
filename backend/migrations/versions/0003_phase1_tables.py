"""The rest of the phase 1 tables: people, products, sales, restocks, counts.

Two ideas run through all of them:

- Links between shop tables use (shop_id, id), so a row can never point at
  another shop's row.
- Rows the phone keeps a copy of have change_seq. The database raises the
  shop's own counter on every save, so a phone can ask "what changed since
  1042?". Raising it locks the shop's row until the save is finished, so the
  numbers always appear in order and a phone can never skip one.
"""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

SYNCED = ["categories", "channels", "products", "variants", "photos", "stock_moves"]


def key():
    return sa.Column("id", sa.Uuid, primary_key=True)


def shop():
    return sa.Column("shop_id", sa.Uuid, sa.ForeignKey("shops.id"), nullable=False)


def uid(name, required=True):
    return sa.Column(name, sa.Uuid, nullable=not required)


def text(name, required=False, default=None):
    return sa.Column(name, sa.Text, nullable=not required, server_default=default)


def number(name, required=True, default=None):
    return sa.Column(name, sa.Integer, nullable=not required, server_default=default)


def cents(name, required=False):
    return sa.Column(name, sa.BigInteger, nullable=not required)


def flag(name, default):
    return sa.Column(name, sa.Boolean, nullable=False, server_default=sa.text(default))


def time(name, required=True, now=False):
    return sa.Column(
        name,
        sa.DateTime(timezone=True),
        nullable=not required,
        server_default=sa.func.now() if now else None,
    )


def created():
    return time("created_at", now=True)


def seq():
    # The trigger below fills this in.
    return sa.Column(
        "change_seq", sa.BigInteger, nullable=False, server_default=sa.text("0")
    )


def link(table, column, parent):
    """This column points to a row of the same shop."""
    return sa.ForeignKeyConstraint(
        ["shop_id", column],
        [f"{parent}.shop_id", f"{parent}.id"],
        name=f"{table}_{column}_fkey",
    )


def linkable(table):
    """Lets other tables point here with (shop_id, id)."""
    return sa.UniqueConstraint("shop_id", "id", name=f"{table}_shop_id_id_key")


def check(name, rule):
    return sa.CheckConstraint(rule, name=name)


def upgrade():
    op.add_column(
        "shops",
        sa.Column(
            "change_seq", sa.BigInteger, nullable=False, server_default=sa.text("0")
        ),
    )

    # ---- People -----------------------------------------------------------
    op.create_table(
        "users",
        key(),
        shop(),
        text("name", required=True),
        text("phone", required=True),
        text("pin_hash", required=True),
        text("role", required=True),
        flag("active", "true"),
        number("failed_logins", default="0"),
        time("locked_until", required=False),
        created(),
        linkable("users"),
        # Login only has a phone number, so it must be unique in every shop.
        sa.UniqueConstraint("phone", name="users_phone_key"),
        check("users_role", "role IN ('owner', 'staff')"),
    )
    op.create_table(
        "logins",
        # Only a fingerprint of the token is kept, so a stolen copy of the
        # database cannot be used to log in.
        sa.Column("token_hash", sa.Text, primary_key=True),
        shop(),
        uid("user_id"),
        time("expires_at"),
        created(),
        link("logins", "user_id", "users"),
    )

    # ---- Products ---------------------------------------------------------
    op.create_table(
        "categories",
        key(),
        shop(),
        text("name", required=True),
        text("code_prefix", required=True),
        number("next_number", default="1"),
        created(),
        seq(),
        linkable("categories"),
        sa.UniqueConstraint("shop_id", "code_prefix", name="categories_prefix_key"),
    )
    op.create_table(
        "products",
        key(),
        shop(),
        text("code", required=True),
        text("name", required=True),
        uid("category_id"),
        text("price_mode", required=True),
        # The price of one piece, or of one gram when sold by weight.
        cents("price_cents"),
        text("metal"),
        sa.Column("weight_g", sa.Numeric(10, 3)),
        text("purity"),
        text("status", required=True, default="active"),
        text("notes"),
        created(),
        seq(),
        linkable("products"),
        sa.UniqueConstraint("shop_id", "code", name="products_code_key"),
        link("products", "category_id", "categories"),
        check("products_price_mode", "price_mode IN ('piece', 'weight')"),
        check("products_status", "status IN ('active', 'archived')"),
        check("products_price", "price_cents >= 0"),
        check("products_weight", "weight_g > 0"),
        check(
            "products_weight_needs_details",
            "price_mode <> 'weight' OR (weight_g IS NOT NULL AND purity IS NOT NULL)",
        ),
    )
    # variants has no rows yet, so required columns can be added directly.
    for column in [
        uid("product_id"),
        text("size"),
        text("colour"),
        text("metal"),
        text("code", required=True),
        number("low_level", default="1"),
        cents("price_cents"),
        sa.Column("weight_g_override", sa.Numeric(10, 3)),
        cents("avg_cost_cents"),
        flag("is_default", "false"),
        # True when a late sale means the last count may be wrong.
        flag("needs_check", "false"),
        seq(),
    ]:
        op.add_column("variants", column)
    op.create_foreign_key(
        "variants_product_id_fkey",
        "variants",
        "products",
        ["shop_id", "product_id"],
        ["shop_id", "id"],
    )
    op.create_unique_constraint("variants_code_key", "variants", ["shop_id", "code"])
    op.create_check_constraint("variants_low_level", "variants", "low_level >= 0")
    op.create_check_constraint("variants_price", "variants", "price_cents >= 0")
    op.create_check_constraint("variants_cost", "variants", "avg_cost_cents >= 0")
    op.create_check_constraint("variants_weight", "variants", "weight_g_override > 0")
    op.create_index("variants_product_idx", "variants", ["shop_id", "product_id"])

    op.create_table(
        "photos",
        key(),
        shop(),
        uid("product_id"),
        text("object_key", required=True),
        text("thumb_key", required=True),
        number("bytes"),
        time("taken_at", required=False),
        number("sort_order", default="0"),
        flag("is_cover", "false"),
        text("status", required=True, default="pending"),
        created(),
        seq(),
        linkable("photos"),
        link("photos", "product_id", "products"),
        # A removed photo keeps its row, so the other phones hear about it.
        check("photos_status", "status IN ('pending', 'uploaded', 'removed')"),
    )
    op.create_index(
        "photos_one_cover_idx",
        "photos",
        ["product_id"],
        unique=True,
        postgresql_where=sa.text("is_cover"),
    )
    op.create_index("photos_product_idx", "photos", ["shop_id", "product_id"])

    # ---- Sales ------------------------------------------------------------
    op.create_table(
        "channels",
        key(),
        shop(),
        text("name", required=True),
        text("group", required=True),
        number("sort_order", default="0"),
        flag("active", "true"),
        created(),
        seq(),
        linkable("channels"),
        sa.UniqueConstraint("shop_id", "name", name="channels_name_key"),
    )
    op.create_table(
        "sales",
        key(),
        shop(),
        time("happened_at"),
        cents("total_cents", required=True),
        uid("channel_id"),
        text("payment_method", required=True),
        text("mpesa_ref"),
        text("source_post"),
        text("status", required=True, default="done"),
        text("void_reason"),
        uid("user_id"),
        text("device_id"),
        created(),
        linkable("sales"),
        link("sales", "channel_id", "channels"),
        link("sales", "user_id", "users"),
        check("sales_payment_method", "payment_method IN ('cash', 'mpesa', 'other')"),
        check("sales_status", "status IN ('done', 'voided')"),
        check("sales_total", "total_cents >= 0"),
    )
    op.create_index("sales_happened_idx", "sales", ["shop_id", "happened_at"])
    op.create_table(
        "sale_items",
        key(),
        shop(),
        uid("sale_id"),
        uid("variant_id"),
        number("qty"),
        cents("unit_price_cents", required=True),
        # The average cost at the moment of sale, so old profit never changes.
        cents("unit_cost_cents"),
        created(),
        link("sale_items", "sale_id", "sales"),
        link("sale_items", "variant_id", "variants"),
        check("sale_items_qty", "qty > 0"),
        check("sale_items_price", "unit_price_cents >= 0"),
    )
    op.create_index("sale_items_sale_idx", "sale_items", ["shop_id", "sale_id"])

    # ---- Restocks ---------------------------------------------------------
    op.create_table(
        "intakes",
        key(),
        shop(),
        text("supplier"),
        text("note"),
        time("happened_at"),
        text("status", required=True, default="done"),
        uid("user_id"),
        created(),
        linkable("intakes"),
        link("intakes", "user_id", "users"),
    )
    op.create_table(
        "intake_lines",
        key(),
        shop(),
        uid("intake_id"),
        uid("variant_id"),
        number("received_qty"),
        cents("unit_cost_cents"),
        created(),
        link("intake_lines", "intake_id", "intakes"),
        link("intake_lines", "variant_id", "variants"),
        check("intake_lines_qty", "received_qty > 0"),
        check("intake_lines_cost", "unit_cost_cents >= 0"),
    )
    op.create_index("intake_lines_intake_idx", "intake_lines", ["shop_id", "intake_id"])

    # ---- Stock moves: catch up with the new tables -------------------------
    op.create_foreign_key(
        "stock_moves_user_id_fkey",
        "stock_moves",
        "users",
        ["shop_id", "user_id"],
        ["shop_id", "id"],
    )
    op.add_column("stock_moves", seq())
    op.create_unique_constraint(
        "stock_moves_shop_id_id_key", "stock_moves", ["shop_id", "id"]
    )
    op.create_index("stock_moves_shop_variant_idx", "stock_moves", ["shop_id", "variant_id"])
    op.create_index("stock_moves_ref_idx", "stock_moves", ["shop_id", "ref_id"])

    # ---- Quick counts -----------------------------------------------------
    op.create_table(
        "stock_counts",
        key(),
        shop(),
        text("scope", required=True),
        uid("category_id", required=False),
        time("started_at"),
        time("finished_at", required=False),
        uid("user_id"),
        created(),
        linkable("stock_counts"),
        link("stock_counts", "category_id", "categories"),
        link("stock_counts", "user_id", "users"),
        check(
            "stock_counts_scope",
            "(scope = 'all' AND category_id IS NULL)"
            " OR (scope = 'category' AND category_id IS NOT NULL)",
        ),
    )
    op.create_table(
        "count_lines",
        key(),
        shop(),
        uid("count_id"),
        uid("variant_id"),
        number("expected"),
        number("counted"),
        text("reason"),
        uid("move_id", required=False),
        time("happened_at"),
        created(),
        link("count_lines", "count_id", "stock_counts"),
        link("count_lines", "variant_id", "variants"),
        link("count_lines", "move_id", "stock_moves"),
        check("count_lines_counted", "counted >= 0"),
        # A move exists exactly when the numbers differ.
        check(
            "count_lines_move_when_different",
            "(expected = counted) = (move_id IS NULL)",
        ),
    )
    op.create_index("count_lines_count_idx", "count_lines", ["shop_id", "count_id"])
    op.create_index("count_lines_variant_idx", "count_lines", ["shop_id", "variant_id"])

    # ---- Ops already done, so a resend gives the same answer ---------------
    op.create_table(
        "processed_ops",
        sa.Column("shop_id", sa.Uuid, sa.ForeignKey("shops.id"), primary_key=True),
        sa.Column("op_id", sa.Uuid, primary_key=True),
        uid("user_id"),
        text("op_type", required=True),
        time("received_at", now=True),
        sa.Column("result", sa.JSON, nullable=False),
        link("processed_ops", "user_id", "users"),
    )

    # ---- change_seq --------------------------------------------------------
    op.execute("""
        CREATE FUNCTION set_change_seq() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            UPDATE shops SET change_seq = change_seq + 1
            WHERE id = NEW.shop_id
            RETURNING change_seq INTO NEW.change_seq;
            -- An unknown shop is refused by the foreign key, just after this.
            NEW.change_seq := COALESCE(NEW.change_seq, 0);
            RETURN NEW;
        END
        $$
    """)
    for table in SYNCED:
        op.execute(f"""
            CREATE TRIGGER {table}_change_seq BEFORE INSERT OR UPDATE ON {table}
            FOR EACH ROW EXECUTE FUNCTION set_change_seq()
        """)
        op.create_index(f"{table}_change_seq_idx", table, ["shop_id", "change_seq"])

    # Joining on shop_id too lets the database skip every other shop's moves.
    op.execute("""
        CREATE OR REPLACE VIEW variant_stock AS
        SELECT v.id AS variant_id, v.shop_id,
               COALESCE(SUM(m.change), 0) AS on_hand
        FROM variants v
        LEFT JOIN stock_moves m ON m.variant_id = v.id AND m.shop_id = v.shop_id
        GROUP BY v.id, v.shop_id
    """)


def downgrade():
    op.execute("""
        CREATE OR REPLACE VIEW variant_stock AS
        SELECT v.id AS variant_id, v.shop_id,
               COALESCE(SUM(m.change), 0) AS on_hand
        FROM variants v
        LEFT JOIN stock_moves m ON m.variant_id = v.id
        GROUP BY v.id, v.shop_id
    """)
    for table in SYNCED:
        op.execute(f"DROP TRIGGER {table}_change_seq ON {table}")
        op.drop_index(f"{table}_change_seq_idx", table)
    op.execute("DROP FUNCTION set_change_seq()")
    for table in ["processed_ops", "count_lines", "stock_counts"]:
        op.drop_table(table)
    op.drop_index("stock_moves_ref_idx", "stock_moves")
    op.drop_index("stock_moves_shop_variant_idx", "stock_moves")
    op.drop_constraint("stock_moves_shop_id_id_key", "stock_moves")
    op.drop_column("stock_moves", "change_seq")
    op.drop_constraint("stock_moves_user_id_fkey", "stock_moves")
    for table in ["intake_lines", "intakes", "sale_items", "sales", "channels", "photos"]:
        op.drop_table(table)
    op.drop_constraint("variants_product_id_fkey", "variants")
    op.drop_index("variants_product_idx", "variants")
    for column in [
        "product_id", "size", "colour", "metal", "code", "low_level", "price_cents",
        "weight_g_override", "avg_cost_cents", "is_default", "needs_check", "change_seq",
    ]:
        op.drop_column("variants", column)
    for table in ["products", "categories", "logins", "users"]:
        op.drop_table(table)
    op.drop_column("shops", "change_seq")
