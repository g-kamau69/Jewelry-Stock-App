"""Does each phone action once, however many times it arrives."""
from collections.abc import Callable
from dataclasses import dataclass
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.orm import Session

from app.errors import Problem
from app.models import ProcessedOp, Shop


@dataclass(frozen=True)
class Actor:
    """Who is doing this, and in which shop."""

    user_id: UUID
    shop_id: UUID
    role: str

    @property
    def is_owner(self) -> bool:
        return self.role == "owner"


@dataclass(frozen=True)
class Done:
    result: dict
    duplicate: bool


def run_op(
    db: Session,
    actor: Actor,
    op_id: UUID | None,
    op_type: str,
    work: Callable[[], BaseModel],
) -> Done:
    """Run work() in one transaction, unless this op_id was done before.

    The shop's row is locked first, so one shop's changes happen one at a time.
    Codes, average costs and return limits can then never clash. Other shops
    are not held up. With no op_id the work is simply run.
    """
    try:
        db.execute(
            select(Shop.id)
            .where(Shop.id == actor.shop_id)
            .with_for_update(key_share=True)
        )
        if op_id is not None:
            saved = db.get(ProcessedOp, (actor.shop_id, op_id))
            if saved is not None:
                if saved.op_type != op_type:
                    raise Problem(409, "This id was already used for something else")
                result = saved.result
                db.commit()
                return Done(result, duplicate=True)
        result = work().model_dump(mode="json")
        if op_id is not None:
            db.add(
                ProcessedOp(
                    shop_id=actor.shop_id,
                    op_id=op_id,
                    user_id=actor.user_id,
                    op_type=op_type,
                    result=result,
                )
            )
        db.commit()
        return Done(result, duplicate=False)
    except IntegrityError as error:
        db.rollback()
        raise Problem(409, "This clashes with something already saved") from error
    except DataError as error:
        db.rollback()
        raise Problem(422, "A value is too big or cannot be saved") from error
    except BaseException:
        db.rollback()
        raise
