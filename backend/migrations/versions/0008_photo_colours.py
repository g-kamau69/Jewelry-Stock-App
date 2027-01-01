"""A photo can show one of the colours its piece comes in.

Empty means the photo is for the whole piece. Photos from before stay that way.
"""
from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("photos", sa.Column("colour", sa.Text))


def downgrade():
    op.drop_column("photos", "colour")
