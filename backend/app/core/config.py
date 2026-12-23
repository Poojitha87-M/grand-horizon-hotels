from functools import lru_cache
import os
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
DEFAULT_JWT_SECRET = "dev-only-insecure-secret-change-in-env"
PLACEHOLDER_JWT_SECRETS = {
    "",
    DEFAULT_JWT_SECRET,
    "replace-with-a-long-random-secret-string",
    "change-me",
    "secret",
}
DEFAULT_DEMO_ADMIN_EMAIL = "admin@grandhorizon-demo.com"
DEFAULT_DEMO_ADMIN_PASSWORD = "HorizonDesk2026!"
PLACEHOLDER_ADMIN_PASSWORDS = {
    "",
    DEFAULT_DEMO_ADMIN_PASSWORD,
    "change-me",
    "password",
    "admin",
    "admin123",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Grand Horizon Hotels & Resorts API"
    app_env: str = "development"
    debug: bool | None = None
    log_level: str = "INFO"
    api_v1_prefix: str = "/api/v1"

    # Database
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'data' / 'grand_horizon.db').as_posix()}"
    langgraph_checkpoint_db: str = str(BACKEND_DIR / "data" / "langgraph_checkpoints.db")

    # CORS
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Auth / Security
    jwt_secret_key: str = DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480

    demo_admin_email: str = DEFAULT_DEMO_ADMIN_EMAIL
    demo_admin_password: str = DEFAULT_DEMO_ADMIN_PASSWORD
    demo_admin_name: str = "Claire Bennett"
    sync_demo_admin_on_startup: bool = False

    # LLM Provider Configuration
    llm_provider: Literal["groq", "openai", "google", "anthropic", "ollama"] = "groq"
    llm_temperature: float = Field(default=0.2, ge=0.0, le=1.0)
    llm_timeout_seconds: int = Field(default=25, ge=5, le=120)
    llm_max_retries: int = Field(default=2, ge=0, le=5)

    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"

    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"

    google_api_key: str = ""
    google_model: str = "gemini-2.0-flash"

    anthropic_api_key: str = ""
    anthropic_model: str = "claude-3-5-sonnet-latest"

    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.2"

    # Hotel business config
    hotel_name: str = "Grand Horizon Hotels & Resorts"
    hotel_location: str = "180 Ocean View Boulevard, Monterey Bay, CA 93940"
    hotel_phone: str = "+1 (831) 555-0194"
    hotel_email: str = "concierge@grandhorizon-demo.com"
    receptionist_name: str = "Alex"
    hotel_tax_rate: float = Field(default=0.14, ge=0.0, le=0.5)
    currency: str = "INR"
    is_demo_data: bool = True

    @model_validator(mode="after")
    def _validate_production_security(self) -> "Settings":
        is_prod = self.app_env.strip().lower() == "production"

        if self.debug is None:
            self.debug = not is_prod

        if is_prod:
            if self.debug:
                raise ValueError("DEBUG must be false when APP_ENV=production.")
            candidate = self.jwt_secret_key.strip()
            if candidate in PLACEHOLDER_JWT_SECRETS or len(candidate) < 32:
                raise ValueError(
                    "JWT_SECRET_KEY must be replaced with a strong random secret "
                    "(at least 32 characters) when APP_ENV=production."
                )
            if "*" in self.cors_origin_list:
                raise ValueError(
                    "CORS_ORIGINS must not contain '*' when credentials are enabled in production."
                )
            admin_password = self.demo_admin_password.strip()
            if admin_password in PLACEHOLDER_ADMIN_PASSWORDS or len(admin_password) < 12:
                raise ValueError(
                    "DEMO_ADMIN_PASSWORD must be changed from the default demo password "
                    "and be at least 12 characters long when APP_ENV=production."
                )
            db_url = self.database_url.strip()
            if not db_url or db_url.lower().startswith("sqlite"):
                raise ValueError(
                    "DATABASE_URL must be set to a PostgreSQL connection string "
                    "when APP_ENV=production (SQLite fallback is disabled in production)."
                )
            if not db_url.lower().startswith(("postgres://", "postgresql://", "postgresql+")):
                raise ValueError(
                    "DATABASE_URL must be a valid PostgreSQL connection string "
                    "(postgres:// or postgresql://) when APP_ENV=production."
                )

        return self

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() == "production"

    @property
    def is_serverless(self) -> bool:
        return bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def active_model_name(self) -> str:
        mapping = {
            "groq": self.groq_model,
            "openai": self.openai_model,
            "google": self.google_model,
            "anthropic": self.anthropic_model,
            "ollama": self.ollama_model,
        }
        return mapping[self.llm_provider]

    @property
    def provider_configured(self) -> bool:
        if self.llm_provider == "groq":
            return bool(self.groq_api_key.strip())
        if self.llm_provider == "openai":
            return bool(self.openai_api_key.strip())
        if self.llm_provider == "google":
            return bool(self.google_api_key.strip())
        if self.llm_provider == "anthropic":
            return bool(self.anthropic_api_key.strip())
        if self.llm_provider == "ollama":
            return bool(self.ollama_base_url.strip())
        return False


@lru_cache
def get_settings() -> Settings:
    return Settings()
