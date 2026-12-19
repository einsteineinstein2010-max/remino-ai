"""v0.9: Life Admin Score, Remino Radar predictions, demo data."""
from datetime import datetime, timedelta, timezone

from app.db import MemoryStore, new_id, now
from app.models import Reminder
from app.services import demo
from app.services.predict import _key, predict
from app.services.score import life_score

NOW = datetime(2026, 11, 19, 6, 0, tzinfo=timezone.utc)  # 11:30 IST, Thursday 19 Nov


def R(title, category, due, status="pending", **kw):
    return Reminder(id=new_id(), owner="u", created_at=now(), title=title, category=category, due_at=due, status=status, **kw)


def d(days, h=10):
    base = datetime(2026, 11, 19, h, 0)
    return base + timedelta(days=days)


# ------------------------------------------------------------------ score
def test_score_is_100_when_everything_is_done():
    s = life_score([R("Maths homework", "task", d(-3), "done"), R("EB bill", "bill", d(-5), "done"), R("Exam", "exam", d(4))], NOW)
    assert s.score == 100 and (s.tasks_done, s.tasks_total, s.bills_paid, s.bills_total) == (1, 1, 1, 1)
    assert s.pending_deadlines == 1 and not s.deductions


def test_score_explains_every_point_lost():
    items = [
        R("Maths homework", "task", d(-3), "done"), R("Buy chart", "task", d(-1)),       # 1 of 2 done, overdue
        R("EB bill", "bill", d(-2)), R("Water bill", "bill", d(-9), "done"),              # 1 unpaid
        R("Licence renewal", "document", d(20)), R("Milk", "food_expiry", d(1)),
        R("Laptop warranty", "warranty", d(10)), R("Rice", "grocery", None),             # list ignored
    ]
    s = life_score(items, NOW)
    pts = {p.label: p.points for p in s.deductions}
    assert pts == {"1 of 2 recent tasks not done": 10, "1 unpaid bill past the due date": 10, "1 overdue item": 6,
                   "1 document expiring within 30 days": 4, "2 products needing attention": 4}
    assert s.score == 100 - 34
    assert s.tips[0] == "Pay EB bill and mark it done (+10)"
    assert "not a measure of personal worth" in s.note.lower()


def test_score_never_negative():
    s = life_score([R(f"Bill {i}", "bill", d(-i - 1)) for i in range(5)] + [R(f"T{i}", "task", d(-i - 1)) for i in range(8)], NOW)
    assert s.score == 100 - 20 - 30 - 24


# ----------------------------------------------------------- predictions
def test_title_key_ignores_months_amounts_numbers():
    assert _key("Mobile recharge - Oct 2026 (Rs 299)") == "mobile recharge"
    assert _key("Mobile Recharge") == "mobile recharge"


def test_monthly_pattern_suggests_next_date():
    items = [R("Mobile recharge", "bill", datetime(2026, 9, 20, 10), "done"), R("Mobile recharge Oct", "bill", datetime(2026, 10, 21, 10), "done")]
    out = predict(items, NOW)
    p = next(s for s in out if s.kind == "pattern")
    assert p.title == "Your mobile recharge usually happens around the 20th."   # median of 20, 21 rounds to 20
    assert p.suggested.due_at == datetime(2026, 11, 20, 10) and p.suggested.title == "Mobile recharge"


def test_no_pattern_when_already_saved_or_scattered():
    saved = [R("Mobile recharge", "bill", datetime(2026, 9, 20, 10), "done"), R("Mobile recharge", "bill", datetime(2026, 10, 20, 10), "done"),
             R("Mobile recharge", "bill", datetime(2026, 11, 20, 10))]
    assert not [s for s in predict(saved, NOW) if s.kind == "pattern"]
    scattered = [R("Haircut", "task", datetime(2026, 9, 2, 10), "done"), R("Haircut", "task", datetime(2026, 10, 25, 10), "done")]
    assert not [s for s in predict(scattered, NOW) if s.kind == "pattern"]
    one = [R("Gas cylinder", "task", datetime(2026, 10, 20, 10), "done")]
    assert not predict(one, NOW)


def test_yearly_insurance_and_heads_up():
    items = [
        R("Bike insurance renewal", "vehicle", datetime(2025, 11, 29, 10), "done"),
        R("Netflix subscription", "subscription", d(5)),
        R("Physics record", "assignment", d(2)),
        R("Laptop warranty", "warranty", d(20)),
    ]
    out = predict(items, NOW)
    kinds = {s.kind: s for s in out}
    assert kinds["yearly"].suggested.due_at == datetime(2026, 11, 29, 10)
    assert kinds["renewal"].title == "Netflix subscription renews in 5 days (24 Nov)."
    assert kinds["prepare"].suggested.title == "Prepare: Physics record" and kinds["prepare"].suggested.due_at == datetime(2026, 11, 20, 18, 0)
    assert kinds["warranty"].reminder_id
    assert out[0].kind == "renewal"  # most urgent first


def test_prepare_skipped_when_study_planned():
    items = [R("Physics record", "assignment", d(2)), R("Prepare: Physics record", "task", d(1, 18))]
    assert not [s for s in predict(items, NOW) if s.kind == "prepare"]


# ------------------------------------------------------------------- demo
def test_demo_data_feeds_score_and_radar():
    store = MemoryStore()
    assert demo.seed(store, "u") == 13
    rs = store.list_reminders("u")
    kinds = {s.kind for s in predict(rs, limit=20)}
    assert {"pattern", "yearly", "renewal", "prepare", "warranty", "deadline"} <= kinds
    assert 0 < life_score(rs).score < 100
