"""v0.4: profiles (name, photo), routines on chosen weekdays, check-ins and the streak.
Run from backend/:  pytest -q tests/test_v04.py"""
import os
from datetime import date, datetime

os.environ["AI_PROVIDER"] = "mock"

import pytest
from pydantic import ValidationError

from app.db import MemoryStore, new_id, now
from app.models import Profile, ProfileUpdate, Reminder, ReminderIn
from app.services import radar
from app.services.streak import CheckinError, apply_checkin, runs_on

THU = date(2026, 11, 19)


def gym(days="MO,WE,TH", **kw):
    return Reminder(id=new_id(), owner="u", created_at=now(), title="Gym", category="habit",
                    due_at=datetime(2026, 11, 19, 17, 0), recurrence=f"FREQ=WEEKLY;BYDAY={days}",
                    extra={"start": "17:00", "end": "19:00", "days": days.split(",")}, **kw)


def test_weekly_recurrence_is_validated():
    assert ReminderIn(title="Gym", recurrence="FREQ=WEEKLY;BYDAY=SA,SU").recurrence.endswith("SA,SU")
    for bad in ["FREQ=WEEKLY;BYDAY=XX", "FREQ=WEEKLY", "FREQ=YEARLY", "FREQ=WEEKLY;BYDAY=MO,"]:
        with pytest.raises(ValidationError):
            ReminderIn(title="x", recurrence=bad)


def test_runs_on_weekdays():
    g = gym("MO,TH")
    assert runs_on(g, THU) and runs_on(g, date(2026, 11, 16)) and not runs_on(g, date(2026, 11, 18))


def test_yes_builds_streak_no_resets_it():
    p, g = Profile(uid="u"), gym()
    assert apply_checkin(p, g, date(2026, 11, 16), True, THU).streak == 1   # Monday
    assert apply_checkin(p, g, date(2026, 11, 18), True, THU).streak == 2   # Wednesday
    out = apply_checkin(p, g, THU, False, THU)
    assert (out.streak, out.best_streak, out.routines_done) == (0, 2, 2)


def test_answering_twice_counts_once():
    p, g = Profile(uid="u"), gym()
    apply_checkin(p, g, THU, True, THU)
    again = apply_checkin(p, g, THU, True, THU)
    assert again.already_answered and again.streak == 1 and p.routines_done == 1


def test_checkin_rules():
    p = Profile(uid="u")
    with pytest.raises(CheckinError):
        apply_checkin(p, gym(), date(2026, 11, 17), True, THU)          # Tuesday: not a gym day
    with pytest.raises(CheckinError):
        apply_checkin(p, gym(), date(2026, 11, 2), True, THU)           # too old
    task = Reminder(id=new_id(), owner="u", created_at=now(), title="Pay rent")
    with pytest.raises(CheckinError):
        apply_checkin(p, task, THU, True, THU)                         # not a routine


def test_routines_never_show_as_overdue():
    assert radar.radar([gym()], now=datetime(2026, 11, 25)) == []


def test_profile_update_validation():
    assert ProfileUpdate(display_name="  Einstein  ").display_name == "Einstein"
    with pytest.raises(ValidationError):
        ProfileUpdate(display_name="   ")
    with pytest.raises(ValidationError):
        ProfileUpdate(photo="https://example.org/me.jpg")
    with pytest.raises(ValidationError):
        ProfileUpdate(photo="data:image/jpeg;base64," + "A" * 210_000)
    assert ProfileUpdate(photo="data:image/jpeg;base64,/9j/4AAQSkZJRg==").photo


def test_store_profiles_default_and_save():
    st = MemoryStore()
    p = st.get_profile("u")
    assert p.streak == 0 and p.display_name is None
    p.display_name = "Einstein"
    st.save_profile(p)
    assert st.get_profile("u").display_name == "Einstein"


def test_upcitemdb_parse():
    from app.services.products import parse_upcitemdb
    p = parse_upcitemdb("8901234567890", {"items": [{"title": "Parle-G Biscuits", "brand": "Parle", "size": "800 g", "images": []}]})
    assert p and p.found and p.name == "Parle-G Biscuits" and p.brand == "Parle"
    assert parse_upcitemdb("1", {"items": []}) is None


def test_one_streak_point_per_day():
    p, gym_r, read = Profile(uid="u"), gym("MO,TU,WE,TH,FR,SA,SU"), gym("MO,TU,WE,TH,FR,SA,SU")
    first = apply_checkin(p, gym_r, THU, True, THU)
    second = apply_checkin(p, read, THU, True, THU)       # second routine, same day
    assert (first.streak, first.point) == (1, True)
    assert (second.streak, second.point, second.routines_done) == (1, False, 2)
    nxt = apply_checkin(p, gym_r, date(2026, 11, 20), True, date(2026, 11, 20))  # next day
    assert nxt.streak == 2 and nxt.point
