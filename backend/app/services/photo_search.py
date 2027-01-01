"""Find a piece by its photo.

Saving: a new photo gets its numbers from the model (job "index_photo").
Searching: the phone sends a small photo, the model makes its numbers (job
"find_by_photo"), and the database gives the pieces whose numbers are most
alike. It only suggests. The person picks the piece, and then the size.
"""
import time
from collections.abc import Callable
from datetime import timedelta
from uuid import UUID

from sqlalchemy import Float, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app import ai
from app.errors import Problem, not_found
from app.models import Job, Photo, PhotoEmbedding, Product, Suggestion
from app.schemas import SearchAnswer, SearchOut, now
from app.services import jobs, storage
from app.services.ops import Actor

KIND = "find_by_photo"
INDEX = "index_photo"
SHOWN = 5
MAX_BYTES = 200_000  # the phone sends a 320 pixel photo of about 20 KB
# Nobody is still looking at the screen after this.
TOO_LATE = timedelta(minutes=2)


# ---- What the API does ------------------------------------------------------


def photo_saved(db: Session, photo: Photo) -> None:
    if ai.is_on():
        jobs.add(db, photo.shop_id, INDEX, [photo.id])


def start(db: Session, actor: Actor, search_id: UUID, photo: bytes) -> SearchOut:
    return SearchOut.model_validate(ask(db, actor, KIND, search_id, photo))


def ask(
    db: Session, actor: Actor, kind: str, search_id: UUID, photo: bytes
) -> Suggestion:
    """Safe to send again: the same id is the same question."""
    if not ai.is_on():
        raise Problem(503, "Photo AI is not turned on")
    if len(photo) > MAX_BYTES:
        raise Problem(413, "This photo is too big")
    if not photo.startswith(b"\xff\xd8"):
        raise Problem(422, "This is not a JPEG photo")
    search = db.get(Suggestion, search_id)
    if search is None:
        search = Suggestion(
            id=search_id, shop_id=actor.shop_id, user_id=actor.user_id,
            kind=kind, photo=photo,
        )
        db.add(search)
        db.flush()
        jobs.add(db, actor.shop_id, kind, [search.id])
    elif search.shop_id != actor.shop_id or search.kind != kind:
        raise Problem(409, "This id is already used")
    return search


def find_search(
    db: Session, shop_id: UUID, search_id: UUID, kind: str = KIND
) -> Suggestion:
    search = db.scalars(
        select(Suggestion).where(
            Suggestion.shop_id == shop_id,
            Suggestion.id == search_id,
            Suggestion.kind == kind,
        )
    ).first()
    if search is None:
        raise not_found("Search")
    return search


def result(db: Session, shop_id: UUID, search_id: UUID) -> SearchOut:
    return SearchOut.model_validate(find_search(db, shop_id, search_id))


def answer(
    db: Session, actor: Actor, search_id: UUID, data: SearchAnswer
) -> SearchOut:
    """Remember which piece it was. This tells us how good the model is."""
    search = find_search(db, actor.shop_id, search_id)
    if data.product_id:
        mine = select(Product.id).where(
            Product.shop_id == actor.shop_id, Product.id == data.product_id
        )
        if db.scalar(mine) is None:
            raise not_found("Product")
    search.product_id = data.product_id
    search.answer = "picked" if data.product_id else "none"
    search.answered_at = now()
    db.flush()
    return SearchOut.model_validate(search)


# ---- What the worker does ---------------------------------------------------


def queue_missing(db: Session, model: str) -> None:
    """Photos saved while AI was off, or read by an older model."""
    has_numbers = select(PhotoEmbedding.photo_id).where(
        PhotoEmbedding.shop_id == Photo.shop_id,
        PhotoEmbedding.photo_id == Photo.id,
        PhotoEmbedding.model == model,
    )
    missing = select(Photo.shop_id, Photo.id).where(
        Photo.status == "uploaded", ~has_numbers.exists()
    )
    shops: dict[UUID, list[UUID]] = {}
    for shop_id, photo_id in db.execute(missing):
        shops.setdefault(shop_id, []).append(photo_id)
    for shop_id, photo_ids in shops.items():
        for first in range(0, len(photo_ids), 1000):
            jobs.add(db, shop_id, INDEX, photo_ids[first : first + 1000])
    db.commit()


def index_photo(db: Session, model: ai.Embedder, job: Job) -> None:
    photo = db.scalars(
        select(Photo).where(Photo.shop_id == job.shop_id, Photo.id == job.ref_id)
    ).first()
    if photo is None or photo.status != "uploaded":
        return
    key = photo.thumb_key  # the model looks at 224 pixels, so the small one will do
    db.commit()  # do not hold the database while the model works
    numbers = model.embed(storage.read(key))
    row = insert(PhotoEmbedding).values(
        shop_id=job.shop_id, photo_id=job.ref_id, model=model.name, vector=numbers
    )
    db.execute(
        row.on_conflict_do_update(
            index_elements=["shop_id", "model", "photo_id"],
            set_={"vector": row.excluded.vector, "created_at": func.now()},
        )
    )


def find_by_photo(db: Session, model: ai.Embedder, job: Job) -> None:
    answer_photo(
        db, model, job,
        lambda numbers: nearest(db, job.shop_id, model.name, numbers),
    )


def answer_photo(
    db: Session,
    model: ai.Embedder,
    job: Job,
    look: Callable[[list[float]], list[dict]],
) -> None:
    """Read a photo someone is waiting for, save the answer, drop the photo."""
    search = find_search(db, job.shop_id, job.ref_id, job.kind)
    if search.status != "waiting" or search.photo is None:
        return
    if now() - search.created_at > TOO_LATE:
        return give_up(db, job)
    photo = search.photo
    db.commit()
    started = time.perf_counter()
    numbers = model.embed(photo)
    search.said = look(numbers)
    search.took_ms = round((time.perf_counter() - started) * 1000)
    search.model = model.name
    search.status = "ready"
    search.photo = None


def give_up(db: Session, job: Job) -> None:
    """Tell the phone, and do not keep the photo."""
    if job.kind != INDEX:
        search = find_search(db, job.shop_id, job.ref_id, job.kind)
        if search.status == "waiting":
            search.status, search.photo = "failed", None
            db.commit()


def nearest(
    db: Session, shop_id: UUID, model: str, numbers: list[float]
) -> list[dict]:
    """The pieces of this shop that look most like these numbers.

    <=> is the cosine distance: 0 when two arrows point the same way. A piece
    with several photos counts with its best one. Looking at every photo is
    exact, and quick enough for thousands, so there is no index yet.
    """
    distance = PhotoEmbedding.vector.op("<=>", return_type=Float)(numbers)
    score = (1 - func.min(distance)).label("score")
    query = (
        select(Photo.product_id, score)
        .join(
            PhotoEmbedding,
            (PhotoEmbedding.shop_id == Photo.shop_id)
            & (PhotoEmbedding.photo_id == Photo.id),
        )
        .join(
            Product,
            (Product.shop_id == Photo.shop_id) & (Product.id == Photo.product_id),
        )
        .where(
            Photo.shop_id == shop_id,
            PhotoEmbedding.shop_id == shop_id,
            PhotoEmbedding.model == model,
            Photo.status == "uploaded",
            Product.status == "active",
        )
        .group_by(Photo.product_id)
        .order_by(text("score DESC"), Photo.product_id)
        .limit(SHOWN)
    )
    return [
        {"product_id": str(product_id), "score": round(alike, 4)}
        for product_id, alike in db.execute(query)
    ]


WORK = {INDEX: index_photo, KIND: find_by_photo}
