"""Shared setup for the tests.

The tests use their own database, jewelry_test. It is deleted and built again
from the migrations on every run, so your real data is never touched and you
can edit an unused migration as often as you like.
"""
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from argon2 import PasswordHasher
from fastapi.testclient import TestClient
from psycopg import sql
from sqlalchemy import create_engine, pool, select
from sqlalchemy.orm import Session

from app import limits
from app.database import get_db
from app.main import app
from app.models import Category, User, Variant
from app.services import accounts, stock
from app.services.shops import open_shop
from settings import database_url

# Hashing a PIN is slow on purpose. The tests do it often, so theirs is quick.
accounts.hasher = PasswordHasher(time_cost=1, memory_cost=8, parallelism=1)

BACKEND = Path(__file__).resolve().parent.parent


def connect(name=None, **options):
    url = database_url(name)
    return psycopg.connect(
        host=url.host,
        port=url.port,
        user=url.username,
        password=url.password,
        dbname=url.database,
        connect_timeout=5,
        **options,
    )


def alembic_config(name):
    config = Config(str(BACKEND / "alembic.ini"))
    config.attributes["url"] = database_url(name)
    return config


def new_database(name):
    assert name.startswith("jewelry_test")  # never the real database
    try:
        server = connect(autocommit=True)
    except psycopg.OperationalError as error:
        pytest.exit(
            "Cannot reach the database. Open Docker Desktop, then run "
            f"`docker compose up -d --wait` in the project folder.\n{error}",
            returncode=1,
        )
    with server:
        server.execute(
            sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(
                sql.Identifier(name)
            )
        )
        server.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))


@pytest.fixture(scope="session")
def test_database():
    new_database("jewelry_test")
    command.upgrade(alembic_config("jewelry_test"), "head")
    return "jewelry_test"


@pytest.fixture
def db(test_database):
    """A connection whose changes are thrown away after each test."""
    connection = connect(test_database)
    yield connection
    connection.rollback()
    connection.close()


# ---- Testing the API --------------------------------------------------------

NOON = datetime(2027, 1, 9, 12, 0, tzinfo=timezone.utc)


def at(hours):
    """A time some hours after noon, the way a phone sends it."""
    return (NOON + timedelta(hours=hours)).isoformat()


@pytest.fixture
def session(test_database):
    """A session on the test database. The code can commit as usual, but
    everything is thrown away after the test."""
    engine = create_engine(database_url(test_database), poolclass=pool.NullPool)
    with engine.connect() as connection:
        outer = connection.begin()
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            yield session
        outer.rollback()


@pytest.fixture
def api(session, monkeypatch):
    app.dependency_overrides[get_db] = lambda: session
    monkeypatch.setattr(limits, "open_db", lambda: nullcontext(session))
    accounts.places.seen.clear()
    accounts.strangers.seen.clear()
    yield TestClient(app)
    app.dependency_overrides.clear()


class Person:
    """Someone logged in on a phone. Calls the API and checks the answer."""

    def __init__(self, api, session, user):
        self.api, self.session = api, session
        self.id, self.shop_id = user.id, user.shop_id
        token = accounts.make_token(session, user)
        session.commit()
        self.headers = {"Authorization": f"Bearer {token}"}

    def call(self, method, path, body=None, expect=200):
        answer = self.api.request(
            method, f"/api/v1{path}", json=body, headers=self.headers
        )
        assert answer.status_code == expect, answer.text
        kind = answer.headers.get("content-type", "")
        return answer.json() if "json" in kind else answer.content

    def get(self, path, expect=200):
        return self.call("GET", path, expect=expect)

    def post(self, path, body=None, expect=200):
        body = {"id": str(uuid4())} | (body or {})
        return self.call("POST", path, body, expect)

    def patch(self, path, body, expect=200):
        return self.call("PATCH", path, body, expect)

    # ---- Shortcuts ----

    def category(self, prefix="NK"):
        query = select(Category.id).where(
            Category.shop_id == self.shop_id, Category.code_prefix == prefix
        )
        return str(self.session.scalar(query))

    def product(self, *variants, expect=200, **fields):
        """Add a necklace. Each variant is a dict, like {"size": "S"}."""
        body = {"category_id": self.category(), "name": "Chain", "happened_at": at(0)}
        body["variants"] = [{"id": str(uuid4())} | variant for variant in variants]
        return self.post("/products", body | fields, expect)

    def variant(self, count=0, **fields):
        """Add a necklace with one size, and return that size's id."""
        fields = {"price_cents": 100000, "opening_count": count} | fields
        return self.product(fields)["variants"][0]["id"]

    def sell(self, variant, qty=1, expect=200, **fields):
        item = {"variant_id": variant, "qty": qty, "unit_price_cents": 100000}
        body = {"items": [item], "happened_at": at(1)} | fields
        return self.post("/sales", body, expect)

    def look(self, variant):
        """(count, status) now, after checking that it is the sum of the moves."""
        moves = self.get(f"/variants/{variant}/moves")
        row = self.session.get(Variant, variant)
        [count] = stock.counts(self.session, row.shop_id, [row.id])
        assert count.on_hand == sum(move["change"] for move in moves)
        return count.on_hand, count.status


def new_shop(api, session, phone):
    owner = open_shop(session, f"Shop {phone[-1]}", "Owner", phone, "1234")
    return Person(api, session, owner)


@pytest.fixture
def owner(api, session):
    return new_shop(api, session, "0712000001")


@pytest.fixture
def other_owner(api, session):
    """The owner of a different shop."""
    return new_shop(api, session, "0712000002")


@pytest.fixture
def staff(api, session, owner):
    user = User(
        shop_id=owner.shop_id, name="Staff", phone="+254712000003",
        pin_hash="x", role="staff",
    )
    session.add(user)
    session.commit()
    return Person(api, session, user)
