"""Connects the app to the database."""
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

from settings import database_url

engine = create_engine(
    database_url(),
    # An online database may close a quiet connection. Check it before each use.
    pool_pre_ping=True,
    pool_timeout=10,
    connect_args={"connect_timeout": 10},
    hide_parameters=True,  # names, phone numbers and PIN hashes stay out of the logs
)

# The database gives up after this long, so one stuck request cannot hold up
# the other shops. The phone sends its change again later.
TIME_LIMITS = """
    SET lock_timeout = '5s';
    SET statement_timeout = '30s';
    SET idle_in_transaction_session_timeout = '60s'
"""


@event.listens_for(engine, "connect")
def set_time_limits(connection, _):
    connection.execute(TIME_LIMITS)
    connection.commit()


def get_db():
    """Give one request its own session, and close it when the request ends."""
    with Session(engine) as session:
        yield session
