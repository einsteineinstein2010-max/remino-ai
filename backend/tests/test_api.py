"""Run from backend/:  pytest -q"""
import os

os.environ["DEV_AUTH"] = "true"
os.environ["STORE"] = "memory"
os.environ["ANTHROPIC_API_KEY"] = ""  # force mock extraction (tests must never call a real AI)
os.environ["GEMINI_API_KEY"] = ""
os.environ["AI_PROVIDER"] = "mock"

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.db import reset_store_for_tests
from app.main import app

client = TestClient(app)
EINSTEIN = {"Authorization": "Bearer dev:einstein"}
OTHER = {"Authorization": "Bearer dev:other"}
AMMA = {"Authorization": "Bearer dev:amma"}


@pytest.fixture(autouse=True)
def fresh():
    reset_store_for_tests()
    # routes resolve the store through get_store(), which returns the new instance


def iso(days=0, hours=0):
    return (datetime.now() + timedelta(days=days, hours=hours)).replace(microsecond=0).isoformat()


def test_requires_auth():
    assert client.get("/reminders").status_code == 401


def test_timeline_is_chronological_and_overdue_first():
    for title, d in [("Later", 9), ("Overdue", -2), ("Soon", 1)]:
        client.post("/reminders", json={"title": title, "due_at": iso(d)}, headers=EINSTEIN)
    titles = [r["title"] for r in client.get("/reminders", headers=EINSTEIN).json()]
    assert titles == ["Overdue", "Soon", "Later"]


def test_default_offsets_applied():
    r = client.post("/reminders", json={"title": "Maths", "category": "exam", "due_at": iso(10)},
                    headers=EINSTEIN).json()
    assert r["reminder_offsets_min"] == [7 * 1440, 1440, 120]


def test_scan_flow_extract_review_confirm():
    files = {"file": ("timetable.png", b"fakepng", "image/png")}
    res = client.post("/extract", files=files, data={"kind": "timetable"}, headers=EINSTEIN).json()
    assert res["mock"] is True
    assert len(res["candidates"]) == 4
    undated = [c for c in res["candidates"] if c["due_at"] is None]
    assert undated and undated[0]["needs_review"] is True      # never silently guessed

    # An undated scanned item cannot be saved.
    bad = {"items": [{"title": "X exam", "category": "exam", "source": "scan"}]}
    assert client.post("/extract/confirm", json=bad, headers=EINSTEIN).status_code == 422

    dated = [c for c in res["candidates"] if c["due_at"]]
    items = [{"title": c["title"], "category": c["category"], "due_at": c["due_at"], "source": "scan",
              "confidence": c["confidence"]} for c in dated]
    out = client.post("/extract/confirm", json={"items": items}, headers=EINSTEIN).json()
    assert len(out["created"]) == 3

    # Uploading and confirming the same timetable again is caught as duplicates.
    again = client.post("/extract/confirm", json={"items": items}, headers=EINSTEIN).json()
    assert len(again["created"]) == 0 and len(again["skipped_duplicates"]) == 3


def test_dairy_candidate_keeps_label_type():
    files = {"file": ("milk.jpg", b"x", "image/jpeg")}
    c = client.post("/extract", files=files, data={"kind": "dairy"}, headers=EINSTEIN).json()["candidates"][0]
    assert c["category"] == "food_expiry" and c["label_type"] == "use_by"


def test_invoice_warranty_date_computed_in_code():
    files = {"file": ("inv.pdf", b"x", "application/pdf")}
    c = client.post("/extract", files=files, data={"kind": "invoice"}, headers=EINSTEIN).json()["candidates"][0]
    assert c["due_at"] is not None                              # purchase date + 12 months
    assert c["needs_review"] is False or c["confidence"] <= 0.85


def test_rejects_bad_upload_type():
    files = {"file": ("x.exe", b"x", "application/octet-stream")}
    assert client.post("/extract", files=files, headers=EINSTEIN).status_code == 415


def test_radar_and_ask():
    client.post("/reminders", json={"title": "Electricity bill", "category": "bill", "due_at": iso(2)}, headers=EINSTEIN)
    client.post("/reminders", json={"title": "Far away", "category": "task", "due_at": iso(40)}, headers=EINSTEIN)
    radar = client.get("/radar", headers=EINSTEIN).json()
    assert [i["reminder"]["title"] for i in radar] == ["Electricity bill"]
    ans = client.post("/ask", json={"question": "What am I forgetting?"}, headers=EINSTEIN).json()
    assert "Electricity bill" in ans["answer"]


