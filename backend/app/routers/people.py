"""Login, and the people in the shop."""
from uuid import UUID

from fastapi import APIRouter, Request

from app.auth import Anyone, Db, Owner, Token
from app.limits import PinTurn, address
from app.schemas import LoginIn, LoginOut, MeOut, StaffEdit, StaffIn, UserOut
from app.services import accounts
from app.services.ops import run_op

router = APIRouter(tags=["people"])


@router.post("/auth/login", dependencies=[PinTurn])
def log_in(data: LoginIn, db: Db, request: Request) -> LoginOut:
    return accounts.log_in(db, data, address(request))


@router.post("/auth/logout", status_code=204)
def log_out(token: Token, db: Db) -> None:
    accounts.log_out(db, token)


@router.get("/me")
def me(actor: Anyone, db: Db) -> MeOut:
    return accounts.me(db, actor.shop_id, actor.user_id)


@router.get("/staff", response_model=list[UserOut])
def staff(actor: Owner, db: Db):
    return accounts.list_staff(db, actor.shop_id)


@router.post("/staff", response_model=UserOut, dependencies=[PinTurn])
def add_staff(data: StaffIn, actor: Owner, db: Db):
    work = lambda: accounts.add_staff(db, actor, data)
    return run_op(db, actor, data.id, "add_staff", work).result


@router.patch("/staff/{user_id}", response_model=UserOut, dependencies=[PinTurn])
def edit_staff(user_id: UUID, data: StaffEdit, actor: Owner, db: Db):
    work = lambda: accounts.edit_staff(db, actor, user_id, data)
    return run_op(db, actor, None, "edit_staff", work).result
