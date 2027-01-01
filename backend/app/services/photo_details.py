"""Describe a new piece from its photo, so she types less.

The phone sends a small photo of a piece that is not saved yet. The answer is
only a suggestion: she checks it on the screen and saves the piece herself.
When she does, the piece is linked to the suggestion. So we can see later how
often the model was right, and learn from what she changed.
"""
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import ai
from app.models import Category, Job, Suggestion
from app.schemas import PhotoDetailsOut, now
from app.services import photo_search
from app.services.ops import Actor

KIND = "describe_photo"
# A shop can name its categories as it likes. First the letters are compared,
# then these words with the name.
NAMES = {
    "NK": ("necklace", "pendant", "chain"),
    "ER": ("earring",),
    "BR": ("bracelet", "bangle"),
    "RG": ("ring",),
    "AN": ("anklet",),
    "WT": ("watch",),
    "ST": ("set",),
    "OT": ("other",),
}


def start(
    db: Session, actor: Actor, details_id: UUID, photo: bytes
) -> PhotoDetailsOut:
    return out(db, photo_search.ask(db, actor, KIND, details_id, photo))


def result(db: Session, shop_id: UUID, details_id: UUID) -> PhotoDetailsOut:
    return out(db, photo_search.find_search(db, shop_id, details_id, KIND))


def out(db: Session, row: Suggestion) -> PhotoDetailsOut:
    said = {part["field"]: part["value"] for part in row.said or []}
    kind = said.pop("category", None)
    return PhotoDetailsOut(
        id=row.id,
        status=row.status,
        category_id=category_for(db, row.shop_id, kind) if kind else None,
        **said,
    )


def category_for(db: Session, shop_id: UUID, kind: str) -> UUID | None:
    """The shop's own category for what the model saw, if it has one."""
    query = select(Category).where(Category.shop_id == shop_id)
    categories = list(db.scalars(query.order_by(Category.created_at, Category.id)))
    for category in categories:
        if category.code_prefix == kind:
            return category.id
    for word in NAMES[kind]:
        for category in categories:
            # "Rings" starts with ring, "Earrings" only has it inside.
            parts = category.name.lower().replace("-", " ").split()
            if any(part.startswith(word) for part in parts):
                return category.id
    return None


def piece_saved(
    db: Session, actor: Actor, details_id: UUID, product_id: UUID
) -> None:
    """She saved the piece. A lost suggestion must never stop that."""
    row = db.scalars(
        select(Suggestion).where(
            Suggestion.shop_id == actor.shop_id,
            Suggestion.id == details_id,
            Suggestion.kind == KIND,
        )
    ).first()
    if row is not None and row.answer is None:
        row.product_id, row.answer, row.answered_at = product_id, "picked", now()


def describe_photo(db: Session, model: ai.Embedder, job: Job) -> None:
    from app.ai.describe import describe  # needs numpy, which only the worker has

    photo_search.answer_photo(
        db, model, job, lambda numbers: describe(model.name, numbers)
    )


WORK = {KIND: describe_photo}
