from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "postgresql://myfinance:myfinance@db:5432/myfinance"
    environment: str = "development"
    supabase_url: str = ""
    cors_origins: str = ""
    cron_secret: str = ""

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8", "extra": "ignore"}


settings = Settings()
