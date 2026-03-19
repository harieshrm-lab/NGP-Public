from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    db_path: str = "/data/ngp.db"
    slide_storage_path: str = "/data"
    allowed_origins: str = "http://localhost:3000"

    model_config = {
        "env_file": ".env",
        "extra": "ignore",
    }

    @property
    def database_url(self) -> str:
        return f"sqlite+aiosqlite:///{self.db_path}"

    @property
    def allowed_origins_list(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


settings = Settings()
