"""v0.13.1: every reminder alerts at its own time; dates without a time alert at 9 am, not midnight."""
from datetime import datetime, timedelta, timezone

from app.db import new_id, now
from app.models import Profile, Reminder
from app.services import notifier
from app.services.radar import IST

NOW = datetime(2026, 11, 20, 4, 30, tzinfo=timezone.utc)   # 10:00 IST Friday 20 Nov
P = Profile(uid="u", phone="+919876543210", phone_verified=True)


def R(title, due, category="task", **kw):
    return Reminder(id=new_id(), owner="u", created_at=now(), title=title, category=category, due_at=due, **kw)


def ist(at):
    return at.astimezone(IST).strftime("%d %b %H:%M")


def test_task_alerts_at_its_own_time_even_with_only_a_day_before_offset():
    # Before v0.13.1 a task saved for later today only had "1 day before", already in the past: no alert at all.
    t = R("Call the plumber", datetime(2026, 11, 20, 10, 0), reminder_offsets_min=[1440])
    assert [ist(at) for _, at in notifier.alert_times(t)] == ["19 Nov 10:00", "20 Nov 10:00"]
    assert [m for _, _, m in notifier.plan([t], P, NOW)] == ["Call the plumber is due now."]


def test_no_offsets_still_alerts_at_due_time():
    t = R("Old item", datetime(2026, 11, 20, 18, 0), reminder_offsets_min=[])
    assert [(off, ist(at)) for off, at in notifier.alert_times(t)] == [(0, "20 Nov 18:00")]


def test_date_only_alerts_at_nine_am_not_midnight():
    milk = R("Milk", datetime(2026, 11, 22, 0, 0), category="food_expiry", reminder_offsets_min=[2880, 1440])
    times = [ist(at) for _, at in notifier.alert_times(milk)]
    assert times == ["20 Nov 09:00", "21 Nov 09:00", "22 Nov 09:00"]
    out = notifier.plan([milk], P, NOW)             # 20 Nov 09:00 is within the last 90 minutes
    assert [m for _, _, m in out] == ["Milk: the label date is on Sunday (22 Nov). Check the package."]


def test_date_only_bill_due_today_says_today():
    bill = R("EB bill", datetime(2026, 11, 20, 0, 0), category="bill", reminder_offsets_min=[4320, 1440], extra={"amount": 850})
    assert [m for _, _, m in notifier.plan([bill], P, NOW)] == ["EB bill is due today. Pay ₹850."]


def test_same_alert_time_sent_once_and_short_leads_on_date_only_items():
    # 2 hours before a date-only exam is the same 9 am alert as "on the day": sent once.
    exam = R("Maths exam", datetime(2026, 11, 20, 0, 0), category="exam", reminder_offsets_min=[1440, 120, 0])
    assert len(notifier.alert_times(exam)) == 2
    assert len(notifier.plan([exam], P, NOW)) == 1


def test_sent_alert_is_not_sent_again():
    t = R("Call the plumber", datetime(2026, 11, 20, 10, 0), reminder_offsets_min=[1440])
    out = notifier.plan([t], P, NOW)
    t.extra["wa_sent"] = [out[0][1]]
    assert notifier.plan([t], P, NOW + timedelta(minutes=2)) == []
