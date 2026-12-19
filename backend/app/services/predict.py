"""Remino Radar predictions: things the user may forget, worked out from their own records.

Rule-based on purpose: every suggestion says why it was made and can be checked against
the Timeline. Nothing is saved; the app shows a one-tap "Add reminder" for the ones with
a suggested reminder, and the user can dismiss any of them.

  pattern   the same thing happened in two or more months around the same day
            ("Your mobile recharge usually happens around the 20th")
  yearly    a renewal, insurance or document was due about a year ago and nothing is
            saved for this year ("Your bike insurance was due on 25 Nov last year")
  renewal   a subscription renews within 7 days
  deadline  vehicle papers, documents or renewals due within 30 days
  prepare   an exam or assignment within 3 days with no study reminder before it
  warranty  a warranty ends within 30 days ("check the laptop for faults now")
"""
from __future__ import annotations

import calendar
import re
import statistics
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional

from ..models import Reminder, ReminderIn, Suggestion
from .radar import IST, due_utc

LISTS = {"grocery", "inventory", "memory"}
_MONTHS = r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b"


def _key(title: str) -> str:
    """'Mobile recharge - Oct 2026 (Rs 299)' -> 'mobile recharge'."""
    t = title.lower()
    t = re.sub(_MONTHS, " ", t)
    t = re.sub(r"(rs\.?|₹)\s*\d[\d,]*", " ", t)
    t = re.sub(r"\d+", " ", t)
    t = re.sub(r"[^a-z ]", " ", t)
    return " ".join(w for w in t.split() if w not in {"for", "the", "of", "my", "month", "monthly"})


def _clean_title(title: str) -> str:
    t = re.sub(_MONTHS + r"\s*\d{0,4}", " ", title, flags=re.I)
    t = re.sub(r"\s*[-–(]\s*\)?\s*$", "", re.sub(r"\s+", " ", t)).strip(" -–")
    return t or title


def _lead(name: str) -> str:
    """Lower-case the first letter for use mid-sentence, unless it starts with a name like 'EB' or 'Netflix'."""
    first = name.split()[0] if name.split() else name
    if first.isupper() or first.lower() in {"netflix", "jio", "airtel", "vi", "bsnl", "amazon", "spotify", "hotstar"}:
        return name
    return name[:1].lower() + name[1:]


def _ordinal(n: int) -> str:
    return f"{n}{'th' if 11 <= n % 100 <= 13 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def _on_day(y: int, m: int, d: int) -> date:
    return date(y, m, min(d, calendar.monthrange(y, m)[1]))


def _local(r: Reminder) -> datetime:
    return due_utc(r).astimezone(IST)


def _at(d: date, like: datetime) -> datetime:
    return datetime.combine(d, time(like.hour, like.minute))


def _similar(a: str, b: str) -> bool:
    return a == b or (len(a) > 4 and len(b) > 4 and (a in b or b in a))


