"""Phone number and PIN login, and the people in a shop."""
import hashlib
import logging
import re
import secrets
from datetime import timedelta
from math import ceil
from uuid import UUID

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.errors import Problem, not_found
from app.models import Login, Shop, User
from app.schemas import LoginIn, LoginOut, MeOut, ShopOut, StaffEdit, StaffIn, UserOut, now
from app.services.ops import Actor
from app.services.tries import Tries

log = logging.getLogger("security")

TOKEN_LIFE = timedelta(days=180)
MAX_TRIES = 5
LOCK_TIME = timedelta(minutes=15)
LONGEST_LOCK = timedelta(hours=4)
# Wrong tries from one place, for all phone numbers together. A whole shop can
# share one address, so it is far above what honest people need.
places = Tries(30, seconds=15 * 60)
# An unknown number locks like a real one, so trying does not show who uses the app.
strangers = Tries(MAX_TRIES, seconds=15 * 60)

hasher = PasswordHasher()
# Checked when the phone number is unknown, so both cases take as long.
NOBODY = hasher.hash(secrets.token_hex(8))


def clean_phone(phone: str) -> str:
    """0712 345 678, 254712345678 and +254712345678 are the same number."""
    digits = re.sub(r"[\s().-]", "", phone)
    if re.fullmatch(r"0[17]\d{8}", digits):
        digits = "+254" + digits[1:]
    elif re.fullmatch(r"254[17]\d{8}", digits):
        digits = "+" + digits
    if not re.fullmatch(r"\+[1-9]\d{7,14}", digits, re.ASCII):
        raise Problem(422, "This is not a phone number")
    return digits


def fingerprint(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def pin_matches(pin_hash: str, pin: str) -> bool:
    try:
        return hasher.verify(pin_hash, pin)
    except VerifyMismatchError:
        return False


def lock_time(failed: int) -> timedelta:
    """15 minutes after 5 wrong PINs, and twice as long after each 5 more.

    A short PIN has few possible values, so guessing has to stay slow.
    """
    return min(LOCK_TIME * 2 ** min(failed // MAX_TRIES - 1, 10), LONGEST_LOCK)


def locked(left: timedelta) -> Problem:
    minutes = max(1, ceil(left / timedelta(minutes=1)))
    wait = f"{minutes} minutes" if minutes > 1 else "1 minute"
    return Problem(429, f"Too many wrong PINs. Try again in {wait}")


def log_in(db: Session, data: LoginIn, place: str) -> LoginOut:
    """Place is the address the request comes from."""
    # Counted before the PIN is checked, so many at once cannot slip through.
    if places.used_up(place):
        raise locked(LOCK_TIME)
    places.add(place)
    if places.used_up(place):
        log.warning("Too many wrong logins from one address")
    answer = check_login(db, data)
    places.take_back(place)
    return answer


def check_login(db: Session, data: LoginIn) -> LoginOut:
    wrong = Problem(401, "Wrong phone number or PIN")
    try:
        phone = clean_phone(data.phone)
    except Problem:
        raise wrong from None
    # Locked, so many guesses sent at once are still counted one by one.
    user = db.scalars(select(User).where(User.phone == phone).with_for_update()).first()
    if user is None or not user.active:
        if strangers.used_up(phone):
            raise locked(LOCK_TIME)
        strangers.add(phone)
        pin_matches(NOBODY, data.pin)
        raise wrong
    if user.locked_until and user.locked_until > now():
        raise locked(user.locked_until - now())
    if not pin_matches(user.pin_hash, data.pin):
        user.failed_logins += 1
        if user.failed_logins % MAX_TRIES == 0:
            user.locked_until = now() + lock_time(user.failed_logins)
            log.warning("Login of %s is locked after wrong PINs", user.id)
        db.commit()
        raise wrong
    user.failed_logins = 0
    user.locked_until = None
    db.execute(
        delete(Login).where(
            Login.shop_id == user.shop_id,
            Login.user_id == user.id,
            Login.expires_at <= now(),
        )
    )
    token = make_token(db, user)
    db.commit()
    return LoginOut(token=token, **dict(me(db, user.shop_id, user.id)))


def make_token(db: Session, user: User) -> str:
    token = secrets.token_urlsafe(32)
    db.add(
        Login(
            token_hash=fingerprint(token),
            shop_id=user.shop_id,
            user_id=user.id,
            expires_at=now() + TOKEN_LIFE,
        )
    )
    return token


def who_is(db: Session, token: str) -> Actor | None:
    user = db.scalars(
        select(User)
        .join(Login, (Login.user_id == User.id) & (Login.shop_id == User.shop_id))
        .where(
            Login.token_hash == fingerprint(token),
            Login.expires_at > now(),
            User.active,
        )
    ).first()
    return Actor(user.id, user.shop_id, user.role) if user else None


def log_out(db: Session, token: str) -> None:
    db.execute(delete(Login).where(Login.token_hash == fingerprint(token)))
    db.commit()


def me(db: Session, shop_id: UUID, user_id: UUID) -> MeOut:
    return MeOut(
        user=UserOut.model_validate(get_user(db, shop_id, user_id)),
        shop=ShopOut.model_validate(db.get(Shop, shop_id)),
    )


def get_user(db: Session, shop_id: UUID, user_id: UUID) -> User:
    user = db.scalars(
        select(User).where(User.shop_id == shop_id, User.id == user_id)
    ).first()
    if user is None:
        raise not_found("Person")
    return user


def list_staff(db: Session, shop_id: UUID) -> list[User]:
    query = select(User).where(User.shop_id == shop_id).order_by(User.created_at)
    return list(db.scalars(query))


def add_staff(db: Session, actor: Actor, data: StaffIn) -> UserOut:
    phone = clean_phone(data.phone)
    if db.scalar(select(User.id).where(User.phone == phone)):
        raise Problem(409, "This phone number is already used")
    user = User(
        id=data.id,
        shop_id=actor.shop_id,
        name=data.name,
        phone=phone,
        pin_hash=hasher.hash(data.pin),
        role="staff",
    )
    db.add(user)
    db.flush()
    return UserOut.model_validate(user)


def edit_staff(db: Session, actor: Actor, user_id: UUID, data: StaffEdit) -> UserOut:
    user = get_user(db, actor.shop_id, user_id)
    changes = data.model_dump(exclude_unset=True)
    if user.role == "owner" and changes.get("active") is False:
        raise Problem(422, "The owner cannot be removed")
    pin = changes.pop("pin", None)
    for field, value in changes.items():
        setattr(user, field, value)
    if pin is not None:
        user.pin_hash = hasher.hash(pin)
        user.failed_logins = 0
        user.locked_until = None
    if pin is not None or not user.active:
        # A new PIN or a removed person logs out all of that person's phones.
        db.execute(
            delete(Login).where(
                Login.shop_id == actor.shop_id, Login.user_id == user.id
            )
        )
    db.flush()
    return UserOut.model_validate(user)
