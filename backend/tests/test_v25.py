"""v0.25: place names for a pin, Remino AI chat, Add to reminder from a chat message."""
import asyncio
from datetime import datetime, timezone

import pytest

from app.db import MemoryStore
from app.models import Candidate, ChatText, ExtractResponse, Reminder
from app.services import ai_chat, extraction, geo, push


# ------------------------------------------------------------------ place names
NOMI = {"name": "GRG Hostel", "lat": "11.02695", "lon": "77.01688", "type": "hostel",
        "address": {"amenity": "GRG Hostel", "road": "Vilankurichi Road", "suburb": "Peelamedu", "city": "Coimbatore", "state": "Tamil Nadu"}}


def test_nominatim_answer_gives_name_and_address():
    h = geo.parse_nominatim(NOMI, 11.02691, 77.01691)
    assert h.name == "GRG Hostel" and h.address == "Vilankurichi Road, Peelamedu, Coimbatore, Tamil Nadu"
    assert h.distance_m is not None and h.distance_m < 20
    road_only = geo.parse_nominatim({"lat": "11", "lon": "77", "address": {"road": "Avanashi Road", "city": "Coimbatore"}}, 11, 77)
    assert road_only.name == "Avanashi Road" and road_only.address == "Coimbatore"
    assert geo.parse_nominatim({"error": "Unable to geocode"}, 11, 77) is None


def test_named_place_near_the_pin_beats_a_street():
    from app.models import PlaceHit
    hits = [PlaceHit(name="Avanashi Road", lat=0, lng=0, distance_m=10, kind="primary"),
            PlaceHit(name="GRG Hostel", lat=0, lng=0, distance_m=40, kind="hostel"),
            PlaceHit(name="Far Mall", lat=0, lng=0, distance_m=900, kind="mall")]
    assert geo.pick_nearest(hits).name == "GRG Hostel"
    assert geo.pick_nearest([]) is None


def test_reverse_falls_back_to_nominatim_then_reports_failure(monkeypatch):
    calls = []

    def fake(url, params):
        calls.append(url)
        if url == geo.REVERSE_URL:
            raise geo.GeoError("down")
        return NOMI
    geo._rev_cache.clear()
    monkeypatch.setattr(geo, "_get", fake)
    assert geo.reverse(11.02691, 77.01691).name == "GRG Hostel"
    assert calls == [geo.REVERSE_URL, geo.NOMINATIM_URL]
    geo.reverse(11.02691, 77.01691)
    assert len(calls) == 2, "second look-up comes from the cache"

    def down(url, params):
        raise geo.GeoError("down")
    geo._rev_cache.clear()
    monkeypatch.setattr(geo, "_get", down)
    with pytest.raises(geo.GeoError):
        geo.reverse(11.5, 77.5)


# ------------------------------------------------------------------ Remino AI
NOW = datetime(2026, 12, 11, 6, 0, tzinfo=timezone.utc)


def test_ai_adds_become_checked_candidates():
    cands = ai_chat.to_candidates([
        {"title": "Pay electricity bill", "category": "bill", "due_at": "2026-12-15T09:00:00", "amount": 1846},
        {"title": "No date", "category": "task", "due_at": None},
        {"title": "Odd category", "category": "banana", "due_at": "2026-12-16"},
        "junk",
    ])
    assert [c.title for c in cands] == ["Pay electricity bill", "Odd category"]
    assert cands[0].extra["amount"] == 1846 and cands[1].category == "task"


def test_context_lists_open_items_with_amounts():
    r = Reminder(id="1", owner="u", created_at=NOW, title="EB bill", category="bill",
                 due_at=datetime(2026, 12, 15, 9, 0), extra={"amount": 184600})
    done = Reminder(id="2", owner="u", created_at=NOW, title="Old", category="task", due_at=NOW, status="done")
    text = ai_chat.context([r, done], "Einstein Raj", NOW)
    assert "Person's name: Einstein." in text and "EB bill | bill" in text and "pay ₹1,84,600" in text and "Old" not in text


def test_text_answer_uses_ai_and_saves(monkeypatch):
    monkeypatch.setattr(ai_chat, "_call", lambda parts, system: {
        "reply": "Done! I will remind you on 15 Dec.", "add": [{"title": "Pay rent", "category": "bill", "due_at": "2026-12-15T09:00:00", "amount": 8000}]})
    saved = []
    ans = ai_chat.answer_text("remind me to pay rent 8000 on 15th", [], [], "Einstein", lambda c: saved.append(c) or c)
    assert ans.text.startswith("Done!") and saved[0].title == "Pay rent" and saved[0].extra["amount"] == 8000


def test_without_ai_it_still_chats_and_adds(monkeypatch):
    def boom(parts, system):
        raise extraction.AIError("no key")
    monkeypatch.setattr(ai_chat, "_call", boom)
    saved = []
    save = lambda c: saved.append(c) or Reminder(id="x", owner="u", created_at=NOW, title=c.title, category=c.category, due_at=c.due_at)
    assert ai_chat.answer_text("hi", [], [], "Einstein", save).text
    ans = ai_chat.answer_text("remind me to pay rent on 5 Jan at 9 am", [], [], None, save)
    assert saved and ans.added and ans.text.startswith("Added:")
    assert "date" in ai_chat.answer_text("remind me to call amma", [], [], None, save).text


