"""Subscription & Free Trial Tracker.

A subscription is a saved reminder (category "subscription") whose date is the NEXT
renewal, or the day a free trial ends. Details live in `extra`:
  cycle   weekly | monthly | quarterly | half_yearly | yearly
  amount  price per cycle in rupees (optional)
  trial   true while it is a free trial
  kind    streaming | software | membership | mobile | other
  day     the day of the month it renews on, so 31 Jan -> 28 Feb -> 31 Mar (no drift)

Actions (from the app, when the reminder asks "still using it?"):
  renewed  keep paying: move the reminder to the NEXT renewal, the next time to decide
  keep     a free trial you are keeping: it becomes paid (first charge on the trial-end
           date) and the reminder moves to the renewal after that
  cancel   you cancelled it: marked done, no more reminders
"""
from __future__ import annotations

import calendar
from datetime import datetime, timedelta, timezone
from typing import Optional

from ..models import Reminder, SubSummary
from .radar import IST, due_utc

MONTHS = {"monthly": 1, "quarterly": 3, "half_yearly": 6, "yearly": 12}
CYCLES = ["weekly", *MONTHS]
PER_MONTH = {"weekly": 52 / 12, "monthly": 1, "quarterly": 1 / 3, "half_yearly": 1 / 6, "yearly": 1 / 12}


class SubError(ValueError):
    pass


def cycle_of(r: Reminder) -> str:
    c = (r.extra or {}).get("cycle")
    return c if c in CYCLES else "monthly"


def advance(d: datetime, cycle: str, day: Optional[int] = None) -> datetime:
    """The next renewal after d. Month-based cycles keep the original day where the month allows."""
    if cycle == "weekly":
        return d + timedelta(days=7)
    m = d.month - 1 + MONTHS.get(cycle, 1)
    y = d.year + m // 12
    m = m % 12 + 1
    want = day or d.day
    return d.replace(year=y, month=m, day=min(want, calendar.monthrange(y, m)[1]))


def monthly_cost(r: Reminder) -> float:
    try:
        amount = float((r.extra or {}).get("amount") or 0)
    except (TypeError, ValueError):
        return 0.0
    return amount * PER_MONTH[cycle_of(r)]


def is_active(r: Reminder) -> bool:
    return r.category == "subscription" and r.status == "pending"


def summary(reminders: list[Reminder], now: Optional[datetime] = None) -> SubSummary:
    now = now or datetime.now(timezone.utc)
    active = [r for r in reminders if is_active(r) and r.due_at]
    trials = [r for r in active if (r.extra or {}).get("trial")]
    paid = [r for r in active if not (r.extra or {}).get("trial")]
    monthly = sum(monthly_cost(r) for r in paid)
    week = now + timedelta(days=7)
    soon = sorted((r for r in active if due_utc(r) <= week), key=due_utc)
    return SubSummary(
        monthly_total=round(monthly), yearly_total=round(monthly * 12), active=len(paid), trials=len(trials),
        trials_after=round(sum(monthly_cost(r) for r in trials)),
        due_this_week=[r.id for r in soon], cancelled=sum(1 for r in reminders if r.category == "subscription" and r.status == "done"),
    )


def apply_action(r: Reminder, action: str, now: Optional[datetime] = None) -> dict:
    """Changes to save for a subscription action. Raises SubError when it does not apply."""
    now = now or datetime.now(timezone.utc)
    if r.category != "subscription":
        raise SubError("This is not a subscription")
    extra = dict(r.extra or {})
    today = now.astimezone(IST).date().isoformat()
    if action == "cancel":
        extra["cancelled_on"] = today
        return {"status": "done", "extra": extra}
    if action == "keep":
        if not extra.get("trial"):
            raise SubError("Only a free trial can be kept")
        extra["trial"] = False
        extra["trial_kept_on"] = today
        if r.due_at is None:
            return {"status": "pending", "extra": extra}
        extra["first_charge"] = r.due_at.date().isoformat()   # paid on the day the trial ends
        day = extra.get("day") or r.due_at.day
        extra["day"] = day
        return {"status": "pending", "due_at": advance(r.due_at, cycle_of(r), day), "extra": extra}
    if action == "renewed":
        if extra.get("trial"):
            raise SubError("A free trial does not renew. Keep it or cancel it.")
        if r.due_at is None:
            raise SubError("Set the renewal date first")
        cycle = cycle_of(r)
        day = extra.get("day") or r.due_at.day
        nxt = advance(r.due_at, cycle, day)
        # Catch up if several renewals were missed, so the next date is in the future.
        while due_utc(r.model_copy(update={"due_at": nxt})) <= now:
            nxt = advance(nxt, cycle, day)
        extra["day"] = day
        extra["last_renewed"] = today
        return {"status": "pending", "due_at": nxt, "extra": extra}
    raise SubError("action must be renewed, keep or cancel")
