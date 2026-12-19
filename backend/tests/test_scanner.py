"""Scanner logic: offline date parser, provider selection, fallbacks, Gemini response handling.
No network and no Tesseract needed. Run from backend/:  pytest -q tests/test_scanner.py"""
import os
import sys
import types
from datetime import date

os.environ["AI_PROVIDER"] = "auto"
os.environ["ANTHROPIC_API_KEY"] = ""
os.environ["GEMINI_API_KEY"] = ""

import pytest

from app.config import settings
from app.services import extraction, local_ocr

TODAY = date(2026, 11, 17)


# ------------------------------------------------------------ offline parser
def test_timetable_lines_become_exams():
    text = """Mid Semester Examination Timetable
Date        Subject             Time
25/11/2026  Mathematics         10:00 AM
27-11-2026  Physics             2:00 PM
Dec 1, 2026 Programming
03 December 2026   Digital Electronics"""
    out = local_ocr.parse_text(text, "timetable", TODAY)
    got = [(c["title"], c["due_at"]) for c in out]
    assert got == [
        ("Mathematics exam", "2026-11-25T10:00:00"),
        ("Physics exam", "2026-11-27T14:00:00"),
        ("Programming exam", "2026-12-01T09:00:00"),   # no time printed -> 9 AM default
        ("Digital Electronics exam", "2026-12-03T09:00:00"),
    ]
    assert all(c["category"] == "exam" and c["confidence"] < 0.8 for c in out)  # always needs review


def test_ambiguous_numeric_date_gets_low_confidence():
    c = local_ocr.parse_text("04/05/26 Maths", "timetable", TODAY)[0]
    assert c["due_at"].startswith("2026-05-04") and c["confidence"] <= 0.5


def test_month_words_inside_other_words_are_not_dates():
    assert local_ocr.parse_text("Marks 10 out of 50\nMayor 12", "timetable", TODAY) == []


def test_time_is_not_mistaken_for_a_year():
    c = local_ocr.parse_text("25 Nov 10:00 AM Chemistry", "timetable", TODAY)[0]
    assert c["due_at"] == "2026-11-25T10:00:00" and c["title"] == "Chemistry exam"


def test_year_missing_is_inferred_and_flagged():
    c = local_ocr.parse_text("5 Jan Physics", "timetable", TODAY)[0]
    assert c["due_at"].startswith("2027-01-05") and c["confidence"] <= 0.55


def test_milk_label_uses_expiry_date_not_manufacture_date():
    text = "Aavin Toned Milk\nMFG: 10/11/2026\nUSE BY: 20/11/2026"
    (c,) = local_ocr.parse_text(text, "dairy", TODAY)
    assert c["category"] == "food_expiry" and c["label_type"] == "use_by"
    assert c["due_at"].startswith("2026-11-20") and c["title"] == "Aavin Toned Milk"


def test_best_before_label_type():
    (c,) = local_ocr.parse_text("Biscuits\nBest Before 01/03/2027", "dairy", TODAY)
    assert c["label_type"] == "best_before"


def test_dairy_with_no_expiry_keyword_returns_nothing():
    assert local_ocr.parse_text("Milk\nPacked 10/11/2026", "dairy", TODAY) == []


def test_invoice_gives_purchase_date_and_months_then_end_date_is_computed():
    text = "ABC Electronics\nInvoice Date: 10/01/2026\nLaptop X1\n1 Year Warranty\nTotal Rs. 55,000"
    (raw,) = local_ocr.parse_text(text, "invoice", TODAY)
    assert raw["extra"] == {"warranty_months": 12, "purchase_date": "2026-01-10"} and raw["due_at"] is None
    cand = extraction._finalise(raw)                      # warranty end is computed in code
    assert cand.due_at.date() == date(2027, 1, 10) and cand.needs_review


def test_invoice_without_warranty_period_still_needs_the_user():
    (raw,) = local_ocr.parse_text("Invoice Date: 10/01/2026\nLaptop", "invoice", TODAY)
    cand = extraction._finalise(raw)
    assert cand.due_at is None and cand.needs_review


def test_bill_due_date_and_amount():
    text = "Electricity Bill\nAmount Payable Rs. 1,850.00\nDue Date: 18/11/2026"
    (c,) = local_ocr.parse_text(text, "bill", TODAY)
    assert c["category"] == "bill" and c["due_at"].startswith("2026-11-18") and c["extra"]["amount"] == 1850.0


def test_auto_kind_is_guessed():
    out = local_ocr.parse_text("Exam Timetable\n25/11/2026 Maths", "auto", TODAY)
    assert out and out[0]["category"] == "exam"


