"""A shop and its look."""
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, StringConstraints

from app.schemas.base import Name, Out

Colour = Annotated[str, StringConstraints(to_lower=True, pattern=r"^#[0-9a-fA-F]{6}$")]


class ShopOut(Out):
    id: UUID
    name: str
    colour: str | None = None  # None is the plain look
    # A new picture gets a new id, so a phone downloads each one only once.
    logo_id: UUID | None = None
    welcome_id: UUID | None = None


class ShopEdit(BaseModel):
    name: Name = None
    colour: Colour | None = None
