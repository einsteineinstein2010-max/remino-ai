"""v0.12: WhatsApp number check (OTP) and reminders sent to WhatsApp."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import MemoryStore, new_id, now
from app.models import Profile, Reminder
from app.services import notifier, otp, whatsapp
from app.services.radar import IST

NOW = datetime(2026, 11, 20, 4, 30, tzinfo=timezone.utc)   # 10:00 IST Friday


def setup_function():
    otp.reset_for_tests()


# ------------------------------------------------------------- numbers
@pytest.mark.parametrize("raw,want", [
    ("98765 43210", "+919876543210"), ("098765-43210", "+919876543210"), ("919876543210", "+919876543210"),
    ("+91 98765 43210", "+919876543210"), ("0091 9876543210", "+919876543210"), ("+14155552671", "+14155552671"),
    ("12345", None), ("5876543210", None), ("+91 12345 67890", None),
])
def test_normalize_phone(raw, want):
    assert whatsapp.normalize_phone(raw) == want


def test_mask_hides_middle():
    assert whatsapp.mask("+919876543210") == "+91 ••••••3210"


# ----------------------------------------------------------------- otp
def test_otp_happy_path_and_single_use():
    code = otp.new_code("u", "+919876543210", NOW)
    assert len(code) == 6 and code.isdigit()
    assert otp.check("u", code, NOW + timedelta(minutes=2)) == "+919876543210"
    with pytest.raises(otp.OtpError):
        otp.check("u", code, NOW + timedelta(minutes=3))


def test_otp_wrong_tries_expiry_and_rate_limit():
    code = otp.new_code("u", "+919876543210", NOW)
    with pytest.raises(otp.OtpError, match="4 tries left"):
        otp.check("u", "000000" if code != "000000" else "111111", NOW)
    with pytest.raises(otp.OtpError, match="wait"):
        otp.new_code("u", "+919876543210", NOW + timedelta(seconds=10))
    otp.new_code("u", "+919876543210", NOW + timedelta(seconds=50))
    with pytest.raises(otp.OtpError, match="expired"):
        otp.check("u", "123456", NOW + timedelta(minutes=20))


def test_otp_hourly_limit():
    for i in range(5):
        otp.new_code("v", "+919876543210", NOW + timedelta(minutes=i))
    with pytest.raises(otp.OtpError, match="Too many"):
        otp.new_code("v", "+919876543210", NOW + timedelta(minutes=10))


# ------------------------------------------------------------ messages
def R(title, due, category="task", **kw):
    return Reminder(id=new_id(), owner="u", created_at=now(), title=title, category=category, due_at=due, **kw)


P = Profile(uid="u", phone="+919876543210", phone_verified=True)


def test_one_day_before_subscription_is_sent_once():
    netflix = R("Netflix", datetime(2026, 11, 21, 10, 0), category="subscription",
                reminder_offsets_min=[1440], extra={"amount": 199, "cycle": "monthly"})
    out = notifier.plan([netflix], P, NOW)
    assert len(out) == 1 and out[0][2] == "Netflix renews tomorrow at 10:00 am (₹199). Still using it? Cancel before then if not."
    netflix.extra["wa_sent"] = [out[0][1]]
    assert notifier.plan([netflix], P, NOW + timedelta(minutes=5)) == []


def test_trial_wording_and_old_alerts_skipped():
    trial = R("YouTube Premium", datetime(2026, 11, 22, 9, 0), category="subscription",
              reminder_offsets_min=[2880, 1440], extra={"amount": 149, "trial": True})
    out = notifier.plan([trial], P, NOW)          # 2 days before = 20 Nov 09:00 IST, within the last 90 minutes
    assert [t for _, _, t in out] == ["Your free trial of YouTube Premium ends on Sunday (22 Nov) at 9:00 am. Cancel before then if you do not want to pay (₹149)."]
    old = R("Old bill", datetime(2026, 11, 19, 9, 0), category="bill", reminder_offsets_min=[0])
    assert notifier.plan([old], P, NOW) == []     # older than the window: not sent late


def test_shared_task_goes_to_assignee_only_and_prefs_respected():
    t = R("Buy vegetables", datetime(2026, 11, 20, 10, 0), visibility="shared", family_id="f", assignee="amma", reminder_offsets_min=[0])
    assert notifier.plan([t], P, NOW) == []
    mine = R("Pay rent", datetime(2026, 11, 20, 10, 0), category="bill", reminder_offsets_min=[0])
    off = P.model_copy(update={"wa_reminders": False})
    assert notifier.plan([mine], off, NOW) == []
    assert notifier.plan([mine], P, NOW)[0][2] == "Pay rent is due now."


def test_routine_start_message():
    gym = R("Gym", datetime(2026, 11, 20, 9, 45), category="habit", recurrence="FREQ=WEEKLY;BYDAY=MO,WE,FR",
            extra={"start": "09:45", "end": "11:00", "days": ["MO", "WE", "FR"]})
    out = notifier.plan([gym], P, NOW)
    assert out[0][2] == "Time for Gym (9:45 am to 11:00 am). You've got this!"
    assert notifier.plan([gym], P.model_copy(update={"wa_routines": False}), NOW) == []


def test_run_once_demo_mode_records_and_marks_sent(monkeypatch):
    monkeypatch.setattr(whatsapp, "configured", lambda: False)
    store = MemoryStore()
    store.save_profile(Profile(uid="u", phone="+919876543210", phone_verified=True))
    store.add_reminder(R("EB bill", datetime(2026, 11, 21, 10, 0), category="bill", reminder_offsets_min=[1440], extra={"amount": 1450}))
    assert notifier.run_once(store, NOW) == 1
    assert notifier.run_once(store, NOW + timedelta(minutes=1)) == 0
    box = store.get_profile("u").wa_outbox
    assert box[0]["status"] == "demo" and box[0]["text"].startswith("EB bill is due tomorrow")


def test_template_param_cleaned():
    assert whatsapp.clean_param("a\n\nb\t   c") == "a b c"