# --------------------------------------------------- provider selection / fallback
@pytest.fixture
def cfg(monkeypatch):
    """Reset provider settings; tests change them through monkeypatch so nothing leaks."""
    for name, value in dict(AI_PROVIDER="auto", ANTHROPIC_API_KEY="", GEMINI_API_KEY="", GEMINI_MODEL="gemini-test").items():
        monkeypatch.setattr(settings, name, value)
    monkeypatch.setattr(local_ocr, "available", lambda: False)
    return monkeypatch


def test_provider_order(cfg):
    assert extraction.active_provider() == "mock"
    cfg.setattr(local_ocr, "available", lambda: True)
    assert extraction.active_provider() == "tesseract"
    cfg.setattr(settings, "GEMINI_API_KEY", "g")
    assert extraction.active_provider() == "gemini"
    cfg.setattr(settings, "ANTHROPIC_API_KEY", "a")
    assert extraction.active_provider() == "anthropic"
    cfg.setattr(settings, "AI_PROVIDER", "gemini")          # explicit choice wins
    assert extraction.active_provider() == "gemini"


GOOD = '{"candidates":[{"title":"Maths exam","category":"exam","due_at":"2026-11-25T10:00:00","date_text":"25/11/2026","confidence":0.95,"extra":{}}]}'


def test_gemini_success_path(cfg):
    cfg.setattr(settings, "GEMINI_API_KEY", "g")
    cfg.setattr(extraction, "_gemini_generate", lambda parts, system=None, json_mode=False: GOOD)
    res = extraction.extract(b"x", "image/png", "timetable")
    assert res.provider == "gemini" and not res.mock and res.candidates[0].title == "Maths exam"
    assert res.candidates[0].needs_review is False


def test_gemini_markdown_fenced_json_is_accepted(cfg):
    cfg.setattr(settings, "GEMINI_API_KEY", "g")
    cfg.setattr(extraction, "_gemini_generate", lambda *a, **k: "```json\n" + GOOD + "\n```")
    assert len(extraction.extract(b"x", "image/png").candidates) == 1


def test_gemini_failure_without_offline_reader_gives_warning_not_crash(cfg):
    cfg.setattr(settings, "GEMINI_API_KEY", "g")

    def boom(*a, **k):
        raise extraction.AIError("Gemini error 429: quota")
    cfg.setattr(extraction, "_gemini_generate", boom)
    res = extraction.extract(b"x", "image/png")
    assert res.candidates == [] and "could not read the file" in res.warnings[0] and "429" in res.warnings[0]


def test_gemini_failure_falls_back_to_offline_reader(cfg):
    cfg.setattr(settings, "GEMINI_API_KEY", "g")
    cfg.setattr(extraction, "_gemini_generate", lambda *a, **k: (_ for _ in ()).throw(extraction.AIError("down")))
    cfg.setattr(local_ocr, "available", lambda: True)
    cfg.setattr(local_ocr, "extract_local", lambda data, mt, kind="auto": local_ocr.parse_text("25/11/2026 Maths", "timetable", TODAY))
    res = extraction.extract(b"x", "image/png", "timetable")
    assert res.provider == "tesseract" and res.candidates[0].needs_review
    assert any("offline" in w.lower() for w in res.warnings)


def test_unreadable_ai_answer_gives_warning(cfg):
    cfg.setattr(settings, "GEMINI_API_KEY", "g")
    cfg.setattr(extraction, "_gemini_generate", lambda *a, **k: "Sorry, I cannot help with that.")
    res = extraction.extract(b"x", "image/png")
    assert res.candidates == [] and "could not be understood" in res.warnings[0]


def test_offline_reader_error_is_reported(cfg):
    cfg.setattr(settings, "AI_PROVIDER", "tesseract")

    def bad(*a, **k):
        raise local_ocr.LocalOcrError("Offline mode could not open this image.")
    cfg.setattr(local_ocr, "extract_local", bad)
    res = extraction.extract(b"x", "image/png")
    assert res.candidates == [] and "could not open" in res.warnings[0]


def test_mock_when_nothing_configured(cfg):
    res = extraction.extract(b"x", "image/png", "timetable")
    assert res.mock and res.provider == "mock" and len(res.candidates) == 4


# ----------------------------------------------------- Gemini HTTP handling (stubbed)
class _Resp:
    def __init__(self, status, payload):
        self.status_code, self._p = status, payload

    def json(self):
        if isinstance(self._p, Exception):
            raise self._p
        return self._p


