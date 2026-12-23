from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import get_settings


def normalize_sqlalchemy_database_url(database_url: str) -> str:
    """Normalize hosted PostgreSQL URLs for SQLAlchemy 2.0 + psycopg3."""
    url = database_url.strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


def normalize_postgres_conninfo(database_url: str) -> str:
    """Return a standard libpq PostgreSQL URI compatible with psycopg/PostgresSaver."""
    url = database_url.strip()
    for prefix in ("postgresql+psycopg://", "postgresql+psycopg2://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql://" + url[len(prefix) :]
    return url


def is_postgres_url(database_url: str) -> bool:
    url = database_url.strip().lower()
    return url.startswith(("postgres://", "postgresql://", "postgresql+"))


def _ensure_sqlite_dir(database_url: str) -> None:
    if database_url.startswith("sqlite:///") and ":memory:" not in database_url:
        raw_path = database_url.replace("sqlite:///", "", 1)
        path = Path(raw_path)
        if not path.is_absolute():
            backend_dir = Path(__file__).resolve().parents[2]
            path = backend_dir / path
        path.parent.mkdir(parents=True, exist_ok=True)


def build_engine(database_url: str | None = None, *, serverless: bool | None = None) -> Engine:
    settings = get_settings()
    raw_url = database_url or settings.database_url
    url = normalize_sqlalchemy_database_url(raw_url)
    _ensure_sqlite_dir(url)

    use_serverless = settings.is_serverless if serverless is None else serverless

    if url.startswith("sqlite"):
        eng = create_engine(
            url,
            connect_args={"check_same_thread": False},
            pool_pre_ping=True,
            future=True,
        )

        @event.listens_for(eng, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

        return eng

    if use_serverless:
        return create_engine(
            url,
            poolclass=NullPool,
            future=True,
        )

    return create_engine(
        url,
        pool_size=5,
        max_overflow=5,
        pool_recycle=300,
        pool_pre_ping=True,
        future=True,
    )


engine = build_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
