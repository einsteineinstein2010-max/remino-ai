"""Photo of a bill or receipt -> what was spent (shop, total, date, category).

Uses the same reader as the scanner: Claude or Gemini when a key is set, the offline
Tesseract reader when installed, otherwise a clearly marked demo bill. Nothing is saved
here; the app shows what was read and the person fixes or approves it.
Never guesses: an amount or date that cannot be read is left empty.
"""
from __future__ import annotations

import base64
import re
from datetime import date, timedelta
from typing import Optional

from ..models import BUDGET_CATS, ReceiptScan
from . import extraction, local_ocr
from .budget import today_ist

PROMPT = """You read photos of shop bills, restaurant bills, fuel bills and receipts (India).
Return ONLY JSON:
{"merchant": str|null, "total": number|null, "date": "YYYY-MM-DD"|null,
 "category": "food"|"groceries"|"transport"|"shopping"|"bills"|"entertainment"|"health"|"education"|"other",
 "items": [str]}
Rules:
- total is the final amount paid (Grand Total, Net Amount, Total incl. tax), in rupees, as a number. Not the subtotal.
- date is the bill date as printed. Indian bills are day/month/year. Never invent a date; use null.
- merchant is the shop or restaurant name.
- category: food = restaurants, cafes, food delivery; groceries = supermarkets, kirana, vegetables, milk;
  transport = fuel, taxi, bus, train, parking; bills = electricity, recharge, internet, gas;
  health = pharmacy, clinic, lab; education = fees, books, stationery; entertainment = movies, games, events;
  shopping = clothes, electronics, online orders; otherwise other.
- items: up to 8 product names, without prices.
- If the photo is not a bill, return {"merchant": null, "total": null, "date": null, "category": "other", "items": []}."""

# Shop words -> spending category (offline reader and a check on the AI's answer).
KEYWORDS = {
    "groceries": r"mart|super ?market|kirana|provision|grocer|fresh|vegetable|dmart|reliance smart|more retail|aavin|dairy|milk",
    "food": r"restaurant|hotel|cafe|caf[eé]|bakery|sweets|biryani|mess|canteen|swiggy|zomato|pizza|burger|kfc|domino|tea|coffee|juice",
    "transport": r"petrol|diesel|fuel|filling station|indian oil|bharat petroleum|hpcl|uber|ola|rapido|metro|railway|irctc|bus|parking|toll",
    "health": r"pharma|medical|chemist|clinic|hospital|apollo|diagnostic|lab|dental|medplus",
    "bills": r"electricity|tneb|tangedco|recharge|airtel|jio|vodafone|bsnl|broadband|fiber|fibre|gas agency|lpg|water board",
    "education": r"college|school|tuition|fees|book ?(?:shop|store|house)|stationer|xerox|photocopy",
    "entertainment": r"cinema|theatre|theater|pvr|inox|movie|bookmyshow|gaming|amusement|park entry",
    "shopping": r"fashion|textile|silks|garment|footwear|shoe|electronics|mobiles|amazon|flipkart|myntra|trends|lifestyle|mall",
}

_TOTAL_WORDS = [  # most trusted first
    r"grand\s*total", r"net\s*(?:amount|payable|total)", r"total\s*(?:amount|payable|due)", r"amount\s*(?:paid|payable)",
    r"to\s*pay", r"bill\s*amount", r"total",
]
_AMOUNT = re.compile(r"(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)", re.I)
_DATE = re.compile(r"\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})\b|\b(\d{4})-(\d{2})-(\d{2})\b")
_SKIP_NAME = re.compile(r"gstin|gst|invoice|bill|receipt|tax|phone|ph\b|mob|tel|date|time|cash|address|www|@|\d{5,}", re.I)


def guess_category(*texts: Optional[str]) -> str:
    blob = " ".join(t for t in texts if t).lower()
    for cat, words in KEYWORDS.items():
        if re.search(words, blob):
            return cat
    return "other"


def _money(s: str) -> Optional[float]:
    try:
        v = float(s.replace(",", ""))
    except ValueError:
        return None
    return v if 0 < v < 10_000_000 else None


def _valid_day(y: int, m: int, d: int) -> Optional[str]:
    try:
        day = date(y, m, d)
    except ValueError:
        return None
    today = today_ist()
    if day > today + timedelta(days=1) or day < today - timedelta(days=400):
        return None  # a bill from the future or years ago is a misread
    return day.isoformat()


