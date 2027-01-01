"""A queue of slow work, kept in the database.

A job is saved in the same transaction as the thing it is about, so neither
can exist without the other. app.worker picks the jobs up.
"""
from datetime import timedelta
from uuid import UUID

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Job
from app.schemas import now

MAX_TRIES = 3
# After this long we believe the worker stopped halfway, and try again.
GIVE_UP_AFTER = timedelta(minutes=5)
OPEN = Job.status.in_(["waiting", "running"])


def add(db: Session, shop_id: UUID, kind: str, ref_ids: list[UUID]) -> None:
    """Work that is already waiting is not added again."""
    if not ref_ids:
        return
    rows = [{"shop_id": shop_id, "kind": kind, "ref_id": ref_id} for ref_id in ref_ids]
    db.execute(
        insert(Job).values(rows).on_conflict_do_nothing(
            index_elements=["shop_id", "kind", "ref_id"],
            index_where=text("status IN ('waiting', 'running')"),
        )
    )
    db.execute(select(func.pg_notify("jobs", "")))  # wakes the worker at once


def claim(db: Session) -> Job | None:
    """Take the next job, of any shop. Everything after this uses job.shop_id.

    SKIP LOCKED lets two workers run side by side and never take the same job.
    """
    job = db.scalars(
        select(Job)
        .where(OPEN, Job.run_after <= func.now())
        # A customer may be waiting for a search, and someone adding pieces for
        # the words. Saved photos can take their turn.
        .order_by(
            (Job.kind == "find_by_photo").desc(),
            (Job.kind == "describe_photo").desc(),
            Job.run_after,
        )
        .limit(1)
        .with_for_update(skip_locked=True)
    ).first()
    if job is not None:
        job.status = "running"
        job.tries += 1
        job.run_after = now() + GIVE_UP_AFTER
    db.commit()
    return job


def finish(db: Session, job: Job) -> None:
    job.status, job.error, job.finished_at = "done", None, now()
    db.commit()


def fail(db: Session, job: Job, error: Exception, final: bool = False) -> bool:
    """Try again later, or give up. True when given up."""
    job.error = f"{type(error).__name__}: {error}"[:500]
    gave_up = final or job.tries >= MAX_TRIES
    if gave_up:
        job.status, job.finished_at = "failed", now()
    else:
        job.status, job.run_after = "waiting", now() + timedelta(seconds=10**job.tries)
    db.commit()
    return gave_up