def test_family_sharing_and_privacy():
    fam = client.post("/family", json={"name": "Home"}, headers=EINSTEIN).json()
    client.post(f"/family/{fam['id']}/members", json={"uid": "other"}, headers=EINSTEIN)

    shared = client.post("/reminders", json={"title": "Pay rent", "category": "bill", "due_at": iso(3),
                         "visibility": "shared", "family_id": fam["id"]}, headers=EINSTEIN).json()
    client.post("/reminders", json={"title": "My private note", "due_at": iso(3)}, headers=EINSTEIN)

    seen = [r["title"] for r in client.get("/reminders", headers=OTHER).json()]
    assert seen == ["Pay rent"]                                  # private item is invisible

    # Member can complete a shared task...
    ok = client.patch(f"/reminders/{shared['id']}", json={"status": "done"}, headers=OTHER)
    assert ok.status_code == 200 and ok.json()["status"] == "done"
    # ...but cannot delete it or change sharing.
    assert client.delete(f"/reminders/{shared['id']}", headers=OTHER).status_code == 403

    # A stranger cannot share into the circle or see its tasks.
    stranger = {"Authorization": "Bearer dev:stranger"}
    r = client.post("/reminders", json={"title": "x", "visibility": "shared", "family_id": fam["id"]}, headers=stranger)
    assert r.status_code == 403
    assert client.get(f"/family/{fam['id']}/tasks", headers=stranger).status_code == 404


# ------------------------------------------------------------------ v0.3
def test_text_reminder_flow():
    res = client.post("/extract/text", json={"text": "Dentist tomorrow 5pm"}, headers=EINSTEIN).json()
    c = res["candidates"][0]
    assert c["category"] == "health" and c["due_at"].endswith("17:00:00")
    out = client.post("/extract/confirm", headers=EINSTEIN, json={"items": [
        {"title": c["title"], "category": c["category"], "due_at": c["due_at"], "source": "text"}]}).json()
    assert len(out["created"]) == 1


def test_bad_barcode_rejected_without_network():
    assert client.get("/products/12ab", headers=EINSTEIN).status_code == 422


def test_place_reminder_and_undated_list_items():
    place = {"name": "Big Bazaar", "lat": 11.0168, "lng": 76.9558}
    r = client.post("/reminders", json={"title": "Buy milk", "place": place}, headers=EINSTEIN)
    assert r.status_code == 201 and r.json()["place"]["radius_m"] == 150
    g = client.post("/reminders", json={"title": "Rice", "category": "grocery"}, headers=EINSTEIN).json()
    assert g["reminder_offsets_min"] == []


def test_assign_only_to_circle_members():
    fam = client.post("/family", json={"name": "Home"}, headers=EINSTEIN).json()
    client.post(f"/family/{fam['id']}/members", json={"uid": "amma"}, headers=EINSTEIN)
    base = {"title": "Pay EB", "category": "bill", "due_at": iso(3), "visibility": "shared", "family_id": fam["id"]}
    assert client.post("/reminders", json={**base, "assignee": "amma"}, headers=EINSTEIN).status_code == 201
    assert client.post("/reminders", json={**base, "assignee": "stranger"}, headers=EINSTEIN).status_code == 422


# ------------------------------------------------------------------ v0.4
def test_profile_routine_checkin_and_family_names():
    me = client.patch("/me", json={"display_name": "Einstein"}, headers=EINSTEIN).json()
    assert me["display_name"] == "Einstein" and me["streak"] == 0
    from datetime import date
    days = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
    today = date.today()
    r = client.post("/reminders", headers=EINSTEIN, json={
        "title": "Gym", "category": "habit", "due_at": iso(0), "recurrence": f"FREQ=WEEKLY;BYDAY={days[today.weekday()]}",
        "extra": {"start": "17:00", "end": "19:00"}}).json()
    out = client.post("/me/checkin", headers=EINSTEIN, json={"routine_id": r["id"], "date": today.isoformat(), "done": True}).json()
    assert out["streak"] == 1
    assert client.post("/me/checkin", headers=EINSTEIN, json={"routine_id": r["id"], "date": today.isoformat(), "done": True}).json()["already_answered"]
    assert client.post("/me/checkin", headers=AMMA, json={"routine_id": r["id"], "date": today.isoformat(), "done": True}).status_code == 404
    fam = client.post("/family", json={"name": "Home"}, headers=EINSTEIN).json()
    client.post(f"/family/{fam['id']}/members", json={"uid": "amma"}, headers=EINSTEIN)
    names = client.get(f"/family/{fam['id']}/profiles", headers=AMMA).json()
    assert names["einstein"]["display_name"] == "Einstein" and "streak" not in names["einstein"]
