"""v0.10: Subscription & Free Trial Tracker."""
from datetime import datetime, timezone

import pytest

from app.db import new_id, now
from app.models import Reminder
from app.services import subs
from app.services.predict import predict

NOW = datetime(2026, 11, 19, 6, 0, tzinfo=timezone.utc)


def S(title, due, status="pending", **extra):
    return Reminder(id=new_id(), owner="u", created_at=now(), title=title, category="subscription", due_at=due, status=status, extra=extra)


def test_advance_keeps_the_day_without_drift():
    d = datetime(2027, 1, 31, 9, 0)
    feb = subs.advance(d, "monthly", 31)
    assert feb == datetime(2027, 2, 28, 9, 0)
    assert subs.advance(feb, "monthly", 31) == datetime(2027, 3, 31, 9, 0)
    assert subs.advance(d, "yearly") == datetime(2028, 1, 31, 9, 0)
    assert subs.advance(d, "quarterly", 31) == datetime(2027, 4, 30, 9, 0)
    assert subs.advance(d, "weekly") == datetime(2027, 2, 7, 9, 0)


def test_summary_totals_convert_cycles():
    items = [
        S("Netflix", datetime(2026, 11, 24, 10), cycle="monthly", amount=199),
        S("Amazon Prime", datetime(2027, 3, 1, 10), cycle="yearly", amount=1499),
        S("Gym", datetime(2026, 12, 1, 10), cycle="quarterly", amount=3000),
        S("ChatGPT Plus", datetime(2026, 11, 21, 10), cycle="monthly", amount=1999, trial=True),
        S("Old plan", datetime(2026, 10, 1, 10), status="done", cycle="monthly", amount=99),
    ]
    s = subs.summary(items, NOW)
    assert s.monthly_total == round(199 + 1499 / 12 + 1000)
    assert s.yearly_total == round((199 + 1499 / 12 + 1000) * 12)
    assert (s.active, s.trials, s.trials_after, s.cancelled) == (3, 1, 1999, 1)
    assert s.due_this_week == [items[3].id, items[0].id]   # trial ends first


def test_renewed_moves_to_next_date_and_catches_up():
    r = S("Spotify", datetime(2026, 9, 30, 10), cycle="monthly", amount=119)
    ch = subs.apply_action(r, "renewed", NOW)
    assert ch["due_at"] == datetime(2026, 11, 30, 10) and ch["extra"]["day"] == 30   # skipped Oct 30 (already past)
    assert ch["extra"]["last_renewed"] == "2026-11-19"


def test_trial_keep_and_cancel():
    t = S("YouTube Premium", datetime(2026, 11, 22, 10), cycle="monthly", amount=149, trial=True)
    with pytest.raises(subs.SubError):
        subs.apply_action(t, "renewed", NOW)
    kept = subs.apply_action(t, "keep", NOW)
    assert kept["extra"]["trial"] is False and kept["extra"]["first_charge"] == "2026-11-22"
    assert kept["due_at"] == datetime(2026, 12, 22, 10)   # next decision: the renewal after the first charge
    gone = subs.apply_action(t, "cancel", NOW)
    assert gone["status"] == "done" and gone["extra"]["cancelled_on"] == "2026-11-19"
    with pytest.raises(subs.SubError):
        subs.apply_action(S("Netflix", NOW, cycle="monthly"), "keep", NOW)


def test_radar_words_trials_differently():
    out = predict([S("Disney+ Hotstar", datetime(2026, 11, 21, 10), cycle="monthly", amount=299, trial=True),
                   S("Netflix", datetime(2026, 11, 24, 10), cycle="monthly", amount=199)], NOW)
    titles = [s.title for s in out]
    assert "Your free trial of Disney+ Hotstar ends in 2 days (21 Nov)." in titles
    assert "Netflix renews in 5 days (24 Nov) for ₹199." in titles
    trial = next(s for s in out if "trial" in s.title)
    assert "charged ₹299 a month." in trial.detail
