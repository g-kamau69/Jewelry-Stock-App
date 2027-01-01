"""Alembic runs this file every time. It connects and runs the migrations."""
from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from settings import database_url

config = context.config
fileConfig(config.config_file_name, disable_existing_loggers=False)

# The tests pass in the address of a test database. Otherwise use the real one.
url = config.attributes.get("url") or database_url()

engine = create_engine(url, poolclass=pool.NullPool)
with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=None)
    with context.begin_transaction():
        context.run_migrations()
