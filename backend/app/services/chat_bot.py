"""@Remino in the family chat.

"@Remino what are we forgetting?"           -> answered from the circle's shared items
"@Remino remind us to pay rent on 5 Dec"    -> adds a shared reminder for everyone
Slash commands do the same: /remind pay rent on 5 Dec, /bill EB 1846 on 5 Dec, /ask ..., /due, /help
Everything comes from saved records and Remino's own date reader; nothing is made up.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from ..models import Reminder, ReminderIn
from . import radar
from .text_parse import parse_sentence

BOT = "remino"
HELP = ('Hi, I am Remino. Type / to see the commands. Try:\n'
        '- /remind pay rent on 5 Dec\n- /bill EB 1846 on 10 Dec\n- /due (what is due this week)\n'
        '- /ask what are we forgetting?\n- @Remino which bills are due this week?')
_CALL = re.compile(r"^\s*@\s*remino\b[\s,:]*", re.I)
_SLASH = re.compile(r"^\s*/(remind|bill|task|ask|due|help)\b[\s,:]*", re.I)
_SLASH_AS = {"remind": "remind us to ", "task": "new task: ", "bill": "new bill: ", "ask": "", "help": "",
             "due": "what is due this week?"}
_ADD = re.compile(r"^(please\s+)?(remind\s+(us|me|everyone|all)\s+(to\s+)?|add\s+|create\s+|set\s+(a\s+)?reminder\s+(to\s+|for\s+)?|new\s+(task|bill)\s*:?\s*)", re.I)


def called(text: str) -> bool:
    return bool(_CALL.match(text or "") or _SLASH.match(text or ""))


def command(text: str) -> str:
    """The request without "@Remino" or the slash: "/remind pay rent on 5 Dec" -> "remind us to pay rent on 5 Dec"."""
    m = _SLASH.match(text or "")
    if m:
        name, rest = m.group(1).lower(), (text or "")[m.end():].strip()
        if name in ("help",) or (name in ("remind", "bill", "task") and not rest):
            return ""                                   # empty -> the help text
        if name == "due":
            return _SLASH_AS["due"] + (f" {rest}" if rest else "")
        return (_SLASH_AS[name] + rest).strip()
    return _CALL.sub("", text or "", count=1).strip()


def wants_add(q: str) -> bool:
    return bool(_ADD.match(q))


def parse_add(q: str) -> Optional[ReminderIn]:
    """'remind us to pay rent on 5 Dec' -> a shared reminder (without family details yet)."""
    rest = _ADD.sub("", q, count=1).strip()
    cands = [c for c in parse_sentence(rest) if c.get("due_at")]
    if not cands:
        return None
    c = cands[0]
    kind = re.match(r"\s*(please\s+)?new\s+(task|bill)", q, re.I)
    category = c["category"]
    extra = dict(c.get("extra") or {})
    if kind and kind.group(2).lower() == "bill":
        category = "bill"
        amt = re.search(r"(?:rs\.?|inr|₹)?\s*(\d[\d,]{1,8})(?!\s*(?:st|nd|rd|th|am|pm|days?|weeks?|dec|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov))", rest, re.I)
        if amt and "amount" not in extra:
            extra["amount"] = int(amt.group(1).replace(",", ""))
        title = re.sub(r"\s+", " ", (c["title"] or rest[:80]).replace(amt.group(0).strip(), "") if amt else (c["title"] or rest[:80])).strip(" ,-")
        if "bill" not in title.lower():
            title = f"{title} bill".strip()
        c = {**c, "title": title[:80] or "Bill"}
    elif kind:
        category = "task"
    return ReminderIn(title=c["title"] or rest[:80], category=category, due_at=c["due_at"], source="text",
                      visibility="shared", confidence=c.get("confidence"), extra=extra)


def answer(q: str, shared: list[Reminder], now: Optional[datetime] = None) -> str:
    if not q:
        return HELP
    res = radar.ask(q, shared)
    out = res.answer.replace("your saved records", "the family's shared items").replace("You are all caught up", "The family is all caught up")
    if not res.items:
        # Nothing late: still show what is coming up in the next 14 days, so the answer is useful.
        now = now or datetime.now(timezone.utc)
        soon = sorted((r for r in shared if r.status == "pending" and radar.due_utc(r) and now <= radar.due_utc(r) <= now + timedelta(days=30)),
                      key=radar.due_utc)[:6]
        if soon:
            lines = [f"- {r.title}: {radar.due_utc(r).astimezone(radar.IST).strftime('%a %d %b %Y, %I:%M %p').replace(' 0', ' ')}" for r in soon]
            out = "Nothing is overdue. Coming up in the next 30 days:\n" + "\n".join(lines)
    return out[:1500]
