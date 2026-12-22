from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Tuple
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"
BACKEND_ENV = Path(__file__).resolve().parents[2] / ".env"


def normalize_asyncpg_url(raw_url: str) -> Tuple[str, Dict[str, Any]]:
    """Normalize postgres:// or postgresql:// URLs to postgresql+asyncpg:// and translate sslmode cleanly."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    connect_args: Dict[str, Any] = {}
    parsed = urlparse(url)
    if parsed.query:
        kept_params: List[Tuple[str, str]] = []
        for k, v in parse_qsl(parsed.query, keep_blank_values=True):
            lower_k = k.lower()
            if lower_k == "sslmode":
                if v.lower() in ("require", "verify-ca", "verify-full", "prefer"):
                    connect_args["ssl"] = "require"
                continue
            if lower_k == "channel_binding":
                continue
            kept_params.append((k, v))
        url = urlunparse(parsed._replace(query=urlencode(kept_params)))
    return url, connect_args


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=[p for p in (str(ROOT_ENV), str(BACKEND_ENV)) if Path(p).exists()] or ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Rasadhara API"
    ENVIRONMENT: str = "development"
    ADMIN_API_KEY: str = ""
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/rasadhara"
    REDIS_URL: str = "redis://127.0.0.1:6379/0"
    USE_LIVE_MCP: bool = False
    SWIGGY_MCP_URL: str = "https://mcp.swiggy.com/food"
    SWIGGY_MCP_TOKEN: str = ""
    SWIGGY_MCP_TOKEN_JSON: str = ""
    GEMINI_API_KEY: str = ""
    FRONTEND_URL: str = "http://localhost:5173"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() == "production"

    @property
    def effective_async_database_url(self) -> str:
        url, _ = normalize_asyncpg_url(self.DATABASE_URL)
        return url

    @property
    def database_connect_args(self) -> Dict[str, Any]:
        _, connect_args = normalize_asyncpg_url(self.DATABASE_URL)
        return connect_args

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [origin.strip().rstrip("/") for origin in self.CORS_ORIGINS.split(",") if origin.strip()]
        frontend = self.FRONTEND_URL.strip().rstrip("/")
        if frontend and frontend not in origins:
            origins.append(frontend)
        return origins

    @property
    def sync_database_url(self) -> str:
        url = self.DATABASE_URL.strip()
        if url.startswith("postgres://"):
            url = "postgresql+psycopg2://" + url[len("postgres://") :]
        elif url.startswith("postgresql+asyncpg://"):
            url = "postgresql+psycopg2://" + url[len("postgresql+asyncpg://") :]
        elif url.startswith("postgresql://"):
            url = "postgresql+psycopg2://" + url[len("postgresql://") :]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
