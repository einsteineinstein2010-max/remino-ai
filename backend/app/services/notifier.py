"""Sends Remino reminders to WhatsApp, mirroring the alerts the phone shows.

Every minute the server looks for alerts that fell due in the last WINDOW (for example
"Netflix renews tomorrow", sent 1 day before, and "Pay EB bill is due now", sent at the
reminder's own time) and sends each one once. Older alerts are
skipped, so starting the laptop in the morning does not send a pile of stale messages.
Routines (Gym 5 to 7 pm) are sent at their start time on their days.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from ..models import Profile, Reminder
from . import amounts, whatsapp
from .radar import IST, _tz, due_utc

log = logging.getLogger("remino.whatsapp")
WINDOW = timedelta(minutes=90)
LISTS = {"grocery", "inventory", "memory"}
DAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
MORNING = 9  # a date without a time alerts at 9 am, not at midnight (same as the phone)


def _date_only(local: datetime) -> bool:
    return local.hour == 0 and local.minute == 0


def alert_times(r: Reminder) -> list[tuple[int, datetime]]:
    """(lead minutes, UTC time) of every alert for one dated reminder, soonest first.

    The lead times it asks for (reminder_offsets_min) plus ALWAYS one at its own time.
    Dates without a time (saved at 00:00) alert at 9 am on the day and 9 am on each day before.
    Mirrors alertTimes() in the app's notifications.js.
    """
    due = due_utc(r)
    if due is None:
        return []
    tz = _tz(r.timezone)
    local = due.astimezone(tz)
    seen: set[datetime] = set()
    out: list[tuple[int, datetime]] = []
    for off in sorted({0, *(o for o in (r.reminder_offsets_min or []) if o >= 0)}):
        if _date_only(local):
            day = local.date() - timedelta(days=off // 1440)
            at = datetime(day.year, day.month, day.day, MORNING, 0, tzinfo=tz).astimezone(timezone.utc)
        else:
            at = due - timedelta(minutes=off)
        if at not in seen:
            seen.add(at)
            out.append((off, at))
    return sorted(out, key=lambda x: x[1])


def _clock(d: datetime) -> str:
    return d.strftime("%I:%M %p").lstrip("0").replace("AM", "am").replace("PM", "pm")


def _when(due: datetime, now: datetime) -> str:
    d, n = due.astimezone(IST), now.astimezone(IST)
    days = (d.date() - n.date()).days
    if _date_only(d):  # a date without a time: no "12:00 am"
        if days <= 0:
            return "today"
        if days == 1:
            return "tomorrow"
        if days < 7:
            return f"on {d.strftime('%A')} ({d.strftime('%d %b')})"
        return f"on {d.strftime('%d %b %Y')}"
    if due <= now + timedelta(minutes=1):
        return "now"
    if days == 0:
        return f"today at {_clock(d)}"
    if days == 1:
        return f"tomorrow at {_clock(d)}"
    if days < 7:
        return f"on {d.strftime('%A')} ({d.strftime('%d %b')}) at {_clock(d)}"
    return f"on {d.strftime('%d %b %Y')}"


def message_for(r: Reminder, due: datetime, now: datetime) -> str:
    ex = r.extra or {}
    amount = f" ({amounts.rupees(ex['amount'])})" if isinstance(ex.get("amount"), (int, float)) and ex.get("amount") else ""
    when = _when(due, now)
    if r.category == "subscription":
        if ex.get("trial"):
            return f"Your free trial of {r.title} ends {when}. Cancel before then if you do not want to pay{amount}."
        return f"{r.title} renews {when}{amount}. Still using it? Cancel before then if not."
    if r.category == "bill" or (amount and amounts.is_payment(r.category, r.title)):
        pay = f" Pay {amounts.rupees(ex['amount'])}." if amount else ""
        return f"{r.title} is due {when}.{pay}"
    if r.category == "food_expiry":
        return f"{r.title}: the label date is {when}. Check the package."
    if r.category in ("exam", "assignment"):
        return f"{r.title} is {when}. All the best!"
    if r.category == "warranty":
        return f"{r.title} ends {when}. Check it for faults while repairs are free."
    return f"{r.title} is due {when}."


def plan(reminders: list[Reminder], profile: Profile, now: datetime) -> list[tuple[Reminder, str, str]]:
    """(reminder, sent-key, text) for every alert that is due now and not sent yet. Pure (tested)."""
    out = []
    uid = profile.uid
    for r in reminders:
        if r.status != "pending" or r.category in LISTS:
            continue
        if r.visibility == "shared" and r.assignee and r.assignee != uid:
            continue  # a family task given to someone else
        sent = set((r.extra or {}).get("wa_sent") or [])
        if r.recurrence:
            if not profile.wa_routines:
                continue
            ex = r.extra or {}
            start = ex.get("start")
            if not start:
                continue
            today = now.astimezone(IST).date()
            for day in (today - timedelta(days=1), today):
                rule = r.recurrence.upper()
                runs = rule == "FREQ=DAILY" or DAY_CODES[day.weekday()] in (ex.get("days") or [])
                if not runs:
                    continue
                h, m = (int(x) for x in start.split(":"))
                at = datetime(day.year, day.month, day.day, h, m, tzinfo=IST)
                key = f"{uid}:routine:{day.isoformat()}"
                if now - WINDOW <= at <= now and key not in sent:
                    end = ex.get("end")
                    span = f" ({_clock(at)} to {_clock(at.replace(hour=int(end[:2]), minute=int(end[3:5])))})" if end else ""
                    out.append((r, key, f"Time for {r.title}{span}. You've got this!"))
            continue
        if not profile.wa_reminders or not r.due_at:
            continue
        due = due_utc(r)
        for off, at in alert_times(r):
            key = f"{uid}:{off}:{due.isoformat()}"
            if now - WINDOW <= at <= now and key not in sent:
                out.append((r, key, message_for(r, due, now)))
    return out


def record(profile: Profile, text: str, status: str, now: datetime) -> None:
    profile.wa_outbox = ([{"at": now.isoformat(), "text": text, "status": status}] + list(profile.wa_outbox or []))[:20]


def deliver(profile: Profile, text: str, now: datetime) -> str:
    """Send one reminder; returns 'sent', 'demo' or 'failed: ...'. Never raises."""
    if not whatsapp.configured():
        log.info("[WhatsApp demo] to %s: %s", profile.phone, text)
        return "demo"
    try:
        whatsapp.send_reminder(profile.phone, f"{text}")
        return "sent"
    except whatsapp.SendError as e:
        log.warning("WhatsApp send failed: %s", e)
        return f"failed: {e}"


def run_once(store, now: Optional[datetime] = None) -> int:
    """One pass over every user with a checked WhatsApp number. Returns messages handled."""
    now = now or datetime.now(timezone.utc)
    count = 0
    for profile in store.whatsapp_profiles():
        if not (profile.wa_reminders or profile.wa_routines):
            continue
        todo = plan(store.list_reminders(profile.uid), profile, now)
        for r, key, text in todo:
            status = deliver(profile, text, now)
            record(profile, text, status, now)
            fresh = store.get_reminder(r.id) or r
            extra = dict(fresh.extra or {})
            extra["wa_sent"] = (list(extra.get("wa_sent") or []) + [key])[-40:]
            store.update_reminder(r.id, {"extra": extra})
            count += 1
        if todo:
            store.save_profile(profile)
    return count

