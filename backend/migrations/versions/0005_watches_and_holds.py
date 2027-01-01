"""Type and gender for watches, and pieces reserved for a customer.

A reservation never changes a count: the piece is still in the shop. It only
says that it is spoken for.
"""
from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("products", sa.Column("kind", sa.Text))
    op.add_column("products", sa.Column("gender", sa.Text))
    op.create_check_constraint(
        "products_gender", "products", "gender IN ('women', 'men', 'unisex')"
    )
    op.create_table(
        "holds",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("shop_id", sa.Uuid, sa.ForeignKey("shops.id"), nullable=False),
        sa.Column("variant_id", sa.Uuid, nullable=False),
        sa.Column("qty", sa.Integer, nullable=False),
        sa.Column("customer", sa.Text, nullable=False),
        sa.Column("until", sa.DateTime(timezone=True)),
        sa.Column("status", sa.Text, nullable=False, server_default="open"),
        sa.Column("user_id", sa.Uuid, nullable=False),
        sa.Column("device_id", sa.Text),
        sa.Column("happened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True)),
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            nullable=False, server_default=sa.func.now(),
        ),
        sa.Column(
            "change_seq", sa.BigInteger, nullable=False, server_default=sa.text("0")
        ),
        sa.ForeignKeyConstraint(
            ["shop_id", "variant_id"], ["variants.shop_id", "variants.id"],
            name="holds_variant_id_fkey",
        ),
        sa.ForeignKeyConstraint(
            ["shop_id", "user_id"], ["users.shop_id", "users.id"],
            name="holds_user_id_fkey",
        ),
        sa.CheckConstraint("qty > 0", name="holds_qty"),
        sa.CheckConstraint("status IN ('open', 'sold', 'released')", name="holds_status"),
    )
    op.execute("""
        CREATE TRIGGER holds_change_seq BEFORE INSERT OR UPDATE ON holds
        FOR EACH ROW EXECUTE FUNCTION set_change_seq()
    """)
    op.create_index("holds_change_seq_idx", "holds", ["shop_id", "change_seq"])
    op.create_index("holds_variant_idx", "holds", ["shop_id", "variant_id"])


def downgrade():
    op.drop_table("holds")
    op.drop_constraint("products_gender", "products")
    op.drop_column("products", "gender")
    op.drop_column("products", "kind")
