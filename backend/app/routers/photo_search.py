"""Find a piece by its photo. The phone sends one, then asks for the answer."""
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Body

from app.auth import Anyone, Db
from app.schemas import SearchAnswer, SearchOut
from app.services import photo_search
from app.services.ops import run_op

router = APIRouter(prefix="/photo-searches", tags=["photo search"])

JpegBody = Annotated[bytes, Body(media_type="application/octet-stream")]


@router.put("/{search_id}", response_model=SearchOut)
def start(search_id: UUID, actor: Anyone, db: Db, photo: JpegBody):
    work = lambda: photo_search.start(db, actor, search_id, photo)
    return run_op(db, actor, None, "find_by_photo", work).result


@router.get("/{search_id}", response_model=SearchOut)
def result(search_id: UUID, actor: Anyone, db: Db):
    return photo_search.result(db, actor.shop_id, search_id)


@router.post("/{search_id}/answer", response_model=SearchOut)
def answer(search_id: UUID, data: SearchAnswer, actor: Anyone, db: Db):
    work = lambda: photo_search.answer(db, actor, search_id, data)
    return run_op(db, actor, None, "answer_search", work).result
