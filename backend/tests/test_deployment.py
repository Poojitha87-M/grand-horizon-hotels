from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy.pool import NullPool, QueuePool

from app.agent.graph import ReceptionistAgentRunner, create_checkpointer
from app.core.config import DEFAULT_DEMO_ADMIN_PASSWORD, DEFAULT_JWT_SECRET, Settings
from app.db.session import (
    build_engine,
    get_db,
    is_postgres_url,
    normalize_postgres_conninfo,
    normalize_sqlalchemy_database_url,
)
from app.main import create_app


def test_database_url_normalization():
    assert (
        normalize_sqlalchemy_database_url("postgres://user:pass@host:5432/dbname")
        == "postgresql+psycopg://user:pass@host:5432/dbname"
    )
    assert (
        normalize_sqlalchemy_database_url("postgresql://user:pass@host:5432/dbname?sslmode=require")
        == "postgresql+psycopg://user:pass@host:5432/dbname?sslmode=require"
    )
    assert (
        normalize_sqlalchemy_database_url("postgresql+psycopg://user:pass@host:5432/dbname")
        == "postgresql+psycopg://user:pass@host:5432/dbname"
    )
    assert normalize_sqlalchemy_database_url("sqlite:///./data/test.db") == "sqlite:///./data/test.db"

    assert (
        normalize_postgres_conninfo("postgresql+psycopg://user:pass@host:5432/dbname")
        == "postgresql://user:pass@host:5432/dbname"
    )
    assert (
        normalize_postgres_conninfo("postgres://user:pass@host:5432/dbname")
        == "postgresql://user:pass@host:5432/dbname"
    )
    assert is_postgres_url("postgres://user:pass@host/db") is True
    assert is_postgres_url("postgresql+psycopg://user:pass@host/db") is True
    assert is_postgres_url("sqlite:///./data/test.db") is False


def test_production_security_validation():
    strong_secret = "x" * 48
    strong_admin_password = "ProdHotelManager#2026!"
    prod_pg_url = "postgresql://hotel:pass@db.example.com:5432/grand_horizon?sslmode=require"

    # Rejects default JWT secret in production
    with pytest.raises(ValidationError, match="JWT_SECRET_KEY"):
        Settings(
            _env_file=None,
            app_env="production",
            debug=False,
            database_url=prod_pg_url,
            jwt_secret_key=DEFAULT_JWT_SECRET,
            demo_admin_password=strong_admin_password,
            cors_origins="https://grand-horizon.vercel.app",
        )

    # Rejects placeholder secret in production
    with pytest.raises(ValidationError, match="JWT_SECRET_KEY"):
        Settings(
            _env_file=None,
            app_env="production",
            debug=False,
            database_url=prod_pg_url,
            jwt_secret_key="replace-with-a-long-random-secret-string",
            demo_admin_password=strong_admin_password,
            cors_origins="https://grand-horizon.vercel.app",
        )

    # Rejects DEBUG=true in production
    with pytest.raises(ValidationError, match="DEBUG"):
        Settings(
            _env_file=None,
            app_env="production",
            debug=True,
            database_url=prod_pg_url,
            jwt_secret_key=strong_secret,
            demo_admin_password=strong_admin_password,
            cors_origins="https://grand-horizon.vercel.app",
        )

    # Rejects wildcard CORS in production
    with pytest.raises(ValidationError, match="CORS_ORIGINS"):
        Settings(
            _env_file=None,
            app_env="production",
            debug=False,
            database_url=prod_pg_url,
            jwt_secret_key=strong_secret,
            demo_admin_password=strong_admin_password,
            cors_origins="*",
        )

    # Rejects default demo admin password in production
    with pytest.raises(ValidationError, match="DEMO_ADMIN_PASSWORD"):
        Settings(
            _env_file=None,
            app_env="production",
            debug=False,
            database_url=prod_pg_url,
            jwt_secret_key=strong_secret,
            demo_admin_password=DEFAULT_DEMO_ADMIN_PASSWORD,
            cors_origins="https://grand-horizon.vercel.app",
        )

    # Rejects short admin password in production
    with pytest.raises(ValidationError, match="DEMO_ADMIN_PASSWORD"):
        Settings(
            _env_file=None,
            app_env="production",
            debug=False,
            database_url=prod_pg_url,
            jwt_secret_key=strong_secret,
            demo_admin_password="short",
            cors_origins="https://grand-horizon.vercel.app",
        )

    # Rejects SQLite fallback, empty, and non-PostgreSQL DATABASE_URL in production
    for bad_url in ("", "sqlite:///./data/grand_horizon.db", "mysql://user:pass@host/db", "not-a-url"):
        with pytest.raises(ValidationError, match="DATABASE_URL"):
            Settings(
                _env_file=None,
                app_env="production",
                debug=False,
                database_url=bad_url,
                jwt_secret_key=strong_secret,
                demo_admin_password=strong_admin_password,
                cors_origins="https://grand-horizon.vercel.app",
            )

    # Defaults DEBUG=False safely in production and strips trailing slash on CORS origin
    prod = Settings(
        _env_file=None,
        app_env="production",
        database_url=prod_pg_url,
        jwt_secret_key=strong_secret,
        demo_admin_password=strong_admin_password,
        cors_origins="https://grand-horizon.vercel.app/",
    )
    assert prod.debug is False
    assert prod.is_production is True
    assert prod.cors_origin_list == ["https://grand-horizon.vercel.app"]

    # Local dev continues to work with DEBUG=True, SQLite default, and demo credentials
    dev = Settings(_env_file=None, app_env="development")
    assert dev.debug is True
    assert dev.is_production is False
    assert dev.demo_admin_password == DEFAULT_DEMO_ADMIN_PASSWORD


