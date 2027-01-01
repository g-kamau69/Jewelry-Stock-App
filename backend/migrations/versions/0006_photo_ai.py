"""Find a piece by its photo: background jobs, photo numbers, and what AI said.

- jobs: slow work, done by app.worker so that no request waits for it.
- photo_embeddings: one row of numbers per photo and model. They are not on
  the photos table, because every change there is sent to every phone.
- ai_suggestions: what the AI answered and what the person picked. This shows
  how often it is right. It never changes a product or a count.

The numbers need the pgvector extension. Neon has it. On this computer it
comes with the database image in docker-compose.yml.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.types import UserDefinedType

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


class Vector(UserDefinedType):
    def get_col_spec(self, **kw):
        return "vector"  # no fixed length: each model has its own


def key():
    return sa.Column("id", sa.Uuid, primary_key=True)


def shop():
    return sa.Column("shop_id", sa.Uuid, sa.ForeignKey("shops.id"), nullable=False)


def time(name, now=True):
    return sa.Column(
        name, sa.DateTime(timezone=True),
        nullable=not now, server_default=sa.func.now() if now else None,
    )


def link(table, column, parent):
    """This column points to a row of the same shop."""
    return sa.ForeignKeyConstraint(
        ["shop_id", column], [f"{parent}.shop_id", f"{parent}.id"],
        name=f"{table}_{column}_fkey",
    )


def upgrade():
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.create_table(
        "jobs",
        key(),
        shop(),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("ref_id", sa.Uuid, nullable=False),
        sa.Column("status", sa.Text, nullable=False, server_default="waiting"),
        sa.Column("tries", sa.Integer, nullable=False, server_default="0"),
        time("run_after"),
        sa.Column("error", sa.Text),
        time("created_at"),
        time("finished_at", now=False),
        sa.CheckConstraint(
            "status IN ('waiting', 'running', 'done', 'failed')", name="jobs_status"
        ),
    )
    # The same work is never in the queue twice.
    op.create_index(
        "jobs_open_key", "jobs", ["shop_id", "kind", "ref_id"], unique=True,
        postgresql_where=sa.text("status IN ('waiting', 'running')"),
    )
    op.create_index(
        "jobs_next_idx", "jobs", ["run_after"],
        postgresql_where=sa.text("status IN ('waiting', 'running')"),
    )
    op.create_table(
        "photo_embeddings",
        shop(),
        sa.Column("photo_id", sa.Uuid, nullable=False),
        sa.Column("model", sa.Text, nullable=False),
        sa.Column("vector", Vector(), nullable=False),
        time("created_at"),
        sa.PrimaryKeyConstraint("shop_id", "model", "photo_id"),
        link("photo_embeddings", "photo_id", "photos"),
    )
    op.create_table(
        "ai_suggestions",
        key(),
        shop(),
        sa.Column("user_id", sa.Uuid, nullable=False),
        sa.Column("kind", sa.Text, nullable=False),
        sa.Column("status", sa.Text, nullable=False, server_default="waiting"),
        sa.Column("photo", sa.LargeBinary),  # erased as soon as it has been read
        sa.Column("model", sa.Text),
        sa.Column("took_ms", sa.Integer),
        sa.Column("said", JSONB),
        sa.Column("answer", sa.Text),
        sa.Column("product_id", sa.Uuid),
        time("answered_at", now=False),
        time("created_at"),
        link("ai_suggestions", "user_id", "users"),
        link("ai_suggestions", "product_id", "products"),
        sa.CheckConstraint(
            "status IN ('waiting', 'ready', 'failed')", name="ai_suggestions_status"
        ),
        sa.CheckConstraint(
            "answer IN ('picked', 'none')", name="ai_suggestions_answer"
        ),
        sa.CheckConstraint(
            "(answer IS NOT DISTINCT FROM 'picked') = (product_id IS NOT NULL)",
            name="ai_suggestions_product",
        ),
    )
    op.create_index(
        "ai_suggestions_shop_idx", "ai_suggestions", ["shop_id", "created_at"]
    )


def downgrade():
    op.drop_table("ai_suggestions")
    op.drop_table("photo_embeddings")
    op.drop_table("jobs")
    op.execute("DROP EXTENSION IF EXISTS vector")
