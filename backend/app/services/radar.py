"""Remino Radar, 'What Am I Forgetting?' and duplicate detection.

These answer ONLY from the user's saved, approved records. No LLM is involved,
so every answer is explainable and can be checked against the Timeline.
"""
from __future__ import annotations

import difflib
import re
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from ..models import AskHint, AskResponse, RadarItem, Reminder

IST = timezone(timedelta(hours=5, minutes=30))


def _tz(name: str):
    try:
        return ZoneInfo(name)
    except Exception:
        return IST


def due_utc(r: Reminder) -> Optional[datetime]:
    """Due time as aware UTC. Naive datetimes are read in the reminder's own time zone."""
    if r.due_at is None:
        return None
    d = r.due_at
    if d.tzinfo is None:
        d = d.replace(tzinfo=_tz(r.timezone))
    return d.astimezone(timezone.utc)


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", s.lower()).strip()


def find_duplicate(existing: list[Reminder], title: str, due_at: Optional[datetime]) -> Optional[str]:
    """Similar title on the same calendar day => probable duplicate."""
    if due_at is None:
        return None
    for r in existing:
        if r.due_at is None or r.status == "dismissed":
            continue
        if r.due_at.date() != due_at.date():
            continue
        if difflib.SequenceMatcher(None, _norm(r.title), _norm(title)).ratio() >= 0.85:
            return r.id
    return None


def _describe(r: Reminder, now: datetime) -> tuple[str, str]:
    due = due_utc(r)
    assert due is not None
    delta = due - now
    local = due.astimezone(_tz(r.timezone))
    days = delta.total_seconds() / 86400
    food = " Check the package label." if r.category == "food_expiry" else ""

    if delta.total_seconds() < 0:
        n = max(1, int(-days))
        return "overdue", f"Overdue by {n} day{'s' if n != 1 else ''}.{food}"
    if local.date() == now.astimezone(_tz(r.timezone)).date():
        return "today", f"Due today at {local.strftime('%I:%M %p').lstrip('0')}.{food}"
    if days <= 7:
        n = max(1, int(days + 0.999))
        return "soon", f"Due in {n} day{'s' if n != 1 else ''} ({local.strftime('%d %b')}).{food}"
    n = int(days)
    return "later", f"Due in {n} days ({local.strftime('%d %b %Y')})."


def radar(reminders: list[Reminder], now: Optional[datetime] = None, horizon_days: int = 7) -> list[RadarItem]:
    """Overdue + due today + due soon, most urgent first. Long-dated warranties/renewals
    surface within 60 days so expiring cover is not missed."""
    now = now or datetime.now(timezone.utc)
    order = {"overdue": 0, "today": 1, "soon": 2, "later": 3}
    items: list[RadarItem] = []
    for r in reminders:
        if r.status != "pending" or due_utc(r) is None or r.recurrence:
            continue  # repeating habits are reminded every day, never "overdue"
        urgency, reason = _describe(r, now)
        days_left = (due_utc(r) - now).total_seconds() / 86400
        long_range = r.category in ("warranty", "renewal", "subscription") and days_left <= 60
        if urgency != "later" or long_range or days_left <= horizon_days:
            items.append(RadarItem(reminder=r, reason=reason, urgency=urgency))
    items.sort(key=lambda i: (order[i.urgency], due_utc(i.reminder)))
    return items


# label -> (categories, words that point to it)
_TOPICS = {
    "warranty": (("warranty", "return"), ("warranty", "warranties", "laptop", "guarantee", "return")),
    "bill": (("bill", "subscription"), ("bill", "bills", "pay", "payment", "rent", "electricity", "subscription")),
    "food": (("food_expiry",), ("food", "expire", "expiry", "milk", "dairy", "fridge", "use-by")),
    "exam": (("exam", "assignment"), ("exam", "exams", "test", "assignment")),
    "vehicle": (("vehicle",), ("vehicle", "bike", "car", "scooter", "insurance", "puc", "service")),
    "document": (("document", "renewal"), ("passport", "licence", "license", "document", "certificate", "renewal")),
    "health": (("health", "appointment"), ("doctor", "medicine", "health", "appointment", "hospital")),
    "travel": (("travel",), ("trip", "travel", "train", "flight", "ticket")),
}

