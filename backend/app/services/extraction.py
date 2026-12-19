"""AI document extraction.

Flow: image/PDF -> vision LLM -> strict JSON -> validated Candidate objects.
Nothing here saves anything. The mobile app shows the candidates, the user
confirms or edits them, and only then does POST /extract/confirm create reminders.

Trust rules (from the blueprint):
  * Never invent a date. If it can't be read, due_at is null and the user must fill it in.
  * Every candidate keeps its confidence and the text it was based on.
  * Food: record the printed label type (use-by / expiry / best-before); never judge safety.
  * Date arithmetic (e.g. purchase date + warranty months) is done in code, not by the LLM.
"""
from __future__ import annotations

import base64
import time
import calendar
import json
import re
from datetime import date, datetime, timedelta
from typing import Optional

from ..config import settings
from ..models import Candidate, ExtractResponse
from . import amounts, local_ocr

SYSTEM_PROMPT = """You extract dates and actions from photos and PDFs of everyday documents
(exam timetables, bills, notices, receipts/invoices, product packaging) for a reminder app.

Return ONLY a JSON object, no prose, in this exact shape:
{"candidates":[{
  "title": "short human title, e.g. 'Mathematics exam' or 'Electricity bill'",
  "category": "exam|assignment|bill|subscription|appointment|food_expiry|warranty|renewal|event|task|return|document|vehicle|health|travel|other",
  "due_at": "ISO 8601 like 2026-11-25T10:00:00, or YYYY-MM-DD if no time is printed, or null",
  "date_text": "the date exactly as printed",
  "label_type": "use_by|expiry|best_before|null",
  "confidence": 0.0-1.0,
  "source_snippet": "the few words from the document you used",
  "extra": {"amount": number|null, "late_amount": number|null, "product": str|null, "brand": str|null, "model": str|null,
            "purchase_date": "YYYY-MM-DD|null", "warranty_months": number|null,
            "packed_date": "YYYY-MM-DD|null", "best_before_months": number|null}
}]}

Rules:
- One candidate per distinct date/event. A timetable with 6 exams gives 6 candidates.
- NEVER guess or invent a date. If you cannot read it clearly, set due_at to null and confidence <= 0.4.
- Dates in India are usually DD/MM/YYYY. If a date could be read two ways (e.g. 04/05/26), pick DD/MM
  but set confidence <= 0.6.
- Blurry, cut-off or partial text lowers confidence.
- For food/dairy packaging: set category food_expiry and copy the label wording into label_type
  (use_by, expiry, or best_before). If the label type is unclear, set label_type null.
  Give ONE candidate per product: the use-by/expiry/best-before date. NEVER use the MFG/MFD/PKD
  (manufactured/packed) date as due_at. If both are printed, due_at is the EXP/USE BY/BEST BEFORE date and
  the MFG/PKD date goes in extra.packed_date. The expiry date is always LATER than the manufacture date.
  Many Indian packs print only "PKD/MFG <date>" plus "Best before N months from packaging": then set
  due_at null, label_type best_before, and put packed_date and best_before_months in extra (the app computes it).
  Put the product name and brand in extra if they are printed.
- For bills and anything to be paid (electricity/EB, water, gas, phone, broadband, rent, school or college
  fees, EMI, insurance premium, tax, recharge, subscription): extra.amount is the amount the person must pay
  NOW, in rupees, as a plain number (1846.0, not "Rs.1,846/-"). Look for "Amount payable", "Net amount
  payable", "Total amount due", "Bill amount", "Amount due", "Pay this amount", "Grand total". If a bill shows
  a smaller amount before the due date and a bigger one after it, extra.amount is the amount before the due
  date and extra.late_amount is the amount after it. Never use the units, meter reading, account number,
  previous balance alone, or a tax line as the amount. If no amount can be read clearly, set it null.
- The title of a bill names who or what it is for, e.g. "Electricity bill" or "Airtel postpaid bill".
- For invoices: give a warranty candidate. Put purchase_date and warranty_months in extra ONLY if printed.
  Leave due_at null for warranty candidates; the app computes it.
"""


