"""A stock move and its variant must belong to the same shop.

0001 checked that the shop exists and that the variant exists, but not that
they belong together. Now the link uses both columns, so the pair must match.
"""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    # A foreign key can only point to columns that are unique together.
    op.create_unique_constraint(
        "variants_shop_id_id_key", "variants", ["shop_id", "id"]
    )
    op.create_foreign_key(
        "stock_moves_shop_variant_fkey",
        "stock_moves",
        "variants",
        ["shop_id", "variant_id"],
        ["shop_id", "id"],
    )
    # The new link covers everything the old one did.
    op.drop_constraint(
        "stock_moves_variant_id_fkey", "stock_moves", type_="foreignkey"
    )


def downgrade():
    op.create_foreign_key(
        "stock_moves_variant_id_fkey",
        "stock_moves",
        "variants",
        ["variant_id"],
        ["id"],
    )
    op.drop_constraint(
        "stock_moves_shop_variant_fkey", "stock_moves", type_="foreignkey"
    )
    op.drop_constraint("variants_shop_id_id_key", "variants", type_="unique")
