"""Photo of a shopping list or a shop bill -> list of item names (for Groceries / In stock).

Uses the same reader as the scanner: Claude or Gemini when a key is set, the offline
Tesseract reader when installed, otherwise a clearly marked demo list. Nothing is saved
here; the app shows the items for the user to tick before adding them.
"""
from __future__ import annotations

import base64
import re
from typing import Optional

from ..models import ListItem, ListScanResponse
from . import extraction, local_ocr

PROMPT = """You read photos of handwritten or printed shopping lists and shop bills (India).
Return ONLY JSON: {"items": [{"name": str, "quantity": str|null}]}
Rules:
- One entry per product. Use the product name as written, in Title Case, without prices.
- quantity is the amount if written (e.g. "2 kg", "500 ml", "3"), else null.
- Skip shop name, address, GST, totals, discounts, dates, phone numbers, payment lines.
- Never invent items. If nothing is readable return {"items": []}."""

_UNIT = r"(?:kg|kgs|g|gm|gms|grams?|l|ltr|litre|liter|ml|pcs?|nos?|pkt|packets?|dozen|dz|bottles?|box)"
_QTY = re.compile(rf"(?<![\w.])(\d+(?:\.\d+)?)\s*{_UNIT}\b", re.I)
_SKIP = re.compile(
    r"\b(total|sub\s*total|gst|cgst|sgst|igst|tax|invoice|bill\s*no|receipt|cash|card|upi|change|"
    r"discount|saving|round|amount|qty|rate|mrp|price|phone|ph|mob|tel|thank|visit|date|time|"
    r"gstin|fssai|address|road|street|nagar|store|mart|supermarket|items?)\b", re.I)
_HEADING = re.compile(r"(shopping|grocery|groceries|to buy|list|things to buy)( list)?", re.I)
_PRICE = re.compile(r"(?:₹|rs\.?|inr)?\s*\d+[.,]\d{2}\b|(?:₹|rs\.?)\s*\d+", re.I)


def parse_lines(text: str) -> list[ListItem]:
    """Offline fallback: turn OCR text into item names. Pure function (tested)."""
    out: list[ListItem] = []
    seen: set[str] = set()
    for raw in text.splitlines():
        line = raw.strip()
        if not line or _SKIP.search(line):
            continue
        qty_m = _QTY.search(line)
        qty = qty_m.group(0).strip() if qty_m else None
        line = _PRICE.sub(" ", line)
        if qty_m:
            line = line.replace(qty_m.group(0), " ")
        line = re.sub(r"^\s*(?:\d+[.)\-:]|[-*•✓✔☐□]|\[\s?\]|x)\s*", "", line, flags=re.I)  # numbering, bullets
        line = re.sub(r"(?<![a-z])\d+(?:\.\d+)?(?![a-z])", " ", line, flags=re.I)  # loose numbers (qty columns)
        line = re.sub(r"[^A-Za-z஀-௿&' -]", " ", line)
        name = re.sub(r"\s+", " ", line).strip(" -'&")
        if len(re.sub(r"[^A-Za-z஀-௿]", "", name)) < 3 or _HEADING.fullmatch(name):
            continue
        name = name.title() if name.isupper() or name.islower() else name[0].upper() + name[1:]
        key = name.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(ListItem(name=name[:60], quantity=qty))
    return out[:40]


def _clean(raw_items: list) -> list[ListItem]:
    out, seen = [], set()
    for it in raw_items or []:
        if isinstance(it, str):
            it = {"name": it}
        if not isinstance(it, dict):
            continue
        name = str(it.get("name") or "").strip()
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        q = it.get("quantity")
        out.append(ListItem(name=name[:60], quantity=str(q).strip()[:20] if q not in (None, "") else None))
    return out[:40]


DEMO = [ListItem(name="Tomatoes", quantity="1 kg"), ListItem(name="Aavin Milk", quantity="2"),
        ListItem(name="Atta", quantity="5 kg"), ListItem(name="Eggs", quantity="12"),
        ListItem(name="Coriander Leaves", quantity=None)]


def scan(data: bytes, media_type: str) -> ListScanResponse:
    provider = extraction.active_provider()
    warnings: list[str] = []
    if provider == "mock":
        return ListScanResponse(items=DEMO, provider="mock", mock=True,
                                warnings=["Demo mode: SAMPLE items, not read from your photo. Add a free GEMINI_API_KEY to read real lists."])
    if provider in ("anthropic", "gemini"):
        try:
            b64 = base64.standard_b64encode(data).decode()
            if provider == "anthropic":
                block_type = "document" if media_type == "application/pdf" else "image"
                text = extraction._anthropic_generate(
                    [{"type": block_type, "source": {"type": "base64", "media_type": media_type, "data": b64}},
                     {"type": "text", "text": "List the items."}], system=PROMPT, max_tokens=1500)
            else:
                text = extraction._gemini_generate(
                    [{"inlineData": {"mimeType": media_type, "data": b64}}, {"text": "List the items."}],
                    system=PROMPT, json_mode=True)
            items = _clean(extraction._parse_json(text).get("items", []))
            if not items:
                warnings.append("No items found. Try a closer, brighter photo.")
            return ListScanResponse(items=items, provider=provider, warnings=warnings)
        except Exception as e:  # AIError or bad JSON
            warnings.append(f"Could not read the list with AI: {extraction._short(e, 140)}")
            if not local_ocr.available():
                return ListScanResponse(items=[], provider=provider, warnings=warnings)
            warnings.append("Switched to the offline reader instead.")
    try:
        text = local_ocr.pdf_text(data) if media_type == "application/pdf" else local_ocr.ocr_image(data)
    except Exception as e:
        warnings.append(f"Offline reader failed: {extraction._short(e, 140)}")
        return ListScanResponse(items=[], provider="tesseract", warnings=warnings)
    items = parse_lines(text)
    warnings.append("Read with the offline reader (no AI). Check the names.")
    return ListScanResponse(items=items, provider="tesseract", warnings=warnings)
