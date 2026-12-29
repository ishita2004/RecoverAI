"""Alembic reads this. The address of the database comes from apps/web/local-api/database.py, never from a file in Git."""

import os

from alembic import context
from sqlalchemy import create_engine, pool, text

url = context.config.attributes.get("url") or os.environ["CASES_DATABASE_URL"]
engine = create_engine(url.replace("postgresql://", "postgresql+psycopg://", 1), poolclass=pool.NullPool, connect_args={"connect_timeout": 5})
with engine.connect() as connection:
    connection.execute(text("CREATE SCHEMA IF NOT EXISTS recoverai"))
    connection.execute(text("SET search_path TO recoverai"))
    connection.commit()
    context.configure(connection=connection, version_table_schema="recoverai")
    with context.begin_transaction():  # PostgreSQL undoes a migration that fails half way
        context.run_migrations()
