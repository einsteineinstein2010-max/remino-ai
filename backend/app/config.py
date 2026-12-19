import os

# Load backend/.env (found relative to this file, so it works from any folder).
# Variables already set in the environment win, which keeps the tests in mock mode.
try:
    from pathlib import Path

    from dotenv import load_dotenv

    # Exact path (backend/.env) instead of letting dotenv guess from the launch method.
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
except ImportError:
    pass


def _flag(name: str, default: str = "false") -> bool:
    return os.environ.get(name, default).strip().lower() in {"1", "true", "yes"}


class Settings:
    DEV_AUTH: bool = _flag("DEV_AUTH", "true")
    STORE: str = os.environ.get("STORE", "memory")
    ANTHROPIC_API_KEY: str = os.environ.get("ANTHROPIC_API_KEY", "")
    ANTHROPIC_MODEL: str = os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-5-5")
    # Free alternative: key from https://aistudio.google.com. Model names change over time;
    # if Gemini reports "model not found", set GEMINI_MODEL in .env to a current Flash model.
    GEMINI_API_KEY: str = os.environ.get("GEMINI_API_KEY", "")
    GEMINI_MODEL: str = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
    # auto = use whatever is configured: anthropic, then gemini, then tesseract, then mock.
    # Or force one of: anthropic | gemini | tesseract | mock
    AI_PROVIDER: str = os.environ.get("AI_PROVIDER", "auto").strip().lower()
    # Only needed if Tesseract is installed in an unusual place.
    TESSERACT_CMD: str = os.environ.get("TESSERACT_CMD", "")
    # Contact email sent to Open Food Facts with barcode lookups (they ask apps to identify themselves).
    OFF_CONTACT: str = os.environ.get("OFF_CONTACT", "")
    # WhatsApp Cloud API (Meta). Leave empty for demo mode: nothing is sent, codes and messages
    # show in the app instead. See docs/WHATSAPP_SETUP.md.
    WHATSAPP_TOKEN: str = os.environ.get("WHATSAPP_TOKEN", "")
    WHATSAPP_PHONE_ID: str = os.environ.get("WHATSAPP_PHONE_ID", "")
    WHATSAPP_OTP_TEMPLATE: str = os.environ.get("WHATSAPP_OTP_TEMPLATE", "remino_otp")
    WHATSAPP_REMINDER_TEMPLATE: str = os.environ.get("WHATSAPP_REMINDER_TEMPLATE", "remino_reminder")
    WHATSAPP_LANG: str = os.environ.get("WHATSAPP_LANG", "en")
    WHATSAPP_SCHEDULER: bool = _flag("WHATSAPP_SCHEDULER", "true")
    # Below this confidence (or with a missing date) the user must confirm in the app.
    REVIEW_THRESHOLD: float = 0.8


settings = Settings()