def add_months(d: date, months: int) -> date:
    m = d.month - 1 + months
    y = d.year + m // 12
    m = m % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def _parse_json(text: str) -> dict:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.M).strip()
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("Model did not return JSON")
    return json.loads(text[start : end + 1])


def _finalise(raw: dict) -> Candidate:
    """Validate one raw candidate and apply deterministic rules."""
    c = Candidate.model_validate(raw)
    c.extra = amounts.fill_amount(c.category, c.title, c.extra or {}, c.source_snippet or "")
    extra = c.extra

    # Warranty expiry = purchase date + warranty period, computed in code.
    if c.category == "warranty" and c.due_at is None:
        try:
            pd, wm = extra.get("purchase_date"), extra.get("warranty_months")
            if pd and wm:
                expiry = add_months(date.fromisoformat(pd), int(wm))
                c.due_at = datetime(expiry.year, expiry.month, expiry.day, 9, 0)
                c.confidence = min(c.confidence, 0.85)  # derived, so ask the user to glance at it
        except (ValueError, TypeError):
            pass

    # Safety net: an expiry can never be on or before the manufacture/packed date. If the reader
    # swapped them, swap back; if they are the same, the expiry was not read, so ask the user.
    if c.category == "food_expiry" and c.due_at is not None and extra.get("packed_date"):
        try:
            pd = date.fromisoformat(str(extra["packed_date"]))
            due = c.due_at.date()
            if due < pd:
                c.due_at = datetime(pd.year, pd.month, pd.day, c.due_at.hour, c.due_at.minute)
                extra["packed_date"] = due.isoformat()
                c.confidence = min(c.confidence, 0.6)
            elif due == pd and not extra.get("best_before_months"):
                c.due_at = None
                c.confidence = min(c.confidence, 0.4)
        except (ValueError, TypeError):
            pass

    # Food "best before N months from packing" = packed date + N months, computed in code.
    if c.category == "food_expiry" and c.due_at is None:
        try:
            pd, bm = extra.get("packed_date"), extra.get("best_before_months")
            if pd and bm:
                end = add_months(date.fromisoformat(pd), int(bm))
                c.due_at = datetime(end.year, end.month, end.day, 9, 0)
                c.label_type = c.label_type or "best_before"
                c.confidence = min(c.confidence, 0.75)  # derived: the user must glance at it
        except (ValueError, TypeError):
            pass

    c.needs_review = (
        c.due_at is None
        or c.confidence < settings.REVIEW_THRESHOLD
        or (c.category == "food_expiry" and c.label_type is None)
    )
    return c


def _mock(kind: str) -> list[dict]:
    """Clearly-labelled demo data used only when ANTHROPIC_API_KEY is not set."""
    base = date.today() + timedelta(days=10)
    tag = "MOCK DATA - no AI key configured"
    if kind == "dairy":
        d = date.today() + timedelta(days=5)
        return [dict(title="Milk packet", category="food_expiry", due_at=f"{d}T00:00:00",
                     date_text=d.strftime("%d/%m/%Y"), label_type="use_by", confidence=0.9,
                     source_snippet=tag, extra={"product": "Milk"})]
    if kind == "invoice":
        pd = date.today() - timedelta(days=2)
        return [dict(title="Laptop warranty", category="warranty", due_at=None, date_text=str(pd),
                     confidence=0.9, source_snippet=tag,
                     extra={"product": "Laptop", "purchase_date": str(pd), "warranty_months": 12})]
    subjects = ["Mathematics", "Physics", "Programming"]
    out = [dict(title=f"{s} exam", category="exam", due_at=f"{base + timedelta(days=i * 2)}T10:00:00",
                date_text=(base + timedelta(days=i * 2)).strftime("%d/%m/%Y"), confidence=0.92,
                source_snippet=tag, extra={}) for i, s in enumerate(subjects)]
    out.append(dict(title="Digital Electronics exam", category="exam", due_at=None,
                    date_text="(smudged)", confidence=0.35, source_snippet=tag, extra={}))
    return out


