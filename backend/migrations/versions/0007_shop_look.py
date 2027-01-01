"""Each shop has its own look: a colour, a logo and a welcome photo.

Until now the look of the first shop was built into the app. Every shop that is
here already keeps that look, so nobody's app changes. A new shop starts plain.

The pictures are kept here and not in the photo bucket: there are two small ones
for each shop, and they must show even when the bucket is not set up.
"""
from pathlib import Path
from uuid import uuid4

from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

FIRST_SHOP = Path(__file__).resolve().parent.parent / "first_shop"
COLOUR = "#47593a"
PICTURES = [
    ("logo", "image/svg+xml", "logo.svg"),
    ("welcome", "image/webp", "welcome.webp"),
]


def upgrade():
    op.add_column("shops", sa.Column("colour", sa.Text))
    op.create_check_constraint("shops_colour", "shops", "colour ~ '^#[0-9a-f]{6}$'")
    pictures = op.create_table(
        "shop_pictures",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("shop_id", sa.Uuid, sa.ForeignKey("shops.id"), nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("content_type", sa.Text, nullable=False),
        sa.Column("data", sa.LargeBinary, nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            nullable=False, server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("shop_id", "kind", name="shop_pictures_kind_key"),
        sa.CheckConstraint("kind IN ('logo', 'welcome')", name="shop_pictures_kind"),
    )
    db = op.get_bind()
    db.execute(sa.text("UPDATE shops SET colour = :colour"), {"colour": COLOUR})
    rows = [
        {
            "id": uuid4(), "shop_id": shop_id, "kind": kind,
            "content_type": content_type, "data": (FIRST_SHOP / file).read_bytes(),
        }
        for shop_id in db.scalars(sa.text("SELECT id FROM shops")).all()
        for kind, content_type, file in PICTURES
    ]
    if rows:
        op.bulk_insert(pictures, rows)


def downgrade():
    op.drop_table("shop_pictures")
    op.drop_constraint("shops_colour", "shops")
    op.drop_column("shops", "colour")
