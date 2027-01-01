"""Connects the app to the database. This file is complete."""
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from settings import database_url

engine = create_engine(
    database_url(),
    # An online database may close a quiet connection. Check it before each use.
    pool_pre_ping=True,
)


def get_db():
    """Give one request its own session, and close it when the request ends."""
    with Session(engine) as session:
        yield session
