"""Money on payment reminders: what to pay, read from a bill photo, a sentence or the AI.

Used by the photo reader, the typed/spoken reader, the chat bot and the alert text, so every
payment reminder (bills, fees, rent, EMI, recharges, subscriptions, insurance) carries
`extra.amount` in rupees and every screen can show "To pay ₹1,846".

Never guesses: a number that could be a date, a time or a year is not taken as an amount.
"""
from __future__ import annotations

import re
from typing import Optional

PAY_CATEGORIES = {"bill", "subscription", "renewal"}
_PAY_WORDS = re.compile(
    r"\b(pay|paid|bill|fees?|rent|emi|loan|premium|insurance|recharge|due|dues|tax|installment|instalment|"
    r"subscription|renew(al)?|electricity|eb|water|gas|broadband|wifi|maintenance|tuition|amount)\b", re.I)

_CUR = r"(?:₹|rs\.?|inr|rupees?)"
_NUM = r"(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)"
# ₹1,846 / Rs. 1846.00 / INR 1846 / 1846 rupees / 1846 rs / 1846/-
_WITH_CUR = re.compile(rf"{_CUR}\s*{_NUM}|{_NUM}\s*(?:{_CUR}|/-)(?![a-z])", re.I)
_MONTHS = r"jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec"


def is_payment(category: Optional[str], title: str = "") -> bool:
    """A reminder about paying money."""
    if category in PAY_CATEGORIES:
        return True
    return bool(title and _PAY_WORDS.search(title) and re.search(r"\b(pay|fees?|rent|emi|premium|recharge|bill)\b", title, re.I))


def clean_amount(v) -> Optional[float]:
    """A number, or text like '₹1,846.00' or 'Rs. 1846/-' -> 1846.0. Anything else -> None."""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        n = float(v)
    else:
        m = re.search(_NUM, str(v).replace(" ", ""))
        if not m:
            return None
        try:
            n = float(m.group(1).replace(",", ""))
        except ValueError:
            return None
    if n <= 0 or n > 100_000_000:
        return None
    return round(n, 2)


def _bare_numbers(text: str):
    """Numbers with no currency mark that are not part of a date, time, ordinal or phone number."""
    for m in re.finditer(r"(?<![\d/.:-])(\d{1,3}(?:,\d{2,3})+|\d{2,7})(?:\.\d{1,2})?(?![\d/:-])", text):
        after = text[m.end():m.end() + 4].lower()
        before = text[max(0, m.start() - 5):m.start()].lower()
        if re.match(r"\s*(st|nd|rd|th|am|pm|a\.m|p\.m|hrs?|h\b|min|days?|weeks?|months?|years?|kg|g\b|ml|l\b|%)", after):
            continue
        if re.match(rf"\s*({_MONTHS})", after) or re.search(rf"({_MONTHS})\.?\s*$", before):
            continue
        if re.search(r"\b(at|by|in)\s*$", before):  # "at 5", "in 3"
            continue
        raw = m.group(0).replace(",", "")
        n = float(raw)
        if 2020 <= n <= 2099 and "," not in m.group(0):  # a year
            continue
        yield m, n


def find_amount(text: str, allow_bare: bool = True) -> tuple[Optional[float], Optional[tuple[int, int]]]:
    """-> (amount, span in text) for a sentence like 'Pay EB bill 1846 on 10th' or 'rent ₹12,000'.
    A number with ₹/Rs is always taken. A bare number is taken only when allow_bare and it is at
    least 10 (so '5th', '10 Dec', '5pm' and '2026' are never read as money)."""
    if not text:
        return None, None
    m = _WITH_CUR.search(text)
    if m:
        return clean_amount(m.group(1) or m.group(2)), m.span()
    if allow_bare:
        for bm, n in _bare_numbers(text):
            if n >= 10:
                return clean_amount(n), bm.span()
    return None, None


def strip_span(text: str, span: Optional[tuple[int, int]]) -> str:
    """Remove the amount words from a title: 'Pay EB bill ₹1846' -> 'Pay EB bill'."""
    if not span:
        return text
    out = (text[:span[0]] + " " + text[span[1]:])
    out = re.sub(r"\b(of|for|amount)\s*$", "", out.strip(), flags=re.I)
    return re.sub(r"\s{2,}", " ", out).strip(" ,-:")


def fill_amount(category: Optional[str], title: str, extra: dict, snippet: str = "") -> dict:
    """Make extra.amount a clean number for payment reminders. If the reader left it out but the
    printed words carry a ₹ amount, take that. Also cleans extra.late_amount."""
    extra = dict(extra or {})
    for key in ("amount", "late_amount"):
        if key in extra:
            n = clean_amount(extra.get(key))
            if n is None:
                extra.pop(key, None)
            else:
                extra[key] = int(n) if n == int(n) else n
    if "amount" not in extra and is_payment(category, title):
        n, _ = find_amount(snippet or "", allow_bare=False)
        if n is None:
            n, _ = find_amount(title or "", allow_bare=False)
        if n is not None:
            extra["amount"] = int(n) if n == int(n) else n
    return extra


def rupees(n) -> str:
    """₹1,846 with Indian grouping (₹1,23,456); paise kept only when there are some."""
    n = float(n)
    whole = int(n)
    s = str(whole)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        head = re.sub(r"(\d)(?=(\d{2})+$)", r"\1,", head)
        s = f"{head},{tail}"
    paise = round((n - whole) * 100)
    return f"₹{s}.{paise:02d}" if paise else f"₹{s}"
