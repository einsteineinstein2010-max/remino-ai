"""One-time codes for checking a WhatsApp number. Kept in server memory for 10 minutes;
only a hash of the code is stored. Limits: one code per 45 seconds, 5 per hour, 5 tries."""
from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

TTL = timedelta(minutes=10)
GAP = timedelta(seconds=45)
PER_HOUR = 5
MAX_TRIES = 5
_codes: dict[str, dict] = {}
_sent: dict[str, list[datetime]] = {}


class OtpError(ValueError):
    pass


def _hash(uid: str, code: str) -> str:
    return hashlib.sha256(f"{uid}:{code}".encode()).hexdigest()


def new_code(uid: str, phone: str, now: Optional[datetime] = None) -> str:
    now = now or datetime.now(timezone.utc)
    recent = [t for t in _sent.get(uid, []) if now - t < timedelta(hours=1)]
    if recent and now - recent[-1] < GAP:
        wait = int((GAP - (now - recent[-1])).total_seconds()) + 1
        raise OtpError(f"Please wait {wait} seconds before asking for a new code.")
    if len(recent) >= PER_HOUR:
        raise OtpError("Too many codes in the last hour. Try again later.")
    code = f"{secrets.randbelow(1_000_000):06d}"
    _codes[uid] = {"hash": _hash(uid, code), "phone": phone, "expires": now + TTL, "tries": 0}
    _sent[uid] = recent + [now]
    return code


def check(uid: str, code: str, now: Optional[datetime] = None) -> str:
    """Returns the phone number the code was sent to. Raises OtpError otherwise."""
    now = now or datetime.now(timezone.utc)
    rec = _codes.get(uid)
    if not rec:
        raise OtpError("No code was sent. Ask for a new code.")
    if now > rec["expires"]:
        _codes.pop(uid, None)
        raise OtpError("This code has expired. Ask for a new code.")
    if rec["tries"] >= MAX_TRIES:
        _codes.pop(uid, None)
        raise OtpError("Too many wrong tries. Ask for a new code.")
    rec["tries"] += 1
    if not hmac.compare_digest(rec["hash"], _hash(uid, code.strip())):
        left = MAX_TRIES - rec["tries"]
        raise OtpError(f"That code is not right. {left} {'try' if left == 1 else 'tries'} left." if left else "Too many wrong tries. Ask for a new code.")
    _codes.pop(uid, None)
    return rec["phone"]


def forget(uid: str) -> None:
    """Drop any waiting code for this person (used when the account is deleted)."""
    _codes.pop(uid, None)
    _sent.pop(uid, None)


def reset_for_tests() -> None:
    _codes.clear()
    _sent.clear()
