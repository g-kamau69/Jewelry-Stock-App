"""Does the slow work in the background. Start it with: python -m app.worker

It waits for jobs in the database and runs them one at a time. The API never
waits for it, and the shop keeps working when it is off.
"""
import logging

import psycopg
from sqlalchemy.orm import Session

from app import ai
from app.database import engine
from app.services import jobs, photo_details, photo_search

log = logging.getLogger("worker")
WORK = photo_search.WORK | photo_details.WORK
LOOK_AGAIN = 30  # seconds, for jobs that wait to be tried again


def work_once(db: Session, model: ai.Embedder) -> bool:
    """Do one job. False when there is nothing to do."""
    from app.ai.models import BadPhoto

    job = jobs.claim(db)
    if job is None:
        return False
    kind, tries = job.kind, job.tries
    try:
        WORK[kind](db, model, job)
        jobs.finish(db, job)
        log.info("%s done", kind)
    except Exception as error:  # one bad job must not stop the others
        db.rollback()
        log.warning("%s failed, try %s: %s", kind, tries, error)
        if jobs.fail(db, job, error, final=isinstance(error, BadPhoto)):
            photo_search.give_up(db, job)
    return True


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    if not ai.is_on():
        log.info("AI_MODEL is empty, so there is nothing to do")
        return
    log.info("Getting %s ready", ai.model_name())
    model = ai.load()
    url = engine.url.set(drivername="postgresql")
    with psycopg.connect(
        url.render_as_string(hide_password=False), autocommit=True
    ) as bell:
        bell.execute("LISTEN jobs")  # the database rings when a job is added
        with Session(engine) as db:
            photo_search.queue_missing(db, model.name)
        log.info("Ready")
        while True:
            with Session(engine) as db:
                while work_once(db, model):
                    pass
            for _ in bell.notifies(timeout=LOOK_AGAIN, stop_after=1):
                pass


if __name__ == "__main__":
    main()
