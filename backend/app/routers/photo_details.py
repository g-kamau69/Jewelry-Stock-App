"""Suggest what a new piece is from its photo. Nothing is saved as stock here."""
from uuid import UUID

from fastapi import APIRouter

from app.auth import Anyone, Db
from app.routers.photo_search import JpegBody
from app.schemas import PhotoDetailsOut
from app.services import photo_details
from app.services.ops import run_op

router = APIRouter(prefix="/photo-details", tags=["photo details"])


@router.put("/{details_id}", response_model=PhotoDetailsOut)
def start(details_id: UUID, actor: Anyone, db: Db, photo: JpegBody):
    work = lambda: photo_details.start(db, actor, details_id, photo)
    return run_op(db, actor, None, "describe_photo", work).result


@router.get("/{details_id}", response_model=PhotoDetailsOut)
def result(details_id: UUID, actor: Anyone, db: Db):
    return photo_details.result(db, actor.shop_id, details_id)
