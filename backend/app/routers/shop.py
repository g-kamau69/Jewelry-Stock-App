"""The look of the shop: its name, colour, logo and welcome photo."""
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Response

from app.auth import Anyone, Db, Owner
from app.schemas import ShopEdit, ShopOut
from app.services import look
from app.services.ops import run_op

router = APIRouter(prefix="/shop", tags=["shop"])

Kind = Literal["logo", "welcome"]
PictureBody = Annotated[bytes, Body(media_type="application/octet-stream")]


@router.patch("", response_model=ShopOut)
def edit_shop(data: ShopEdit, actor: Owner, db: Db):
    work = lambda: look.edit(db, actor, data)
    return run_op(db, actor, None, "edit_shop", work).result


@router.put("/pictures/{kind}", response_model=ShopOut)
def set_picture(kind: Kind, actor: Owner, db: Db, picture: PictureBody):
    work = lambda: look.set_picture(db, actor, kind, picture)
    return run_op(db, actor, None, "set_shop_picture", work).result


@router.delete("/pictures/{kind}", response_model=ShopOut)
def remove_picture(kind: Kind, actor: Owner, db: Db):
    work = lambda: look.remove_picture(db, actor, kind)
    return run_op(db, actor, None, "remove_shop_picture", work).result


@router.get("/pictures/{picture_id}", response_class=Response)
def picture(picture_id: UUID, actor: Anyone, db: Db) -> Response:
    found = look.read_picture(db, actor.shop_id, picture_id)
    return Response(found.data, media_type=found.content_type)
