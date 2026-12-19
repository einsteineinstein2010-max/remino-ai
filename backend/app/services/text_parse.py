"""Typed or spoken reminders without AI: "Pay EB bill next Friday", "Dentist tomorrow 5pm".

Pure Python, no network. Used when no AI key is set, and as the backup when the AI fails.
Handles: today / tonight / tomorrow / day after tomorrow, weekday names ("friday",
"next monday"), "in 3 days", "in 2 weeks", printed dates (25/11, 25 Nov, 2026-11-25),
clock times (5pm, 17:30, "at 6") and parts of the day (morning, evening, night).
It never invents a date: if no date words are found, due_at stays empty.
"""
from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Optional

from . import amounts
from .local_ocr import _TIME, _find_dates, _infer_year

_WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
_WD = r"(mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)"

# (pattern, category) - first match wins, so specific words come first.
_CATEGORY_WORDS = [
    (r"\bexam|\btest\b|\bviva\b|\binternals?\b", "exam"),
    (r"\bassignment|\brecord\b|\bproject submission|\bsubmit\b", "assignment"),
    (r"\bwarranty\b", "warranty"),
    (r"\breturn\b|\brefund\b|\bexchange\b", "return"),
    (r"\binsurance\b|\bpuc\b|\bservic(e|ing)\b|\bbike\b|\bcar\b|\bscooter\b|\btyre|\boil change", "vehicle"),
    (r"\bpassport\b|\blicen[cs]e\b|\baadhaar\b|\bpan card\b|\bcertificate\b|\bvisa\b", "document"),
    (r"\bdoctor\b|\bdentist\b|\bhospital\b|\bclinic\b|\bcheck-?up\b|\bmedicine|\btablets?\b|\bpharmacy\b", "health"),
    (r"\btrain\b|\bflight\b|\bbus ticket|\btrip\b|\bcheck-?in\b|\bhotel\b|\btravel", "travel"),
    (r"\bnetflix\b|\bspotify\b|\bprime\b|\bsubscription\b|\brecharge\b", "subscription"),
    (r"\bbill\b|\bpay\b|\brent\b|\bfees?\b|\bemi\b|\beb\b|\belectricity\b|\bgas\b|\bwater bill|\bpremium\b|\blic\b|\bloan\b|\btax\b|\btuition\b|\bmaintenance\b", "bill"),
    (r"\bbuy\b|\bgrocer|\bvegetables?\b|\bmilk\b|\brice\b", "task"),
    (r"\bbirthday\b|\bwedding\b|\bfunction\b|\bparty\b|\bmeeting\b|\bevent\b", "event"),
]

_PART_OF_DAY = {"morning": (9, 0), "afternoon": (14, 0), "evening": (18, 0), "night": (20, 0), "tonight": (20, 0), "noon": (12, 0)}

_FILLER = re.compile(
    r"\b(remind me( to)?|please|don'?t forget( to)?|i (need|have) to|i must|on|at|by|before|this|next|coming|the)\b", re.I)


def _weekday_date(word: str, today: date) -> date:
    """The coming weekday. "friday" said on a Friday means next week's Friday.
    "next friday" is read the same way (most people mean the coming one), with lower confidence."""
    target = next(i for i, w in enumerate(_WEEKDAYS) if w.startswith(word[:3].lower()))
    ahead = (target - today.weekday()) % 7 or 7
    return today + timedelta(days=ahead)


