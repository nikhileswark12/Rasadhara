from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"
BACKEND_ENV = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=[p for p in (str(ROOT_ENV), str(BACKEND_ENV)) if Path(p).exists()] or ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Rasadhara API"
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/rasadhara"
    REDIS_URL: str = "redis://127.0.0.1:6379/0"
    USE_LIVE_MCP: bool = False
    SWIGGY_MCP_URL: str = "https://mcp.swiggy.com/food"
    SWIGGY_MCP_TOKEN: str = ""
    GEMINI_API_KEY: str = ""
    FRONTEND_URL: str = "http://localhost:5173"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [origin.strip().rstrip("/") for origin in self.CORS_ORIGINS.split(",") if origin.strip()]
        frontend = self.FRONTEND_URL.strip().rstrip("/")
        if frontend and frontend not in origins:
            origins.append(frontend)
        return origins

    @property
    def sync_database_url(self) -> str:
        return self.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql+psycopg2://")


@lru_cache
def get_settings() -> Settings:
    return Settings()
