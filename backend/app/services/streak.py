"""Routine check-ins and the streak.

After a routine ends (e.g. Gym 5-7 PM) the app asks "Did you go to Gym?".
  Yes -> one streak point per DAY: the first Yes of a day adds 1, more Yes answers
         that day (other routines) count as routines done but add no extra point
  No  -> streak back to 0
Each routine can be answered once per day, so tapping twice never counts twice.
"""
from __future__ import annotations

from datetime import date, timedelta

from ..models import WEEKDAYS, CheckinResponse, Profile, Reminder

KEEP = 400  # remembered answers (about a year of one routine a day)


class CheckinError(ValueError):
    pass


def is_routine(r: Reminder) -> bool:
    return bool(r.recurrence) and r.category == "habit"


def runs_on(r: Reminder, day: date) -> bool:
    rec = r.recurrence or ""
    if rec == "FREQ=DAILY":
        return True
    if rec.startswith("FREQ=WEEKLY;BYDAY="):
        return WEEKDAYS[day.weekday()] in rec.split("=", 2)[2].split(",")
    return False


def apply_checkin(profile: Profile, r: Reminder, day: date, done: bool, today: date) -> CheckinResponse:
    if not is_routine(r):
        raise CheckinError("Only routines can be checked in")
    # The phone sends its own local date; allow a day either side for time zones.
    if day > today + timedelta(days=1) or day < today - timedelta(days=3):
        raise CheckinError("You can only answer for the last 3 days")
    if not runs_on(r, day):
        raise CheckinError("This routine does not run on that day")
    key = f"{r.id}:{day.isoformat()}"
    if key in profile.checkins:
        return CheckinResponse(streak=profile.streak, best_streak=profile.best_streak,
                               routines_done=profile.routines_done, already_answered=True)
    suffix = f":{day.isoformat()}"
    day_already_counted = any(v is True and k.endswith(suffix) for k, v in profile.checkins.items())
    profile.checkins[key] = done
    point = False
    if done:
        profile.routines_done += 1
        if not day_already_counted:
            profile.streak += 1
            point = True
        profile.best_streak = max(profile.best_streak, profile.streak)
    else:
        profile.streak = 0
    if len(profile.checkins) > KEEP:  # drop the oldest answers
        for k in sorted(profile.checkins, key=lambda k: k.rsplit(":", 1)[1])[: len(profile.checkins) - KEEP]:
            del profile.checkins[k]
    return CheckinResponse(streak=profile.streak, best_streak=profile.best_streak,
                           routines_done=profile.routines_done, point=point)