def test_bill_photo_becomes_a_reminder(monkeypatch):
    bill = Candidate(title="Electricity bill", category="bill", due_at=datetime(2026, 12, 20, 9, 0), confidence=0.9, extra={"amount": 1846})
    monkeypatch.setattr(extraction, "extract", lambda data, mime, kind="auto": ExtractResponse(candidates=[bill], provider="gemini"))
    save = lambda c: Reminder(id="r", owner="u", created_at=NOW, title=c.title, category=c.category, due_at=c.due_at, extra=c.extra)
    ans = ai_chat.answer_file(b"jpg", "image/jpeg", "", [], [], None, save)
    assert ans.text.startswith("This looks like a bill.") and "₹1,846" in ans.text and len(ans.added) == 1


def test_question_about_a_photo_is_answered_not_saved(monkeypatch):
    monkeypatch.setattr(extraction, "extract", lambda *a, **k: pytest.fail("should not run the bill reader"))
    monkeypatch.setattr(ai_chat, "_call", lambda parts, system: {"reply": "It is a hibiscus flower.", "add": []})
    ans = ai_chat.answer_file(b"jpg", "image/jpeg", "what flower is this?", [], [], None, lambda c: pytest.fail("no save"))
    assert ans.text == "It is a hibiscus flower." and not ans.added


def test_model_text_that_is_not_json_is_kept():
    assert ai_chat.parse_reply('```json\n{"reply": "hi", "add": []}\n```') == {"reply": "hi", "add": []}
    assert ai_chat.parse_reply("Just words") == {"reply": "Just words", "add": []}


# ------------------------------------------------------------------ chat routes
fastapi = pytest.importorskip("fastapi")


def _setup():
    from fastapi import BackgroundTasks
    from app.routes import chat as C
    st = MemoryStore()
    fam = st.create_family("Home", "me")
    st.add_member(fam.id, "amma", "member")
    p = st.get_profile("me"); p.display_name = "Einstein"; p.push_tokens = ["ExponentPushToken[me]"]; st.save_profile(p)
    return C, st, fam, BackgroundTasks


def test_remino_ai_chat_replies_privately(monkeypatch):
    C, st, fam, BT = _setup()
    sent = []
    monkeypatch.setattr(push, "send", lambda tokens, title, body, data: sent.append((tokens, title, body, data)) or [])
    monkeypatch.setattr(ai_chat, "_call", lambda parts, system: {
        "reply": "Added your rent reminder.", "add": [{"title": "Pay rent", "category": "bill", "due_at": "2026-12-15T09:00:00", "amount": 8000}]})
    T = BT()
    C.send_text(fam.id, ChatText(text="remind me to pay rent 8000 on 15 Dec"), T, "me", st, peer="remino")
    T.run()
    msgs = C.messages(fam.id, None, "me", st, peer="remino")
    assert [m.sender for m in msgs] == ["me", "remino"]
    assert msgs[1].kind == "item" and msgs[1].item["title"] == "Pay rent" and msgs[1].text == "Added your rent reminder."
    assert [r.title for r in st.list_reminders("me")] == ["Pay rent"] and st.list_reminders("me")[0].visibility == "private"
    assert sent and sent[-1][1] == "Remino AI" and sent[-1][3]["with"] == "remino"
    # the same chat from "me" (no family) and nobody else can see it
    assert len(C.messages("me", None, "me", st, peer="remino")) == 2
    assert C.messages(fam.id, None, "amma", st, peer="remino") == []
    assert C.messages(fam.id, None, "me", st) == [], "nothing in the family chat"


def test_add_to_reminder_from_text_and_photo(monkeypatch):
    C, st, fam, BT = _setup()
    T = BT()
    t = C.send_text(fam.id, ChatText(text="EB bill 1846 due on 20 Dec"), T, "amma", st)
    monkeypatch.setattr(extraction, "extract_text", lambda text: ExtractResponse(
        candidates=[Candidate(title="EB bill", category="bill", due_at=datetime(2026, 12, 20, 9), confidence=0.9, extra={"amount": 1846})], provider="gemini"))
    out = C.extract_message(fam.id, t.id, "me", st)
    assert out.candidates[0].extra["amount"] == 1846
    assert st.list_reminders("me") == [], "nothing saved before review"

    class F:
        def __init__(s, data, ct, name): s.data, s.content_type, s.filename = data, ct, name
        async def read(s): return s.data
    photo = asyncio.run(C.send_media(fam.id, T, F(b"\xff\xd8jpg", "image/jpeg", "bill.jpg"), "image", "", 0, "", "amma", st))
    monkeypatch.setattr(extraction, "extract", lambda data, mime, kind="auto": ExtractResponse(
        candidates=[Candidate(title="Electricity bill", category="bill", due_at=datetime(2026, 12, 20, 9), confidence=0.9)], provider="gemini"))
    assert C.extract_message(fam.id, photo.id, "me", st).candidates[0].title == "Electricity bill"
    doc = asyncio.run(C.send_media(fam.id, T, F(b"PK..", "application/octet-stream", "notes.docx"), "file", "", 0, "", "amma", st))
    with pytest.raises(fastapi.HTTPException) as e:
        C.extract_message(fam.id, doc.id, "me", st)
    assert e.value.status_code == 415