def parse_text(text: str) -> dict:
    """Offline fallback: total, date, shop and category from OCR text. Pure (tested)."""
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    total = None
    for words in _TOTAL_WORDS:
        rx = re.compile(words, re.I)
        for ln in lines:
            if rx.search(ln) and not re.search(r"sub\s*-?\s*total|total\s*(?:items|qty|quantity)", ln, re.I):
                nums = [_money(m.group(1)) for m in _AMOUNT.finditer(rx.split(ln, 1)[-1])]
                nums = [n for n in nums if n]
                if nums:
                    total = nums[-1]
                    break
        if total:
            break
    when = None
    for m in _DATE.finditer(text or ""):
        if m.group(4):
            when = _valid_day(int(m.group(4)), int(m.group(5)), int(m.group(6)))
        else:
            d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
            when = _valid_day(y + 2000 if y < 100 else y, mo, d)  # Indian bills: day/month/year
        if when:
            break
    merchant = None
    for ln in lines[:6]:
        letters = re.sub(r"[^A-Za-z ]", "", ln).strip()
        if len(letters) >= 3 and not _SKIP_NAME.search(ln):
            merchant = " ".join(letters.split()).title()[:40]
            break
    return {"merchant": merchant, "total": total, "date": when, "category": guess_category(merchant, text)}


def _result(raw: dict, provider: str, warnings: list[str]) -> ReceiptScan:
    total = raw.get("total")
    try:
        total = float(str(total).replace(",", "").replace("₹", "")) if total not in (None, "") else None
    except ValueError:
        total = None
    if total is not None and not (0 < total < 10_000_000):
        total = None
    when = raw.get("date")
    if when:
        m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", str(when))
        when = _valid_day(int(m.group(1)), int(m.group(2)), int(m.group(3))) if m else None
    merchant = (str(raw.get("merchant") or "").strip() or None)
    merchant = merchant[:40] if merchant else None
    items = [str(i).strip()[:40] for i in (raw.get("items") or []) if str(i).strip()][:8]
    cat = raw.get("category")
    if cat not in BUDGET_CATS:
        cat = guess_category(merchant, " ".join(items))
    if total is None:
        warnings.append("The total could not be read. Type the amount.")
    if not when:
        warnings.append("No date found, so today is used. Change it if needed.")
    return ReceiptScan(title=merchant, amount=total, spent_on=when, category=cat, items=items,
                       provider=provider, warnings=warnings)


def scan(data: bytes, media_type: str) -> ReceiptScan:
    provider = extraction.active_provider()
    warnings: list[str] = []
    if provider == "mock":
        return ReceiptScan(title="Annapoorna Restaurant", amount=420.0, spent_on=today_ist().isoformat(), category="food",
                           items=["Mini Tiffin", "Filter Coffee", "Ghee Roast"], provider="mock", mock=True,
                           warnings=["Demo mode: a SAMPLE bill, not read from your photo. Add a free GEMINI_API_KEY to read real bills."])
    if provider in ("anthropic", "gemini"):
        try:
            b64 = base64.standard_b64encode(data).decode()
            if provider == "anthropic":
                block_type = "document" if media_type == "application/pdf" else "image"
                text = extraction._anthropic_generate(
                    [{"type": block_type, "source": {"type": "base64", "media_type": media_type, "data": b64}},
                     {"type": "text", "text": "Read this bill."}], system=PROMPT, max_tokens=800)
            else:
                text = extraction._gemini_generate(
                    [{"inlineData": {"mimeType": media_type, "data": b64}}, {"text": "Read this bill."}],
                    system=PROMPT, json_mode=True)
            return _result(extraction._parse_json(text), provider, warnings)
        except Exception as e:  # AIError or bad JSON
            warnings.append(f"Could not read the bill with AI: {extraction._short(e, 140)}")
            if not local_ocr.available():
                return ReceiptScan(provider=provider, warnings=warnings + ["Type the amount and what it was for."])
            warnings.append("Switched to the offline reader instead.")
    try:
        text = local_ocr.pdf_text(data) if media_type == "application/pdf" else local_ocr.ocr_image(data)
    except Exception as e:
        warnings.append(f"Offline reader failed: {extraction._short(e, 140)}")
        return ReceiptScan(provider="tesseract", warnings=warnings + ["Type the amount and what it was for."])
    warnings.append("Read with the offline reader (no AI). Check the amount.")
    return _result(parse_text(text), "tesseract", warnings)
