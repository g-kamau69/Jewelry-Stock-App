"""Who is calling, and which shop they belong to.

The shop always comes from the login, never from the request.
"""
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.database import get_db
from app.errors import Problem
from app.services import accounts
from app.services.ops import Actor

bearer = HTTPBearer(auto_error=False)

Db = Annotated[Session, Depends(get_db)]


def get_token(
    header: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> str:
    if header is None:
        raise Problem(401, "Log in first")
    return header.credentials


Token = Annotated[str, Depends(get_token)]


def anyone(db: Db, token: Token) -> Actor:
    actor = accounts.who_is(db, token)
    if actor is None:
        raise Problem(401, "Log in again")
    return actor


def owner_only(actor: Annotated[Actor, Depends(anyone)]) -> Actor:
    if not actor.is_owner:
        raise Problem(403, "Only the owner can do this")
    return actor


Anyone = Annotated[Actor, Depends(anyone)]
Owner = Annotated[Actor, Depends(owner_only)]
