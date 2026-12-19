"""Who is online right now, for the green dot in Family.

Kept in the server's memory only (no database reads or writes, so it costs nothing on the
Firestore free quota). Every signed-in request marks the user as seen, and the app sends a
small ping every 45 seconds while it is open. Someone counts as online if they were seen in
the last 75 seconds. A server restart simply forgets, and the dots come back within a minute.
"""
from __future__ import annotations

import time
from typing import Iterable, Optional

ONLINE_FOR = 75  # seconds
_SEEN: dict[str, float] = {}


def mark(uid: str, now: Optional[float] = None) -> None:
    if uid:
        _SEEN[uid] = now if now is not None else time.time()


def last_seen(uid: str) -> Optional[float]:
    return _SEEN.get(uid)


def is_online(uid: str, now: Optional[float] = None) -> bool:
    t = _SEEN.get(uid)
    return t is not None and (now if now is not None else time.time()) - t <= ONLINE_FOR


def who_is_online(uids: Iterable[str], now: Optional[float] = None) -> dict[str, bool]:
    now = now if now is not None else time.time()
    return {u: is_online(u, now) for u in uids}


def forget(uid: str) -> None:
    """The app went to the background or the user signed out."""
    _SEEN.pop(uid, None)
