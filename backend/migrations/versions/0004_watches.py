"""Watches, for shops opened before Watches was in the starting list."""
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    # A shop that made its own Watches, or uses WT for something else, is left alone.
    op.execute("""
        INSERT INTO categories (id, shop_id, name, code_prefix)
        SELECT gen_random_uuid(), s.id, 'Watches', 'WT'
        FROM shops s
        WHERE NOT EXISTS (
            SELECT 1 FROM categories c
            WHERE c.shop_id = s.id
              AND (c.code_prefix = 'WT' OR lower(c.name) IN ('watch', 'watches'))
        )
    """)


def downgrade():
    # Only where nothing was ever added to it.
    op.execute("""
        DELETE FROM categories c
        WHERE c.code_prefix = 'WT' AND c.name = 'Watches' AND c.next_number = 1
          AND NOT EXISTS (SELECT 1 FROM products p WHERE p.category_id = c.id)
          AND NOT EXISTS (SELECT 1 FROM stock_counts n WHERE n.category_id = c.id)
    """)