_STOP = {"where", "what", "when", "which", "did", "does", "the", "my", "keep", "kept", "put", "is", "are",
         "how", "about", "have", "for", "and", "with", "this", "that", "find", "remember", "know",
         "today", "todays", "tomorrow", "yesterday", "week", "task", "tasks", "show", "due", "next",
         "undone", "pending", "overdue", "missed", "list", "all", "any", "things", "there"}

_WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
_UNDONE = re.compile(r"\b(undone|overdue|missed|not done|unfinished|incomplete|left over|old tasks|pending from)\b")


def _date_scope(q: str, today):
    """The dates a question asks about: (first day, last day, words) or None. Pure (tested)."""
    if re.search(r"\btoday'?s?\b|\btonight\b", q):
        return today, today, "today"
    if re.search(r"\btomorrow'?s?\b", q):
        d = today + timedelta(days=1)
        return d, d, "tomorrow"
    if re.search(r"\byesterday'?s?\b", q):
        d = today - timedelta(days=1)
        return d, d, "yesterday"
    if re.search(r"\bnext week\b", q):
        start = today + timedelta(days=7 - today.weekday())
        return start, start + timedelta(days=6), "next week"
    if re.search(r"\bthis week\b|\bweek\b", q):
        return today, today + timedelta(days=6 - today.weekday()), "this week"
    for i, name in enumerate(_WEEKDAYS):
        if re.search(rf"\b{name}'?s?\b|\b{name[:3]}\b", q):
            ahead = (i - today.weekday()) % 7
            d = today + timedelta(days=ahead)
            return d, d, name.capitalize()
    m = re.search(r"\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s*)?(" + "|".join(_MONTHS) + r")[a-z]*\b", q) \
        or re.search(r"\b(" + "|".join(_MONTHS) + r")[a-z]*\s*(\d{1,2})(?:st|nd|rd|th)?\b", q)
    if m:
        a, b = m.group(1), m.group(2)
        day, mon = (int(a), b) if a.isdigit() else (int(b), a)
        month = _MONTHS.index(mon[:3]) + 1
        try:
            d = today.replace(month=month, day=day)
            if d < today - timedelta(days=60):
                d = d.replace(year=today.year + 1)
            return d, d, d.strftime("%a %d %b")
        except ValueError:
            return None
    return None


def _runs_on(r: Reminder, d) -> bool:
    """Does a routine (DAILY or WEEKLY;BYDAY=MO,...) happen on date d?"""
    rule = (r.recurrence or "").upper()
    if rule == "FREQ=DAILY":
        return True
    m = re.search(r"BYDAY=([A-Z,]+)", rule)
    return bool(m) and ["MO", "TU", "WE", "TH", "FR", "SA", "SU"][d.weekday()] in m.group(1).split(",")


def _overdue(reminders: list[Reminder], now: datetime) -> list[Reminder]:
    return sorted((r for r in reminders if r.status == "pending" and not r.recurrence and r.due_at
                   and r.category not in ("grocery", "inventory", "memory") and due_utc(r) < now), key=due_utc)


def _hints(reminders: list[Reminder], now: datetime, asked: str) -> list[AskHint]:
    """At most two one-line follow-ups, never the thing just asked."""
    out: list[AskHint] = []
    late = _overdue(reminders, now)
    if late and asked != "undone":
        n = len(late)
        out.append(AskHint(label=f"Want to see {n} undone {'task' if n == 1 else 'tasks'}?", question="Show my undone tasks"))
    nxt = {"today": ("tomorrow", "What is due tomorrow?"), "tomorrow": ("this week", "What is due this week?")}.get(asked, ("today", "What is due today?"))
    if nxt[0] != asked:
        out.append(AskHint(label=f"See what is due {nxt[0]}", question=nxt[1]))
    return out[:2]


def _memory_matches(question: str, reminders: list[Reminder]) -> list[Reminder]:
    """Notes (My Life): notes like 'Passport is in the blue file'. Simple word match, no AI."""
    words = [w for w in re.findall(r"[a-z\u0B80-\u0BFF]{3,}", question.lower()) if w not in _STOP]
    if not words:
        return []
    out = []
    for r in reminders:
        if r.category != "memory" or r.status == "dismissed":
            continue
        hay = f"{r.title} {(r.extra or {}).get('note', '')}".lower()
        if any(w in hay or (w.endswith("s") and w[:-1] in hay) for w in words):
            out.append(r)
    return out