def predict(reminders: list[Reminder], now: Optional[datetime] = None, limit: int = 6) -> list[Suggestion]:
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(IST).date()
    dated = [r for r in reminders if r.due_at and r.category not in LISTS and not r.recurrence and r.status != "dismissed"]
    upcoming_keys = {_key(r.title) for r in dated if r.status == "pending" and _local(r).date() >= today}
    out: list[tuple[int, Suggestion]] = []  # (sort order, suggestion)

    def covered(k: str) -> bool:
        return any(_similar(k, u) for u in upcoming_keys)

    # ------------------------------------------------ monthly patterns
    groups: dict[str, list[Reminder]] = defaultdict(list)
    for r in dated:
        if _local(r).date() <= today and (today - _local(r).date()).days <= 200:
            k = _key(r.title)
            if len(k) >= 3:
                groups[k].append(r)
    for k, rs in groups.items():
        months = {(_local(r).year, _local(r).month) for r in rs}
        if len(months) < 2 or covered(k):
            continue
        days = [_local(r).day for r in rs]
        if max(days) - min(days) > 4:
            continue
        day = round(statistics.median(days))
        last = max(rs, key=due_utc)
        nxt = _on_day(today.year, today.month, day)
        if nxt < today:
            y, m = (today.year + 1, 1) if today.month == 12 else (today.year, today.month + 1)
            nxt = _on_day(y, m, day)
        if (nxt - today).days > 35:
            continue
        name = _clean_title(last.title)
        out.append((1, Suggestion(
            id=f"pattern:{k}:{nxt.isoformat()}", kind="pattern", category=last.category,
            title=f"Your {_lead(name)} usually happens around the {_ordinal(day)}.",
            detail=f"It is not saved for this month yet. Remind you on {nxt.strftime('%d %b')}?",
            suggested=ReminderIn(title=name, category=last.category, due_at=_at(nxt, _local(last)), source="manual",
                                 extra={k2: v for k2, v in last.extra.items() if k2 in ("amount",)}),
        )))

    # --------------------------------------------- yearly renewals
    for r in dated:
        if r.category not in ("renewal", "vehicle", "document", "subscription", "health") and "insurance" not in r.title.lower():
            continue
        d = _local(r).date()
        age = (today - d).days
        if not 300 <= age <= 400:
            continue
        k = _key(r.title)
        if covered(k):
            continue
        nxt = _on_day(d.year + 1, d.month, d.day)
        if not -15 <= (nxt - today).days <= 60:
            continue
        name = _clean_title(r.title)
        out.append((2, Suggestion(
            id=f"yearly:{r.id}:{nxt.year}", kind="yearly", category=r.category, reminder_id=r.id,
            title=f"{name} was due on {d.strftime('%d %b %Y')}.",
            detail=f"It may be due again around {nxt.strftime('%d %b')}. Add a reminder?",
            suggested=ReminderIn(title=name, category=r.category, due_at=_at(nxt, _local(r)), source="manual"),
        )))

    # --------------------------------------- heads-up on saved items
    for r in dated:
        if r.status != "pending":
            continue
        d = _local(r).date()
        left = (d - today).days
        if left < 0:
            continue
        when = "today" if left == 0 else "tomorrow" if left == 1 else f"in {left} days ({d.strftime('%d %b')})"
        if r.category == "subscription" and left <= 7:
            ex = r.extra or {}
            per = {"weekly": "a week", "monthly": "a month", "quarterly": "every 3 months", "half_yearly": "every 6 months", "yearly": "a year"}.get(ex.get("cycle"), "")
            amt = f"₹{ex['amount']:g}" if isinstance(ex.get("amount"), (int, float)) and ex.get("amount") else ""
            if ex.get("trial"):
                out.append((0, Suggestion(id=f"renewal:{r.id}", kind="renewal", category=r.category, reminder_id=r.id,
                                          title=f"Your free trial of {r.title} ends {when}.",
                                          detail=f"After that you will be charged{' ' + amt + (' ' + per if per else '') if amt else ''}. Cancel before then if you do not want it.")))
            else:
                out.append((0, Suggestion(id=f"renewal:{r.id}", kind="renewal", category=r.category, reminder_id=r.id,
                                          title=f"{r.title} renews {when}{' for ' + amt if amt else ''}.",
                                          detail="Cancel before then if you no longer use it.")))
        elif (r.category in ("vehicle", "document", "renewal") or "insurance" in r.title.lower()) and left <= 30:
            out.append((0 if left <= 7 else 3, Suggestion(id=f"deadline:{r.id}", kind="deadline", category=r.category, reminder_id=r.id,
                                                          title=f"{r.title} is due {when}.",
                                                          detail="Keep the papers ready so it is not missed.")))
        elif r.category in ("exam", "assignment") and 1 <= left <= 3:
            prep = f"Prepare: {r.title}"
            if any(_similar(_key(prep), _key(x.title)) for x in dated if x.status == "pending" and x.id != r.id):
                continue
            prep_day = d - timedelta(days=1)
            out.append((1, Suggestion(
                id=f"prepare:{r.id}", kind="prepare", category="task", reminder_id=r.id,
                title=f"{r.title} is {when}.",
                detail=f"No study time is planned. Add a reminder for {prep_day.strftime('%a %d %b')} at 6 pm?",
                suggested=ReminderIn(title=prep, category="task", due_at=datetime.combine(prep_day, time(18, 0)), source="manual"),
            )))
        elif r.category == "warranty" and left <= 30:
            out.append((2, Suggestion(id=f"warranty:{r.id}", kind="warranty", category=r.category, reminder_id=r.id,
                                      title=f"{r.title} ends {when}.",
                                      detail="Check it for faults now, while repairs are still free.")))

    out.sort(key=lambda x: x[0])
    seen: set[str] = set()
    result: list[Suggestion] = []
    for _, s in out:
        if s.id not in seen:
            seen.add(s.id)
            result.append(s)
    return result[:limit]