def _stub_httpx(monkeypatch, resp=None, exc=None):
    seen = {}

    def post(url, headers=None, json=None, timeout=None):
        seen.update(url=url, headers=headers, body=json)
        if exc:
            raise exc
        return resp

    monkeypatch.setitem(sys.modules, "httpx", types.SimpleNamespace(post=post))
    return seen


def test_gemini_request_shape_and_key_not_in_url(cfg):
    cfg.setattr(settings, "GEMINI_API_KEY", "SECRETKEY")
    seen = _stub_httpx(cfg, _Resp(200, {"candidates": [{"content": {"parts": [{"text": "OK"}]}}]}))
    out = extraction._gemini_generate([{"text": "hi"}], system="sys", json_mode=True)
    assert out == "OK"
    assert "SECRETKEY" not in seen["url"] and seen["headers"]["x-goog-api-key"] == "SECRETKEY"
    assert seen["url"].endswith("/models/gemini-test:generateContent")
    assert seen["body"]["systemInstruction"]["parts"][0]["text"] == "sys"
    assert seen["body"]["generationConfig"]["responseMimeType"] == "application/json"


@pytest.mark.parametrize("status,payload,expect", [
    (404, {"error": {"message": "models/x is not found"}}, "GEMINI_MODEL"),
    (429, {"error": {"message": "quota"}}, "Free limit"),
    (400, {"error": {"message": "API key not valid"}}, "GEMINI_API_KEY"),
    (500, ValueError("not json"), "Gemini error 500"),
])
def test_gemini_errors_are_explained(cfg, status, payload, expect):
    cfg.setattr(settings, "GEMINI_API_KEY", "k")
    _stub_httpx(cfg, _Resp(status, payload))
    with pytest.raises(extraction.AIError) as e:
        extraction._gemini_generate([{"text": "hi"}])
    assert expect in str(e.value) and "k" != str(e.value)


def test_gemini_blocked_answer_and_network_error(cfg):
    cfg.setattr(settings, "GEMINI_API_KEY", "k")
    _stub_httpx(cfg, _Resp(200, {"promptFeedback": {"blockReason": "SAFETY"}}))
    with pytest.raises(extraction.AIError, match="no answer"):
        extraction._gemini_generate([{"text": "hi"}])
    _stub_httpx(cfg, exc=OSError("offline"))
    with pytest.raises(extraction.AIError, match="Could not reach Google"):
        extraction._gemini_generate([{"text": "hi"}])


def test_check_provider(cfg):
    assert extraction.check_provider()["ok"] is False                      # nothing set up
    cfg.setattr(settings, "GEMINI_API_KEY", "k")
    cfg.setattr(extraction, "_gemini_generate", lambda *a, **k: "OK")
    r = extraction.check_provider()
    assert r["ok"] and r["provider"] == "gemini" and r["model"] == "gemini-test"
    cfg.setattr(extraction, "_gemini_generate", lambda *a, **k: (_ for _ in ()).throw(extraction.AIError("bad key")))
    assert extraction.check_provider() == {"provider": "gemini", "ok": False, "detail": "bad key"}


def test_gemini_invalid_argument_retries_plain_then_fallback_model(cfg):
    cfg.setattr(settings, "GEMINI_API_KEY", "K")
    calls = []
    ok = _Resp(200, {"candidates": [{"content": {"parts": [{"text": "OK"}]}}]})
    bad = _Resp(400, {"error": {"message": "Request contains an invalid argument."}})

    def post(url, headers=None, json=None, timeout=None):
        calls.append((url, json))
        return ok if "gemini-flash-latest" in url else bad

    cfg.setitem(sys.modules, "httpx", types.SimpleNamespace(post=post))
    assert extraction._gemini_generate([{"text": "hi"}], system="sys", json_mode=True) == "OK"
    assert len(calls) >= 3
    assert "systemInstruction" not in calls[1][1] and calls[1][1]["contents"][0]["parts"][0]["text"] == "sys"


def test_gemini_busy_waits_then_uses_other_model(cfg):
    cfg.setattr(settings, "GEMINI_API_KEY", "K")
    cfg.setattr(extraction, "BUSY_WAIT", 0)
    urls = []
    ok = _Resp(200, {"candidates": [{"content": {"parts": [{"text": "OK"}]}}]})
    busy = _Resp(503, {"error": {"message": "This model is currently experiencing high demand."}})

    def post(url, headers=None, json=None, timeout=None):
        urls.append(url)
        return ok if "flash-lite-latest" in url else busy

    cfg.setitem(sys.modules, "httpx", types.SimpleNamespace(post=post))
    assert extraction._gemini_generate([{"text": "hi"}]) == "OK"
    assert len(urls) == 4
