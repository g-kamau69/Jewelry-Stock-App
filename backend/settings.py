"""Works out how to reach the database, using the .env file in the project folder."""
import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import URL, make_url

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def database_url(name=None):
    """The address of a database. With no name, the one in .env (jewelry).

    An online host gives one long address, DATABASE_URL. On this computer the
    address is put together from the POSTGRES_ values.
    """
    if os.environ.get("DATABASE_URL"):
        url = make_url(os.environ["DATABASE_URL"]).set(drivername="postgresql+psycopg")
        return url.set(database=name) if name else url
    return URL.create(
        "postgresql+psycopg",
        username=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"],
        host=os.environ.get("POSTGRES_HOST", "127.0.0.1"),
        port=int(os.environ.get("POSTGRES_PORT", "5434")),
        database=name or os.environ["POSTGRES_DB"],
    )
