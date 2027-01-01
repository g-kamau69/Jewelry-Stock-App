"""Login, and the people in the shop."""
from uuid import UUID

from pydantic import BaseModel

from app.schemas.base import Name, Out, Pin, Short


class LoginIn(BaseModel):
    phone: Short
    pin: Pin


class UserOut(Out):
    id: UUID
    name: str
    phone: str
    role: str
    active: bool


class ShopOut(Out):
    id: UUID
    name: str


class MeOut(BaseModel):
    user: UserOut
    shop: ShopOut


class LoginOut(MeOut):
    token: str


class StaffIn(BaseModel):
    id: UUID
    name: Name
    phone: Short
    pin: Pin


# In the Edit classes, a field that is not sent stays as it was. "= None" only
# marks it as optional: sending null is refused unless the type allows it.


class StaffEdit(BaseModel):
    name: Name = None
    pin: Pin = None
    active: bool = None