def find_when(text: str, today: date) -> tuple[Optional[date], Optional[tuple[int, int]], list[tuple[int, int]], float]:
    """-> (date, (hour, minute), spans used, confidence)."""
    low = text.lower()
    spans: list[tuple[int, int]] = []
    d: Optional[date] = None
    conf = 0.9

    m = re.search(r"\bday after tomorrow\b", low)
    if m:
        d, spans = today + timedelta(days=2), [m.span()]
    if d is None:
        m = re.search(r"\b(today|tonight|tomorrow|tmrw|tmr)\b", low)
        if m:
            d = today if m[1] in ("today", "tonight") else today + timedelta(days=1)
            spans.append(m.span())
    if d is None:
        m = re.search(r"\bin (\d{1,3}|a|one|two|three) (day|days|week|weeks|month|months)\b", low)
        if m:
            n = {"a": 1, "one": 1, "two": 2, "three": 3}.get(m[1]) or int(m[1])
            unit = m[2]
            days = n * 7 if unit.startswith("week") else n * 30 if unit.startswith("month") else n
            d = today + timedelta(days=days)
            conf = 0.8 if unit.startswith("month") else 0.9
            spans.append(m.span())
    if d is None:
        m = re.search(r"\b(next|this|coming|on)?\s*" + _WD + r"\b", low)
        if m:
            d = _weekday_date(m[2], today)
            conf = 0.8 if m[1] == "next" else 0.85   # "next friday" is ambiguous in everyday speech
            spans.append(m.span())
    if d is None:
        found = _find_dates(text, today)
        if found:
            d = found[0]["date"]
            conf = max(found[0]["conf"], 0.75)  # typed dates are clearer than OCR'd ones
            spans.append((found[0]["start"], found[0]["end"]))
    if d is None:
        m = re.search(r"(?<![\d:])(\d{1,2})[/\-.](\d{1,2})(?![/\-.\d:])", text)  # "25/11" (day first, no year)
        if m:
            day, mon = int(m[1]), int(m[2])
            try:
                d = date(_infer_year(mon, day, today), mon, day)
                conf = 0.8 if day > 12 else 0.6  # 04/05 could be read either way
                spans.append(m.span())
            except ValueError:
                pass

    if d is None:
        # "on 10th", "by the 5th": that day this month, or next month if it has passed.
        m = re.search(r"\b(?:on|by|before)?\s*(?:the\s+)?(\d{1,2})(st|nd|rd|th)\b", low)
        if m and 1 <= int(m[1]) <= 31:
            day = int(m[1])
            y, mo = today.year, today.month
            for _ in range(3):
                try:
                    cand = date(y, mo, day)
                    if cand >= today:
                        d = cand
                        break
                except ValueError:
                    pass
                y, mo = (y + 1, 1) if mo == 12 else (y, mo + 1)
            if d is not None:
                conf = 0.8
                spans.append(m.span())

    t: Optional[tuple[int, int]] = None
    for tm in _TIME.finditer(text):
        if any(s <= tm.start() < e for s, e in spans):
            continue
        if tm[1] is not None:
            h, mi, ap = int(tm[1]), int(tm[2]), (tm[3] or "").lower()
        else:
            h, mi, ap = int(tm[4]), 0, (tm[5] or "").lower()
        if ap.startswith("p") and h < 12:
            h += 12
        elif ap.startswith("a") and h == 12:
            h = 0
        if h < 24 and mi < 60:
            t = (h, mi)
            spans.append(tm.span())
            break
    if t is None:
        m = re.search(r"\bat (\d{1,2})(?!\s*[:/\-.\d])(?!\s*(?:days?|weeks?|months?))\b", low)
        if m and 1 <= int(m[1]) <= 12:
            h = int(m[1])
            if h < 8:
                h += 12  # "at 6" for a reminder almost always means 6 PM
            t = (h, 0)
            conf = min(conf, 0.75)
            spans.append(m.span())
    if t is None:
        m = re.search(r"\b(morning|afternoon|evening|night|tonight|noon)\b", low)
        if m:
            t = _PART_OF_DAY[m[1]]
            if not any(s <= m.start() < e for s, e in spans):
                spans.append(m.span())
    return d, t, spans, conf


def guess_category(text: str) -> str:
    low = text.lower()
    for pat, cat in _CATEGORY_WORDS:
        if re.search(pat, low):
            return cat
    return "task"


def _title(text: str, spans: list[tuple[int, int]]) -> str:
    out, pos = [], 0
    for s, e in sorted(spans):
        out.append(text[pos:s])
        pos = max(pos, e)
    out.append(text[pos:])
    t = " ".join(out)
    t = re.sub(r"\b[ap]\.?m\.?\b", " ", t, flags=re.I)
    t = _FILLER.sub(" ", t)
    t = re.sub(r"\s+", " ", t).strip(" \t-–—:|,.;/()[]")
    t = re.sub(r"\s+(for|of|amount|rs\.?|rupees|every month|of every month)$", "", t, flags=re.I).strip()
    if not t:
        return "Reminder"
    return t[0].upper() + t[1:]


def parse_sentence(text: str, today: Optional[date] = None) -> list[dict]:
    """One candidate per sentence/line, shaped like the AI output (see extraction.SYSTEM_PROMPT)."""
    today = today or date.today()
    pieces = [p.strip() for p in re.split(r"[\n;]+|(?<=[a-z0-9])\.\s+(?=[A-Z])", text) if p.strip()]
    out: list[dict] = []
    for piece in pieces[:10]:
        d, t, spans, conf = find_when(piece, today)
        category = guess_category(piece)
        due = None
        if d is not None:
            h, mi = t if t else (9, 0)
            due = f"{d.isoformat()}T{h:02d}:{mi:02d}:00"
            if t is None:
                conf = min(conf, 0.75)  # no time said: 9 AM is our guess, ask the user to look
        extra: dict = {}
        title_text = piece
        if amounts.is_payment(category, piece):
            # "Pay EB bill 1846 on 10th": the date words are found first, so the number left is money.
            masked = list(piece)
            for a, b in spans:
                masked[a:b] = " " * (b - a)
            amt, aspan = amounts.find_amount("".join(masked))
            if amt is not None:
                extra["amount"] = int(amt) if amt == int(amt) else amt
                spans = sorted(spans + [aspan])
        out.append(dict(
            title=_title(title_text, spans)[:80], category=category, due_at=due, date_text=None,
            label_type=None, confidence=conf if d else 0.3, source_snippet=piece[:80], extra=extra,
        ))
    return out
