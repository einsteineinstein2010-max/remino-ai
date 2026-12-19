"""v0.3: typed/spoken reminders, barcode lookups, food 'best before N months', Remino Memory,
Smart Location places. No network needed. Run from backend/:  pytest -q tests/test_v03.py"""
import os
from datetime import date, datetime, timezone

os.environ["AI_PROVIDER"] = "mock"

import pytest
from pydantic import ValidationError

from app.db import MemoryStore, new_id, now
from app.models import Place, Reminder, ReminderIn
from app.services import extraction, local_ocr, products, radar, text_parse

WED = date(2026, 11, 18)  # a Wednesday


def when(text):
    c = text_parse.parse_sentence(text, WED)[0]
    return c["title"], c["category"], c["due_at"]


# ------------------------------------------------------------ typed / spoken
@pytest.mark.parametrize("text,expected", [
    ("Dentist tomorrow 5pm", ("Dentist", "health", "2026-11-19T17:00:00")),
    ("Remind me to pay EB bill on Friday", ("Pay EB bill", "bill", "2026-11-20T09:00:00")),
    ("Bike insurance renewal in 3 days", ("Bike insurance renewal", "vehicle", "2026-11-21T09:00:00")),
    ("Return the shoes day after tomorrow evening", ("Return shoes", "return", "2026-11-20T18:00:00")),
    ("Maths exam 25/11 at 10:30 am", ("Maths exam", "exam", "2026-11-25T10:30:00")),
    ("Call amma tonight", ("Call amma", "task", "2026-11-18T20:00:00")),
    ("Train to Chennai on wednesday 6:15 am", ("Train to Chennai", "travel", "2026-11-25T06:15:00")),
    ("Meeting at 6", ("Meeting", "event", None)),  # a time but no day: never invent the date
])
def test_sentences(text, expected):
    assert when(text) == expected


def test_no_date_means_low_confidence_and_review():
    c = extraction._finalise(text_parse.parse_sentence("Buy a new charger", WED)[0])
    assert c.due_at is None and c.needs_review and c.confidence <= 0.4


def test_missing_time_needs_a_look():
    c = extraction._finalise(text_parse.parse_sentence("Pay rent on friday", WED)[0])
    assert c.needs_review  # 9 AM was our guess


def test_two_things_in_one_message():
    out = text_parse.parse_sentence("Pay rent tomorrow; dentist friday 4pm", WED)
    assert [o["title"] for o in out] == ["Pay rent", "Dentist"]


def test_extract_text_without_ai_uses_rules():
    res = extraction.extract_text("Doctor tomorrow 11am")
    assert res.provider == "rules" and not res.mock
    assert res.candidates[0].category == "health"


# ----------------------------------------------------------------- barcodes
def test_barcode_cleaning():
    assert products.clean_barcode(" 8901 0630-12345 ") == "8901063012345"
    with pytest.raises(products.BadBarcode):
        products.clean_barcode("12ab")


def test_open_food_facts_found():
    data = {"status": 1, "product": {"product_name": "Toned Milk", "brands": "Aavin, TN", "quantity": "500 ml",
                                      "image_front_small_url": "https://example.org/a.jpg"}}
    p = products.parse_off("8901234567890", 200, data)
    assert (p.found, p.name, p.brand, p.quantity) == (True, "Toned Milk", "Aavin", "500 ml")


def test_open_food_facts_not_found():
    assert not products.parse_off("8901234567890", 404, {"status": 0}).found
    assert not products.parse_off("8901234567890", 200, {"status": 1, "product": {}}).found


# ------------------------------------------------------- food packed + months
def test_ai_packed_date_plus_months_is_computed_in_code():
    c = extraction._finalise(dict(title="Biscuits", category="food_expiry", due_at=None, confidence=0.9,
                                  extra={"packed_date": "2026-09-30", "best_before_months": 5}))
    assert c.due_at == datetime(2027, 2, 28, 9, 0)  # month-end clamp
    assert c.label_type == "best_before" and c.confidence <= 0.8 and c.needs_review


def test_offline_reader_packed_label():
    text = "Marie Biscuits\nPKD: 10/11/2026\nBEST BEFORE 6 MONTHS FROM PACKAGING"
    raw = local_ocr.parse_text(text, "dairy", WED)[0]
    c = extraction._finalise(raw)
    assert c.due_at == datetime(2027, 5, 10, 9, 0) and c.label_type == "best_before"


def test_offline_reader_still_prefers_printed_expiry():
    text = "PKD 01/11/2026\nUSE BY 09/11/2026"
    raw = local_ocr.parse_text(text, "dairy", date(2026, 11, 2))[0]
    assert raw["due_at"].startswith("2026-11-09") and raw["label_type"] == "use_by"


# ------------------------------------------------------------ Remino Memory
def _rem(title, category="task", due=None, **kw):
    return Reminder(id=new_id(), owner="u", created_at=now(), title=title, category=category, due_at=due, **kw)


def test_memory_notes_answer_where_questions():
    rs = [_rem("Passport", "memory", extra={"note": "Blue file, top shelf"}),
          _rem("Passport renewal", "document", datetime(2027, 1, 5, 9, tzinfo=timezone.utc))]
    out = radar.ask("Where is my passport?", rs)
    assert "Blue file, top shelf" in out.answer and len(out.items) == 1


def test_topic_questions_cover_new_sections():
    rs = [_rem("Bike insurance", "vehicle", datetime(2026, 12, 1, 9, tzinfo=timezone.utc))]
    out = radar.ask("When is my bike insurance due?", rs, now=datetime(2026, 11, 18, tzinfo=timezone.utc))
    assert out.items and out.items[0].reminder.title == "Bike insurance"


def test_radar_ignores_undated_lists():
    rs = [_rem("Milk", "grocery"), _rem("Rice 5kg", "inventory")]
    assert radar.radar(rs) == []


# ------------------------------------------------------------ Smart Location
def test_place_validation_and_update_revalidates():
    with pytest.raises(ValidationError):
        Place(name="Shop", lat=200, lng=0)
    st = MemoryStore()
    r = st.add_reminder(_rem("Buy milk"))
    out = st.update_reminder(r.id, {"place": {"name": "Shop", "lat": 11.0168, "lng": 76.9558}})
    assert isinstance(out.place, Place) and out.place.radius_m == 150 and out.place.trigger == "arrive"


def test_place_only_reminder_is_allowed():
    r = ReminderIn(title="Buy milk", place=Place(name="Shop", lat=11.0, lng=76.9))
    assert r.due_at is None and r.place.name == "Shop"


def test_daily_habits_are_never_overdue():
    r = _rem("Drink water", "habit", datetime(2026, 11, 1, 8, tzinfo=timezone.utc), recurrence="FREQ=DAILY")
    assert radar.radar([r], now=datetime(2026, 11, 18, tzinfo=timezone.utc)) == []
