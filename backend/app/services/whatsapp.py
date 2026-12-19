"""WhatsApp messages through Meta's WhatsApp Cloud API (the official, free-to-start API).

Business messages need pre-approved templates (see docs/WHATSAPP_SETUP.md):
  remino_otp       Authentication template: "{{1}} is your verification code."  + copy-code button
  remino_reminder  Utility template: "Remino reminder: {{1}}"

Without WHATSAPP_TOKEN and WHATSAPP_PHONE_ID the app runs in demo mode: nothing leaves the
server, and messages are only recorded in the user's in-app WhatsApp log.
"""
from __future__ import annotations

import re
from typing import Optional

from ..config import settings

GRAPH = "https://graph.facebook.com/v23.0"


class SendError(RuntimeError):
    pass


def configured() -> bool:
    return bool(settings.WHATSAPP_TOKEN and settings.WHATSAPP_PHONE_ID)


def normalize_phone(raw: str) -> Optional[str]:
    """'98765 43210' -> '+919876543210'. Accepts +<country><number>. None when not a mobile number."""
    s = re.sub(r"[\s\-()]", "", raw or "")
    if s.startswith("00"):
        s = "+" + s[2:]
    if re.fullmatch(r"0?[6-9]\d{9}", s):            # Indian mobile without country code
        return "+91" + s[-10:]
    if re.fullmatch(r"91[6-9]\d{9}", s):
        return "+" + s
    if re.fullmatch(r"\+91[6-9]\d{9}", s):
        return s
    if re.fullmatch(r"\+[1-9]\d{7,14}", s) and not s.startswith("+91"):
        return s
    return None


def mask(phone: str) -> str:
    return phone[:3] + " " + "•" * max(0, len(phone) - 7) + phone[-4:]


def clean_param(text: str) -> str:
    """Template parameters may not contain new lines, tabs or more than 4 spaces in a row."""
    return re.sub(r"\s+", " ", text).strip()[:900]


def _post(payload: dict) -> str:
    import httpx

    try:
        r = httpx.post(f"{GRAPH}/{settings.WHATSAPP_PHONE_ID}/messages", json=payload, timeout=15,
                       headers={"Authorization": f"Bearer {settings.WHATSAPP_TOKEN}"})
    except Exception as e:
        raise SendError("Could not reach WhatsApp. Check the laptop's internet.") from e
    if r.status_code >= 300:
        try:
            err = r.json().get("error", {})
            msg = err.get("error_data", {}).get("details") or err.get("message") or r.text
        except Exception:
            msg = r.text
        raise SendError(f"WhatsApp refused the message: {str(msg)[:200]}")
    try:
        return r.json()["messages"][0]["id"]
    except Exception:
        return "sent"


def send_otp(to: str, code: str) -> str:
    return _post({
        "messaging_product": "whatsapp", "to": to.lstrip("+"), "type": "template",
        "template": {"name": settings.WHATSAPP_OTP_TEMPLATE, "language": {"code": settings.WHATSAPP_LANG}, "components": [
            {"type": "body", "parameters": [{"type": "text", "text": code}]},
            {"type": "button", "sub_type": "url", "index": "0", "parameters": [{"type": "text", "text": code}]},
        ]},
    })


def send_reminder(to: str, text: str) -> str:
    return _post({
        "messaging_product": "whatsapp", "to": to.lstrip("+"), "type": "template",
        "template": {"name": settings.WHATSAPP_REMINDER_TEMPLATE, "language": {"code": settings.WHATSAPP_LANG},
                     "components": [{"type": "body", "parameters": [{"type": "text", "text": clean_param(text)}]}]},
    })
