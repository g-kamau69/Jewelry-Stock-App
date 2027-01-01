"""Opens a new shop. Run it from the backend folder and answer the questions:

    .\\.venv\\Scripts\\python -m app.create_shop
"""
import re
from getpass import getpass

from sqlalchemy.orm import Session

from app.database import engine
from app.errors import Problem
from app.services.shops import open_shop


def main():
    shop = input("Shop name: ").strip()
    owner = input("Owner's name: ").strip()
    phone = input("Owner's phone number: ").strip()
    pin = getpass("Owner's PIN, 4 to 8 digits (it stays hidden): ")
    if not shop or not owner:
        raise SystemExit("The shop and the owner need a name.")
    if not re.fullmatch(r"[0-9]{4,8}", pin):
        raise SystemExit("The PIN must be 4 to 8 digits.")
    if getpass("The same PIN again: ") != pin:
        raise SystemExit("The two PINs are different.")
    try:
        with Session(engine) as db:
            user = open_shop(db, shop, owner, phone, pin)
            print(f"Done. {owner} can now log in with {user.phone}.")
    except Problem as problem:
        raise SystemExit(problem.detail) from None


if __name__ == "__main__":
    main()
