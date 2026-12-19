"""Family chat: who can see what, and signed links for photos, videos and voice notes.

Media links carry a signature instead of the login token, because the phone's image, video
and audio players cannot send a login header. A link works for 6 to 12 hours and stays the
same within that window, so the app does not reload a video every time the chat refreshes.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import time
from datetime import datetime, timezone

from ..models import ChatMessage, ChatOut

SECRET = (os.environ.get("MEDIA_SECRET") or secrets.token_hex(32)).encode()
WINDOW = 6 * 3600

LIMITS = {  # largest file the server takes, in bytes
    "image": 6 * 1024 * 1024,
    "voice": 6 * 1024 * 1024,
    "video": 40 * 1024 * 1024,
    "file": 15 * 1024 * 1024,
}
TYPES = {
    "image": {"image/jpeg", "image/png", "image/webp", "image/gif"},
    "voice": {"audio/aac", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/mpeg", "audio/ogg", "audio/webm", "audio/3gpp"},
    "video": {"video/mp4", "video/quicktime", "video/3gpp", "video/webm", "video/x-matroska"},
    "file": {
        "application/pdf", "text/plain", "text/csv",
        "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/zip", "application/x-zip-compressed",
        "image/jpeg", "image/png", "image/webp", "audio/mpeg", "audio/mp4", "video/mp4",
    },
}
_EXT = {
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "aac": "audio/aac", "m4a": "audio/mp4",
    "mov": "video/quicktime", "3gp": "video/3gpp", "pdf": "application/pdf", "txt": "text/plain", "csv": "text/csv",
    "doc": "application/msword", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xls": "application/vnd.ms-excel", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "ppt": "application/vnd.ms-powerpoint", "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "zip": "application/zip", "mp3": "audio/mpeg",
}


def now_iso() -> str:
    # Fixed width (microseconds, +00:00) so the times sort correctly as text.
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f+00:00")


def _sig(media_id: str, exp: int) -> str:
    return hmac.new(SECRET, f"{media_id}:{exp}".encode(), hashlib.sha256).hexdigest()[:32]


def media_url(media_id: str, now: float | None = None) -> str:
    exp = (int(now or time.time()) // WINDOW + 2) * WINDOW
    return f"/media/{media_id}?exp={exp}&sig={_sig(media_id, exp)}"


def check_link(media_id: str, exp: int, sig: str, now: float | None = None) -> bool:
    if exp < (now or time.time()):
        return False
    return hmac.compare_digest(sig or "", _sig(media_id, exp))


def out(m: ChatMessage) -> ChatOut:
    o = ChatOut(**m.model_dump())
    if m.media_id and not m.deleted:
        o.url = media_url(m.media_id)
    return o


def clean_mime(kind: str, mime: str, name: str = "") -> str:
    mime = (mime or "").lower()
    if mime in ("", "application/octet-stream", "binary/octet-stream"):
        ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
        mime = "video/mp4" if ext == "mp4" and kind in ("video", "file") else "audio/mp4" if ext == "mp4" else _EXT.get(ext, "")
    if mime == "image/jpg":
        mime = "image/jpeg"
    return mime


# ------------------------------------------------------------------ v0.21: live state kept in memory
# "Typing..." changes every few seconds, so it lives only in the server's memory (never in the
# database). Read markers are kept in memory too and written to the database only when they move.
TYPING_SECONDS = 6
_typing: dict[str, dict[str, float]] = {}          # family id -> uid -> last keystroke time
_reads: dict[str, dict[str, str]] = {}             # family id -> uid -> newest message time seen
_members: dict[str, tuple[float, object]] = {}     # family id -> (time, Family): saves a read on every poll
MEMBER_TTL = 60


def cached_family(store, fid: str):
    hit = _members.get(fid)
    if hit and time.time() - hit[0] < MEMBER_TTL:
        return hit[1]
    fam = store.get_family(fid)
    _members[fid] = (time.time(), fam)
    return fam


def forget_family(fid: str) -> None:
    _members.pop(fid, None)


def set_typing(fid: str, uid: str, now: float | None = None) -> None:
    _typing.setdefault(fid, {})[uid] = now or time.time()


def stop_typing(fid: str, uid: str) -> None:
    _typing.get(fid, {}).pop(uid, None)


def typing(fid: str, me: str, now: float | None = None) -> list[str]:
    now = now or time.time()
    # Remino can think for a while (reading a bill), so its "typing..." lasts until it answers.
    return [u for u, t in _typing.get(fid, {}).items() if u != me and now - t < (60 if u == "remino" else TYPING_SECONDS)]


def reads(store, fid: str) -> dict[str, str]:
    if fid not in _reads:
        _reads[fid] = store.get_chat_reads(fid)
    return _reads[fid]


def mark_read(store, fid: str, uid: str, upto: str) -> dict[str, str]:
    r = reads(store, fid)
    if upto > r.get(uid, ""):
        r[uid] = upto
        store.save_chat_reads(fid, r)
    return r


def snapshot(r) -> dict:
    """A short copy of a reminder for a chat card (it does not change if the item changes later)."""
    extra = r.extra or {}
    return {"id": r.id, "title": r.title, "category": r.category,
            "due_at": r.due_at.isoformat() if r.due_at else None,
            "amount": extra.get("amount"), "status": r.status, "visibility": r.visibility}


# ------------------------------------------------------------------ v0.22: private chats
# A private chat between two members of a circle has its own key, the same whoever opens it.
DM = "__dm__"


AI = "remino"   # v0.25: the Remino AI chat is a private chat with this sender


def conv_key(fid: str, me: str, peer: str | None) -> str:
    if not peer:
        return fid
    if peer == AI:          # one Remino AI chat per person, whichever family it is opened from
        return f"ai{DM}{me}"
    a, b = sorted((me, peer))
    return f"{fid}{DM}{a}{DM}{b}"


def safe_name(name: str) -> str:
    """A file name that is safe in a download header."""
    keep = "".join(c for c in (name or "") if c.isalnum() or c in " ._-()").strip()
    return keep[:80] or "file"


def preview_of(m: ChatMessage) -> str:
    if m.deleted:
        return "This message was deleted"
    if m.kind == "text":
        return m.text[:120]
    if m.kind == "file":
        return f"Document: {m.file_name or 'file'}"
    if m.kind == "location":
        return "Location" + (f": {(m.location or {}).get('label')}" if (m.location or {}).get("label") else "")
    if m.kind == "item":
        return (m.item or {}).get("title", "Shared item")
    label = {"image": "Photo", "video": "Video", "voice": "Voice note"}.get(m.kind, "")
    return f"{label}: {m.text}" if m.text else label


# The newest messages of each chat, kept in memory so the chat list costs no database reads
# once warm. Filled from the database the first time a chat is listed after the server starts.
RECENT = 30
_recent: dict[str, dict[str, dict]] = {}          # key -> message id -> {sender, kind, text, created}


def remember(key: str, m: ChatMessage) -> None:
    box = _recent.get(key)
    if box is None:
        return                                     # not loaded yet: the next list reads the database
    box[m.id] = {"sender": m.sender, "kind": m.kind, "text": preview_of(m), "created": m.created}
    if len(box) > RECENT:
        for mid, _ in sorted(box.items(), key=lambda kv: kv[1]["created"])[: len(box) - RECENT]:
            box.pop(mid, None)


def recent(store, key: str) -> list[dict]:
    if key not in _recent:
        _recent[key] = {m.id: {"sender": m.sender, "kind": m.kind, "text": preview_of(m), "created": m.created}
                        for m in store.list_messages(key, None, RECENT)}
    return sorted(_recent[key].values(), key=lambda x: x["created"])


def unread(store, key: str, me: str) -> int:
    seen = reads(store, key).get(me, "")
    return sum(1 for x in recent(store, key) if x["sender"] != me and x["created"] > seen)


_profiles: dict[str, tuple[float, object]] = {}    # uid -> (time, Profile): names and photos for the chat list
PROFILE_TTL = 300


def cached_profile(store, uid: str):
    hit = _profiles.get(uid)
    if hit and time.time() - hit[0] < PROFILE_TTL:
        return hit[1]
    p = store.get_profile(uid)
    _profiles[uid] = (time.time(), p)
    return p