async def test_health_check_returns_503_on_db_failure_and_no_sqlite_wording(session_factory):
    app = create_app()

    # Healthy check
    def _ok_db():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _ok_db
    app.state.agent_runner = ReceptionistAgentRunner(session_factory=session_factory)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as ac:
        ok_resp = await ac.get("/api/v1/health")
        assert ok_resp.status_code == 200
        assert ok_resp.json()["status"] == "ok"
        assert ok_resp.json()["database"] == "connected"
        assert "sqlite" not in ok_resp.text.lower()

        profile_resp = await ac.get("/api/v1/hotel/profile")
        assert profile_resp.status_code == 200
        assert "sqlite" not in profile_resp.text.lower()

    # Failing DB check returns 503
    class BrokenSession:
        def execute(self, _stmt):
            raise RuntimeError("database connection lost")

    def _broken_db():
        yield BrokenSession()

    app.dependency_overrides[get_db] = _broken_db
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as ac:
        fail_resp = await ac.get("/api/v1/health")
        assert fail_resp.status_code == 503
        assert fail_resp.json()["status"] == "degraded"
        assert fail_resp.json()["database"] == "error"


def test_sqlite_checkpointer_lifecycle(tmp_path: Path):
    ckpt_path = tmp_path / "checkpoints.db"
    cfg = Settings(
        _env_file=None,
        app_env="development",
        database_url=f"sqlite:///{(tmp_path / 'hotel.db').as_posix()}",
        langgraph_checkpoint_db=str(ckpt_path),
    )
    saver, close_fn = create_checkpointer(cfg)
    assert type(saver).__name__ == "SqliteSaver"
    assert ckpt_path.exists()
    close_fn()


def test_postgres_checkpointer_configuration_without_live_db(monkeypatch):
    cfg = Settings(
        _env_file=None,
        app_env="production",
        jwt_secret_key="z" * 48,
        demo_admin_password="ProdHotelManager#2026!",
        database_url="postgres://hotel:pass@db.example.com:5432/grand_horizon?sslmode=require",
        cors_origins="https://grand-horizon.vercel.app",
    )
    mock_pool = MagicMock()
    mock_saver = MagicMock()

    # Persistent server mode (non-Vercel)
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("VERCEL_ENV", raising=False)
    with (
        patch("psycopg_pool.ConnectionPool", return_value=mock_pool) as pool_cls,
        patch("langgraph.checkpoint.postgres.PostgresSaver", return_value=mock_saver) as saver_cls,
    ):
        saver, close_fn = create_checkpointer(cfg)

    assert saver is mock_saver
    pool_cls.assert_called_once()
    call_kwargs = pool_cls.call_args.kwargs
    assert call_kwargs["conninfo"] == "postgresql://hotel:pass@db.example.com:5432/grand_horizon?sslmode=require"
    assert call_kwargs["min_size"] == 1
    assert call_kwargs["max_size"] == 5
    assert call_kwargs["kwargs"]["autocommit"] is True
    assert call_kwargs["kwargs"]["prepare_threshold"] == 0
    assert call_kwargs["open"] is True
    saver_cls.assert_called_once_with(mock_pool)
    mock_saver.setup.assert_called_once()
    close_fn()
    mock_pool.close.assert_called_once()

    # Serverless mode (Vercel)
    monkeypatch.setenv("VERCEL", "1")
    mock_pool.reset_mock()
    mock_saver.reset_mock()
    with (
        patch("psycopg_pool.ConnectionPool", return_value=mock_pool) as pool_cls,
        patch("langgraph.checkpoint.postgres.PostgresSaver", return_value=mock_saver),
    ):
        create_checkpointer(cfg)
    assert pool_cls.call_args.kwargs["min_size"] == 0
    assert pool_cls.call_args.kwargs["max_size"] == 2
    assert pool_cls.call_args.kwargs["kwargs"]["prepare_threshold"] == 0


def test_sqlalchemy_engine_pooling_modes():
    pg_url = "postgres://hotel:pass@db.example.com:5432/grand_horizon?sslmode=require"

    serverless_eng = build_engine(pg_url, serverless=True)
    try:
        assert isinstance(serverless_eng.pool, NullPool)
        assert serverless_eng.url.drivername == "postgresql+psycopg"
    finally:
        serverless_eng.dispose()

    persistent_eng = build_engine(pg_url, serverless=False)
    try:
        assert isinstance(persistent_eng.pool, QueuePool)
        assert persistent_eng.pool.size() == 5
        assert persistent_eng.url.drivername == "postgresql+psycopg"
    finally:
        persistent_eng.dispose()