def ask(question: str, reminders: list[Reminder], now: Optional[datetime] = None) -> AskResponse:
    """Answer from saved records. Questions about a day ("today's tasks", "Monday", "2 Dec")
    list only that day's items; older undone items are offered as a one-tap hint instead."""
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(IST).date()
    q = question.lower()

    notes = _memory_matches(question, reminders)
    if notes:
        items = [RadarItem(reminder=r, reason=(r.extra or {}).get("note") or "Saved note", urgency="later") for r in notes]
        lines = [f"- {r.title}" + (f": {(r.extra or {}).get('note')}" if (r.extra or {}).get("note") else "") for r in notes]
        return AskResponse(answer="From your Notes:\n" + "\n".join(lines), items=items)

    topic = next((label for label, (_, words) in _TOPICS.items() if any(w in q for w in words)), None)
    cats = _TOPICS[topic][0] if topic else None

    # Undone / overdue items, only when asked for.
    if _UNDONE.search(q):
        late = [r for r in _overdue(reminders, now) if not cats or r.category in cats]
        items = [RadarItem(reminder=r, reason=_describe(r, now)[1], urgency="overdue") for r in late]
        hints = _hints(reminders, now, "undone")
        if not items:
            return AskResponse(answer="Nothing is undone. You are all caught up.", items=[], hints=hints)
        lines = [f"- {i.reminder.title}: {i.reason}" for i in items]
        return AskResponse(answer=f"{len(items)} undone from earlier:\n" + "\n".join(lines), items=items, hints=hints)

    scope = _date_scope(q, today)
    if scope:
        first, last, words = scope
        pool = [r for r in reminders if r.status != "dismissed" and not r.recurrence and r.due_at
                and r.category not in ("grocery", "inventory", "memory")
                and first <= due_utc(r).astimezone(IST).date() <= last and (not cats or r.category in cats)]
        routines = [r for r in reminders if r.recurrence and r.status != "dismissed" and first == last
                    and _runs_on(r, first) and not cats]
        pool.sort(key=due_utc)
        items = [RadarItem(reminder=r, reason=("Done" if r.status == "done" else _describe(r, now)[1]),
                           urgency="later" if r.status == "done" else _describe(r, now)[0]) for r in pool]
        items += [RadarItem(reminder=r, reason="Routine", urgency="later") for r in routines]
        hints = _hints(reminders, now, words if words in ("today", "tomorrow", "this week") else "date")
        what = (f"{topic} record" if topic else "thing") + ("" if len(items) == 1 else "s")
        if not items:
            return AskResponse(answer=f"Nothing due {words if words in ('today', 'tomorrow', 'yesterday', 'this week', 'next week') else 'on ' + words}.", items=[], hints=hints)
        when = words if words in ("today", "tomorrow", "yesterday", "this week", "next week") else f"on {words}"
        lines = [f"- {'✓ ' if i.reminder.status == 'done' else ''}{i.reminder.title}: {i.reason}" for i in items]
        return AskResponse(answer=f"{len(items)} {what} {when}:\n" + "\n".join(lines), items=items, hints=hints)

    if topic:
        pool = [r for r in reminders if r.status == "pending" and r.category in cats and due_utc(r) and not r.recurrence]
        items = sorted(
            (RadarItem(reminder=r, reason=_describe(r, now)[1], urgency=_describe(r, now)[0]) for r in pool),
            key=lambda i: due_utc(i.reminder),
        )
        if not items:
            if topic == "bill" and re.search(r"\b(unpaid|not paid|pending|due|to pay)\b", q):
                return AskResponse(answer="No unpaid bills. Everything saved is paid. 🎉", items=[], hints=_hints(reminders, now, "topic"))
            return AskResponse(answer=f"I couldn't find any saved {topic} records.", items=[], hints=_hints(reminders, now, "topic"))
        lines = [f"- {i.reminder.title}: {i.reason}" for i in items]
        return AskResponse(answer=f"Your saved {topic} records:\n" + "\n".join(lines), items=items, hints=_hints(reminders, now, "topic"))

    items = radar(reminders, now)
    if not items:
        return AskResponse(answer="Nothing pending in your saved records right now.", items=[], hints=_hints(reminders, now, "radar"))
    lines = [f"- {i.reminder.title}: {i.reason}" for i in items[:8]]
    return AskResponse(answer="Here is what needs your attention:\n" + "\n".join(lines), items=items, hints=_hints(reminders, now, "radar"))
