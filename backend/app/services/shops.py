"""Opens a new shop, with its owner and a starting set of lists."""
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.errors import Problem
from app.models import Category, Channel, Place, Shop, User
from app.services import accounts

CATEGORIES = {
    "NK": "Necklaces", "ER": "Earrings", "BR": "Bracelets", "RG": "Rings",
    "AN": "Anklets", "WT": "Watches", "ST": "Sets", "OT": "Other",
}
CHANNELS = {
    "In person": ["Shop (walk-in)", "Market or event", "Phone call or SMS"],
    "Social": [
        "WhatsApp", "WhatsApp Status", "Instagram", "TikTok", "Facebook", "X",
        "Snapchat", "Telegram", "Pinterest", "YouTube", "Threads",
    ],
    "Marketplaces": ["Jiji", "Facebook Marketplace", "Jumia", "Kilimall"],
    "Other": ["Own website", "Referral (word of mouth)", "Other"],
}


def open_shop(db: Session, shop_name: str, owner: str, phone: str, pin: str) -> User:
    phone = accounts.clean_phone(phone)
    if db.scalar(select(User.id).where(User.phone == phone)):
        raise Problem(409, "This phone number is already used")
    shop = Shop(id=uuid4(), name=shop_name)
    db.add(shop)
    db.flush()
    user = User(
        shop_id=shop.id,
        name=owner,
        phone=phone,
        pin_hash=accounts.hasher.hash(pin),
        role="owner",
    )
    db.add(user)
    db.add(Place(shop_id=shop.id, name="Main shop", kind="shop", is_main=True))
    for prefix, name in CATEGORIES.items():
        db.add(Category(shop_id=shop.id, name=name, code_prefix=prefix))
    names = [(group, name) for group, names in CHANNELS.items() for name in names]
    for order, (group, name) in enumerate(names):
        db.add(Channel(shop_id=shop.id, name=name, group=group, sort_order=order))
    db.commit()
    return user
