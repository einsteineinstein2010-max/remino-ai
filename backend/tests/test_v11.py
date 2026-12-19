"""v0.11: food MFG vs EXP dates; Ask answers only for the asked dates, with at most 2 hints."""
from datetime import date, datetime, timedelta, timezone

from app.db import new_id, now
from app.models import Reminder
from app.services import extraction
from app.services.local_ocr import parse_text
from app.services.radar import _date_scope, ask

TODAY = date(2026, 11, 20)                                     # Friday
NOW = datetime(2026, 11, 20, 5, 30, tzinfo=timezone.utc)       # 11:00 IST


# ------------------------------------------------------------ food dates
def test_mfg_and_exp_on_one_line_takes_exp():
    out = parse_text("Aavin Curd\nMFG: 01/11/2026 EXP: 30/04/2027", kind="dairy", today=TODAY)
    assert out[0]["due_at"].startswith("2027-04-30")


def test_exp_before_mfg_on_one_line():
    out = parse_text("Bread\nEXP 25/11/2026 MFG 18/11/2026", kind="dairy", today=TODAY)
    assert out[0]["due_at"].startswith("2026-11-25")


def test_separate_lines_ignore_mfg():
    out = parse_text("Milk\nMFD 19/11/2026\nUSE BY 23/11/2026", kind="dairy", today=TODAY)
    assert out[0]["due_at"].startswith("2026-11-23") and out[0]["label_type"] == "use_by"


def test_ai_swapped_dates_are_swapped_back():
    c = extraction._finalise({"title": "Milk", "category": "food_expiry", "due_at": "2026-11-01T09:00:00",
                              "label_type": "expiry", "confidence": 0.9, "extra": {"packed_date": "2027-04-30"}})
    assert c.due_at.date() == date(2027, 4, 30) and c.extra["packed_date"] == "2026-11-01" and c.needs_review


def test_ai_mfg_as_expiry_is_cleared():
    c = extraction._finalise({"title": "Milk", "category": "food_expiry", "due_at": "2026-11-01T09:00:00",
                              "label_type": "expiry", "confidence": 0.9, "extra": {"packed_date": "2026-11-01"}})
    assert c.due_at is None and c.needs_review


# ------------------------------------------------------------------ ask
def R(title, due, status="pending", category="task", **kw):
    return Reminder(id=new_id(), owner="u", created_at=now(), title=title, category=category, due_at=due, status=status, **kw)


ITEMS = [
    R("Old homework", datetime(2026, 11, 15, 18)),                        # undone, earlier
    R("Pay EB bill", datetime(2026, 11, 18, 10), category="bill"),        # undone, earlier
    R("Buy chart paper", datetime(2026, 11, 20, 17)),                     # today
    R("Library books", datetime(2026, 11, 20, 9), status="done"),         # today, done
    R("Tamil exam", datetime(2026, 11, 21, 10), category="exam"),         # tomorrow
    R("Gym", datetime(2026, 11, 2, 17), category="habit", recurrence="FREQ=WEEKLY;BYDAY=MO,WE,FR"),
]


def test_scope_words():
    assert _date_scope("what are today's tasks", TODAY)[:2] == (TODAY, TODAY)
    assert _date_scope("tomorrow?", TODAY)[0] == date(2026, 11, 21)
    assert _date_scope("tasks on monday", TODAY)[0] == date(2026, 11, 23)
    assert _date_scope("what is on 2 dec", TODAY)[0] == date(2026, 12, 2)
    assert _date_scope("dec 2nd", TODAY)[0] == date(2026, 12, 2)
    assert _date_scope("next week", TODAY)[:2] == (date(2026, 11, 23), date(2026, 11, 29))
    assert _date_scope("where is my passport", TODAY) is None


def test_todays_tasks_show_only_today():
    r = ask("Today's tasks", ITEMS, NOW)
    titles = [i.reminder.title for i in r.items]
    assert titles == ["Library books", "Buy chart paper", "Gym"]      # no old undone items
    assert "✓ Library books" in r.answer
    assert len(r.hints) == 2
    assert r.hints[0].label == "Want to see 2 undone tasks?"
    assert r.hints[0].question == "Show my undone tasks"


def test_undone_hint_opens_undone_list():
    r = ask("Show my undone tasks", ITEMS, NOW)
    assert [i.reminder.title for i in r.items] == ["Old homework", "Pay EB bill"]
    assert all("undone" not in h.label for h in r.hints) and len(r.hints) <= 2


def test_topic_and_date_together():
    r = ask("exams tomorrow", ITEMS, NOW)
    assert [i.reminder.title for i in r.items] == ["Tamil exam"]


def test_empty_day_still_offers_hints():
    r = ask("what is due on sunday", ITEMS, NOW)
    assert r.items == [] and r.answer.startswith("Nothing due on") and 1 <= len(r.hints) <= 2
