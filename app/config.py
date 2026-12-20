"""Application configuration loaded from environment / .env file."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

# Load .env from the repository root if present
_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(_ROOT / ".env")


def _bool(name: str, default: str = "") -> bool:
    return os.getenv(name, default).strip().lower() in {"1", "true", "yes", "on"}


class Settings:
    def __init__(self) -> None:
        self.secret_key: str = os.getenv("SECRET_KEY", "dev-secret-change-me")
        self.admin_password: str = os.getenv("ADMIN_PASSWORD", "admin")

        self.telegram_bot_token: str = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()

        self.llm_base_url: str = os.getenv("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        self.llm_api_key: str = os.getenv("LLM_API_KEY", "").strip()
        self.llm_model: str = os.getenv("LLM_MODEL", "gpt-4o-mini").strip()

        demo_mode = os.getenv("DEMO_MODE", "auto").strip().lower()
        if demo_mode not in {"auto", "on", "off"}:
            demo_mode = "auto"
        self.demo_mode: str = demo_mode

        data_dir = os.getenv("DATA_DIR", "").strip()
        self.data_dir: Path = Path(data_dir) if data_dir else (_ROOT / "data")
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.db_url: str = f"sqlite:///{self.data_dir / 'app.db'}"

    @property
    def llm_available(self) -> bool:
        return bool(self.llm_api_key)

    @property
    def demo_enabled(self) -> bool:
        if self.demo_mode == "on":
            return True
        if self.demo_mode == "off":
            return False
        # auto: demo when no Telegram token configured
        return not self.telegram_bot_token


settings = Settings()
