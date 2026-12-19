"""Phone notifications for the family chat, sent through Expo's push service.

The app registers its Expo push token (POST /push/token). When someone writes in the chat,
every other member's phones get a notification, even when Remino is closed. Android needs
the Firebase (FCM) key uploaded to EAS once; without it Expo answers with an error and the
chat still works, just without the alert.
"""
from __future__ import annotations

import logging

URL = "https://exp.host/--/api/v2/push/send"
_log = logging.getLogger("remino.push")


def preview(kind: str, text: str, item: dict | None = None) -> str:
    if kind == "image":
        return "Sent a photo" + (f": {text}" if text else "")
    if kind == "video":
        return "Sent a video" + (f": {text}" if text else "")
    if kind == "voice":
        return "Sent a voice note"
    if kind == "item" and item:
        return f"Shared: {item.get('title', 'an item')}" + (f". {text}" if text else "")
    return text[:180]


def send(tokens: list[str], title: str, body: str, data: dict) -> list[str]:
    """Send one notification to each token. Returns tokens Expo says are no longer valid."""
    tokens = [t for t in dict.fromkeys(tokens) if t.startswith("ExponentPushToken") or t.startswith("ExpoPushToken")]
    if not tokens:
        return []
    msgs = [{"to": t, "title": title[:80], "body": body[:180], "data": data, "sound": "default",
             "channelId": "chat", "priority": "high"} for t in tokens]
    dead: list[str] = []
    try:
        import httpx  # in requirements.txt; imported here so tests run without it

        r = httpx.post(URL, json=msgs, timeout=10, headers={"Accept": "application/json"})
        for t, tick in zip(tokens, (r.json() or {}).get("data", [])):
            if tick.get("status") == "error":
                _log.warning("Push to %s… failed: %s", t[:24], tick.get("message"))
                if (tick.get("details") or {}).get("error") == "DeviceNotRegistered":
                    dead.append(t)
    except Exception as e:  # noqa: BLE001 - a failed alert must never break the chat
        _log.warning("Push failed: %s", e)
    return dead