class AIError(Exception):
    """A provider failed (bad key, quota, network...). The message is safe to show the user."""


def _short(msg, n: int = 220) -> str:
    return re.sub(r"\s+", " ", str(msg)).strip()[:n]


PROVIDERS = ("anthropic", "gemini", "tesseract", "mock")
_LABEL = {"anthropic": "Claude", "gemini": "Gemini", "tesseract": "Offline reader", "mock": "Demo mode"}


def active_provider() -> str:
    """Which reader is used. AI_PROVIDER forces one; otherwise the first one that is set up."""
    if settings.AI_PROVIDER in PROVIDERS:
        return settings.AI_PROVIDER
    if settings.ANTHROPIC_API_KEY:
        return "anthropic"
    if settings.GEMINI_API_KEY:
        return "gemini"
    if local_ocr.available():
        return "tesseract"
    return "mock"


# --------------------------------------------------------------- provider calls
def _anthropic_generate(content: list, system: Optional[str] = None, max_tokens: int = 3000) -> str:
    if not settings.ANTHROPIC_API_KEY:
        raise AIError("No ANTHROPIC_API_KEY is set in backend/.env.")
    try:
        import anthropic  # imported lazily so the app starts without the SDK

        client = anthropic.Anthropic(api_key=settings.ANTHROPIC_API_KEY, timeout=90)
        kwargs = dict(model=settings.ANTHROPIC_MODEL, max_tokens=max_tokens,
                      messages=[{"role": "user", "content": content}])
        if system:
            kwargs["system"] = system
        resp = client.messages.create(**kwargs)
    except Exception as e:
        raise AIError(_short(e)) from e
    return "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")


FALLBACK_MODELS = ("gemini-flash-latest", "gemini-flash-lite-latest")
BUSY_WAIT = 2  # seconds


def _is_key_error(r) -> bool:
    try:
        return "key" in (r.json().get("error", {}).get("message", "") or "").lower()
    except Exception:
        return False


def _gemini_generate(parts: list, system: Optional[str] = None, json_mode: bool = False) -> str:
    """Google Gemini via the generateContent REST call (key sent in a header, never in the URL)."""
    if not settings.GEMINI_API_KEY:
        raise AIError("No GEMINI_API_KEY is set in backend/.env.")
    try:
        import httpx
    except ImportError:
        raise AIError("The 'httpx' package is missing. Run: pip install -r requirements.txt")
    def make(plain: bool) -> dict:
        # plain = the simplest request every Gemini model accepts (used if Google says "invalid argument")
        ps = ([{"text": system}] if (plain and system) else []) + list(parts)
        body: dict = {"contents": [{"role": "user", "parts": ps}], "generationConfig": {"temperature": 0}}
        if system and not plain:
            body["systemInstruction"] = {"parts": [{"text": system}]}
        if json_mode and not plain:
            body["generationConfig"]["responseMimeType"] = "application/json"
        return body

    def call(model: str, body: dict):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        return httpx.post(url, headers={"x-goog-api-key": settings.GEMINI_API_KEY, "Content-Type": "application/json"},
                          json=body, timeout=90)

    try:
        r = call(settings.GEMINI_MODEL, make(False))
        if r.status_code == 400 and not _is_key_error(r):
            r = call(settings.GEMINI_MODEL, make(True))
        if r.status_code in (500, 503):
            # Google is busy: wait a moment and ask once more.
            time.sleep(BUSY_WAIT)
            r = call(settings.GEMINI_MODEL, make(False))
        if r.status_code in (400, 404, 429, 500, 503) and not _is_key_error(r):
            # The model is busy, retired or does not take pictures: try Google's other Flash models.
            for m in FALLBACK_MODELS:
                if m == settings.GEMINI_MODEL:
                    continue
                r2 = call(m, make(True))
                if r2.status_code == 200:
                    r = r2
                    break
    except Exception as e:
        raise AIError(f"Could not reach Google: {_short(e, 120)}") from e
    if r.status_code != 200:
        try:
            detail = r.json().get("error", {}).get("message", "")
        except Exception:
            detail = ""
        hint = ""
        if r.status_code == 404:
            hint = f" (Model '{settings.GEMINI_MODEL}' not found: set GEMINI_MODEL in backend/.env to a current Flash model.)"
        elif r.status_code == 429:
            hint = " (Free limit reached. Wait a minute and try again.)"
        elif r.status_code in (500, 503):
            detail = "Google's AI is busy right now. Wait a minute and scan again, or type the date."
        elif r.status_code in (400, 403) and "key" in detail.lower():
            hint = " (Check GEMINI_API_KEY in backend/.env.)"
        raise AIError(f"Gemini error {r.status_code}: {_short(detail, 160)}{hint}")
    try:
        data = r.json()
        parts_out = data["candidates"][0]["content"]["parts"]
        return "".join(p.get("text", "") for p in parts_out)
    except Exception:
        raise AIError("Gemini returned no answer (the picture may have been blocked). Try another picture.")


