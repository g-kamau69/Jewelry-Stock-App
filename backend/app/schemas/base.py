"""What the other shapes are built from: limits for text, numbers and dates."""
from datetime import datetime, timezone
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints


def no_nul(value: str) -> str:
    if "\x00" in value:  # PostgreSQL cannot store this character
        raise ValueError("Text contains a character that cannot be saved")
    return value


def real_time(value: datetime) -> datetime:
    """A phone's clock can be wrong, but not by centuries."""
    if not 1900 <= value.year < 3000:
        raise ValueError("This date is not possible")
    return value


When = Annotated[AwareDatetime, AfterValidator(real_time)]


def words(longest: int):
    return Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=longest),
        AfterValidator(no_nul),
    ]


Name = words(120)
Short = words(40)
Note = words(1000)
Cents = Annotated[int, Field(ge=0, le=100_000_000_000)]
Qty = Annotated[int, Field(ge=1, le=100_000)]
Count = Annotated[int, Field(ge=0, le=100_000)]
Grams = Annotated[Decimal, Field(gt=0, max_digits=10, decimal_places=3)]
Pin = Annotated[str, StringConstraints(pattern=r"^[0-9]{4,8}$")]


def now() -> datetime:
    return datetime.now(timezone.utc)


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Action(BaseModel):
    """Something done on a phone. The id is made there, once per action."""

    id: UUID
    happened_at: When = Field(default_factory=now)
    device_id: Short | None = None
