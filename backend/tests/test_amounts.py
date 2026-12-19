"""v0.23: every payment reminder carries the amount to pay."""
from datetime import date, datetime

from app.models import Reminder
from app.services import amounts, extraction, local_ocr, notifier
from app.services.text_parse import parse_sentence

T = date(2026, 12, 6)


def first(s):
    return parse_sentence(s, T)[0]


def test_typed_amounts_are_read_and_left_out_of_the_title():
    c = first("Pay EB bill 1846 on 10th")
    assert c["title"] == "Pay EB bill" and c["extra"]["amount"] == 1846 and c["due_at"].startswith("2026-12-10")
    assert first("college fees ₹25,000 next friday")["extra"]["amount"] == 25000
    assert first("pay school fees rs. 4,500 on 15/12")["extra"]["amount"] == 4500
    c = first("recharge for 299 tomorrow 5pm")
    assert c["title"] == "Recharge" and c["extra"]["amount"] == 299


def test_dates_times_and_years_are_never_money():
    assert first("Pay water bill on 10 Dec")["extra"] == {}
    assert first("Pay rent by the 5th at 6")["extra"] == {}
    assert first("Pay tax by 31 Mar 2027")["extra"] == {}
    assert first("Dentist tomorrow at 5 pm")["extra"] == {}


def test_clean_amount_and_rupees():
    assert amounts.clean_amount("Rs. 1,846/-") == 1846
    assert amounts.clean_amount("₹1,84,600.50") == 184600.5
    assert amounts.clean_amount("nil") is None and amounts.clean_amount(0) is None
    assert amounts.rupees(184600) == "₹1,84,600" and amounts.rupees(1846.5) == "₹1,846.50"


def test_photo_candidates_get_a_clean_amount():
    c = extraction._finalise(dict(title="Electricity bill", category="bill", due_at="2026-12-10", confidence=0.9,
                                  source_snippet="Net amount payable Rs.1,846.00", extra={"amount": "Rs. 1,846/-", "late_amount": "1880"}))
    assert c.extra["amount"] == 1846 and c.extra["late_amount"] == 1880
    # The reader forgot the amount but the printed words carry it.
    c = extraction._finalise(dict(title="Water bill", category="bill", due_at="2026-12-10", confidence=0.9,
                                  source_snippet="Amount due ₹ 640", extra={}))
    assert c.extra["amount"] == 640


def test_offline_bill_reader_prefers_amount_payable():
    text = "TNPDCL Electricity Bill\nUnits consumed 312\nPrevious balance Rs 0\nNet Amount Payable Rs. 1,846.00\nAmount after due date Rs. 1,880.00\nDue date: 10/12/2026"
    c = local_ocr.parse_text(text, "bill", T)[0]
    assert c["extra"]["amount"] == 1846


def test_alert_says_how_much_to_pay():
    r = Reminder(id="r", owner="u", created_at=datetime(2026, 12, 1), title="EB bill", category="bill", due_at=datetime(2026, 12, 10, 9), extra={"amount": 1846})
    msg = notifier.message_for(r, datetime(2026, 12, 10, 9), datetime(2026, 12, 9, 9))
    assert "Pay ₹1,846." in msg
    r2 = Reminder(id="r2", owner="u", created_at=datetime(2026, 12, 1), title="Pay rent", category="task", due_at=datetime(2026, 12, 10, 9), extra={"amount": 12000})
    assert "Pay ₹12,000." in notifier.message_for(r2, datetime(2026, 12, 10, 9), datetime(2026, 12, 9, 9))



def test_amount_can_be_added_later():
    import pytest
    pytest.importorskip("fastapi")
    from app.db import MemoryStore
    from app.models import ReminderPatch
    from app.routes.reminders import update_reminder
    store = MemoryStore()
    r = Reminder(id="b1", owner="u", created_at=datetime(2026, 12, 1), title="EB bill", category="bill",
                 due_at=datetime(2026, 12, 10, 9), extra={"alarm": True})
    store.add_reminder(r)
    out = update_reminder("b1", ReminderPatch(amount=1846), uid="u", store=store)
    assert out.extra == {"alarm": True, "amount": 1846}
    out = update_reminder("b1", ReminderPatch(amount=0), uid="u", store=store)
    assert out.extra == {"alarm": True}