def _read_with_ai(provider: str, file_bytes: bytes, media_type: str, kind: str) -> str:
    data = base64.standard_b64encode(file_bytes).decode()
    hint = f"Document kind hint: {kind}. Today's date: {date.today()}."
    if provider == "anthropic":
        block_type = "document" if media_type == "application/pdf" else "image"
        block = {"type": block_type, "source": {"type": "base64", "media_type": media_type, "data": data}}
        return _anthropic_generate([block, {"type": "text", "text": hint}], system=SYSTEM_PROMPT)
    parts = [{"inlineData": {"mimeType": media_type, "data": data}}, {"text": hint}]
    return _gemini_generate(parts, system=SYSTEM_PROMPT, json_mode=True)


def check_provider() -> dict:
    """Tiny test call used by GET /ai/check so a person can see whether their key works."""
    provider = active_provider()
    if provider == "mock":
        return {"provider": "mock", "ok": False,
                "detail": "No AI is set up yet. Add GEMINI_API_KEY (free) or ANTHROPIC_API_KEY to backend/.env, or install Tesseract."}
    if provider == "tesseract":
        try:
            return {"provider": provider, "ok": True, "detail": f"Tesseract {local_ocr.version()} found."}
        except Exception as e:
            return {"provider": provider, "ok": False, "detail": _short(e)}
    try:
        prompt = "Reply with the single word OK."
        if provider == "anthropic":
            reply = _anthropic_generate([{"type": "text", "text": prompt}], max_tokens=10)
            model = settings.ANTHROPIC_MODEL
        else:
            reply = _gemini_generate([{"text": prompt}])
            model = settings.GEMINI_MODEL
        return {"provider": provider, "model": model, "ok": True, "detail": f"Reply: {_short(reply, 40)}"}
    except AIError as e:
        return {"provider": provider, "ok": False, "detail": str(e)}


TEXT_PROMPT = """You turn a typed or spoken sentence into reminders for a reminder app used in India.

Return ONLY a JSON object in this exact shape:
{"candidates":[{"title": "short title, e.g. 'Pay EB bill'",
  "category": "task|exam|assignment|bill|subscription|appointment|warranty|renewal|event|return|document|vehicle|health|travel|other",
  "due_at": "ISO 8601 like 2026-11-25T17:00:00, or null", "date_text": "the date words used",
  "label_type": null, "confidence": 0.0-1.0, "source_snippet": "the words you used", "extra": {"amount": number|null}}]}

Rules:
- One candidate per separate thing to remember.
- Resolve relative dates ("tomorrow", "next Friday", "in 3 days") from today's date given below.
- If a time is not said, use 09:00 and set confidence <= 0.75. "Evening" = 18:00, "night" = 20:00.
- If no date or day is said at all, set due_at null and confidence <= 0.4. Never invent a date.
- Keep the title in the user's language (English or Tamil); drop filler like "remind me to".
- Money: if the sentence says how much to pay ("pay EB bill 1846", "rent 12000", "fees ₹25,000", "recharge
  for 299"), put that number in extra.amount (rupees, plain number) and leave it out of the title.
  A date ("10th", "10 Dec"), a time ("5pm") or a year is never an amount. No amount said: extra.amount null.
"""


