from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "OpsRadar AI Engine"
    redis_host: str = "localhost"
    redis_port: int = 6379
    openrouter_api_key: str = ""
    openrouter_model: str = "openrouter/free"
    copilot_demo_daily_limit: int = 20
    copilot_allow_paid_server_models: bool = False
    duckdb_timeout_sec: float = 3.0
    duckdb_memory_limit: str = "256MB"
    duckdb_max_rows: int = 200


def get_settings() -> Settings:
    return Settings()


HealthState = Literal["HEALTHY", "DEGRADED", "CRITICAL"]