def _text_with_ai(provider: str, text: str) -> str:
    today = date.today()
    msg = f"Today is {today.strftime('%A')} {today.isoformat()}.\nSentence: {text}"
    if provider == "anthropic":
        return _anthropic_generate([{"type": "text", "text": msg}], system=TEXT_PROMPT, max_tokens=1500)
    return _gemini_generate([{"text": msg}], system=TEXT_PROMPT, json_mode=True)


def extract_text(text: str) -> ExtractResponse:
    """Typed/spoken reminder -> candidates. Works without AI (rule-based reader) too."""
    from . import text_parse

    provider = active_provider()
    warnings: list[str] = []
    raws: Optional[list[dict]] = None
    used = provider
    if provider in ("anthropic", "gemini"):
        try:
            raws = _parse_json(_text_with_ai(provider, text)).get("candidates", [])
        except AIError as e:
            warnings.append(f"{_LABEL[provider]} could not read that: {e}. Used the simple reader instead.")
        except Exception:
            warnings.append("The AI answer could not be understood. Used the simple reader instead.")
    if raws is None:
        raws = text_parse.parse_sentence(text)
        used = "rules"
    candidates: list[Candidate] = []
    for raw in raws:
        try:
            candidates.append(_finalise(raw))
        except Exception:
            warnings.append("One item could not be understood and was skipped.")
    if candidates and all(c.due_at is None for c in candidates):
        warnings.append("No date or day was found. Add one before saving, e.g. 'tomorrow 5pm'.")
    return ExtractResponse(candidates=candidates, provider=used, mock=False, warnings=warnings)


# ------------------------------------------------------------------- main entry
def _empty(provider: str, warnings: list[str]) -> ExtractResponse:
    return ExtractResponse(candidates=[], provider=provider, mock=False, warnings=warnings)


def extract(file_bytes: bytes, media_type: str, kind: str = "auto") -> ExtractResponse:
    provider = active_provider()
    warnings: list[str] = []

    if provider == "mock":
        return ExtractResponse(
            candidates=[_finalise(r) for r in _mock(kind)], mock=True, provider="mock",
            warnings=["Demo mode: showing SAMPLE results, not read from your file. Add a free GEMINI_API_KEY to read real pictures."],
        )

    raws: Optional[list[dict]] = None

    if provider in ("anthropic", "gemini"):
        try:
            text = _read_with_ai(provider, file_bytes, media_type, kind)
            try:
                raws = _parse_json(text).get("candidates", [])
            except Exception:
                warnings.append("The AI answer could not be understood. Try a clearer photo.")
                return _empty(provider, warnings)
        except AIError as e:
            warnings.append(f"{_LABEL[provider]} could not read the file: {e}")
            if local_ocr.available():
                warnings.append("Switched to the offline reader instead.")
                provider = "tesseract"
            else:
                return _empty(provider, warnings)

    if provider == "tesseract":
        try:
            raws = local_ocr.extract_local(file_bytes, media_type, kind)
        except local_ocr.LocalOcrError as e:
            warnings.append(str(e))
            return _empty(provider, warnings)
        except Exception as e:
            warnings.append(f"Offline reader failed: {_short(e, 150)}")
            return _empty(provider, warnings)
        warnings.append("Read with the offline reader (no AI). Check every date and title carefully.")

    candidates: list[Candidate] = []
    for raw in raws or []:
        try:
            candidates.append(_finalise(raw))
        except Exception:
            warnings.append("One item could not be understood and was skipped.")
    if not candidates and not any("could not" in w for w in warnings):
        warnings.append("No dates were found in this document.")
    return ExtractResponse(candidates=candidates, provider=provider, mock=False, warnings=warnings)
