"""Offline backup scanner: Tesseract OCR + rule-based date reading.

No API key and no internet needed. It is much less clever than an AI model:
it finds dates, times and nearby words, but cannot understand context, so every
result is given LOW confidence and the app forces the user to check each one.

Needs (see requirements-offline.txt): Tesseract installed on the computer,
`pip install pytesseract pillow` (and `pypdf` for text PDFs).
`parse_text` is pure Python so it can be tested without Tesseract.
"""
from __future__ import annotations

import io
import os
import re
import shutil
from datetime import date, timedelta
from typing import Optional

from ..config import settings


class LocalOcrError(Exception):
    """Offline reading failed. The message is safe to show the user."""


_WIN_DEFAULT = r"C:\Program Files\Tesseract-OCR\tesseract.exe"


# ---------------------------------------------------------------- OCR plumbing
def _setup():
    import pytesseract

    cmd = settings.TESSERACT_CMD or shutil.which("tesseract") or (_WIN_DEFAULT if os.path.exists(_WIN_DEFAULT) else "")
    if cmd:
        pytesseract.pytesseract.tesseract_cmd = cmd
    return pytesseract


def available() -> bool:
    """True when pytesseract, Pillow and the Tesseract program are all present."""
    try:
        pt = _setup()
        import PIL  # noqa: F401

        pt.get_tesseract_version()
        return True
    except Exception:
        return False


def version() -> str:
    return str(_setup().get_tesseract_version())


def ocr_image(data: bytes) -> str:
    pt = _setup()
    from PIL import Image, ImageOps

    try:
        img = Image.open(io.BytesIO(data))
        img = ImageOps.exif_transpose(img).convert("L")
    except Exception:
        raise LocalOcrError("Offline mode could not open this image. Use a JPG or PNG picture.")
    if img.width > 3000:                       # huge phone photos are slow and no more accurate
        img = img.resize((3000, int(img.height * 3000 / img.width)))
    elif img.width < 1600:                     # small/screenshot text reads better enlarged
        img = img.resize((1600, int(img.height * 1600 / img.width)))
    img = ImageOps.autocontrast(img)
    langs = "eng"
    try:
        if "tam" in pt.get_languages(config=""):
            langs = "eng+tam"
    except Exception:
        pass
    try:
        return pt.image_to_string(img, lang=langs, config="--psm 6")
    except Exception as e:
        raise LocalOcrError(f"Tesseract failed: {str(e)[:150]}")


def pdf_text(data: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError:
        raise LocalOcrError("Offline mode reads pictures. For PDFs, run: pip install pypdf (text PDFs only).")
    try:
        reader = PdfReader(io.BytesIO(data))
        text = "\n".join((p.extract_text() or "") for p in reader.pages[:10])
    except Exception:
        raise LocalOcrError("Could not read this PDF.")
    if not text.strip():
        raise LocalOcrError("This PDF has no readable text (it may be a scan). Take a photo of it instead.")
    return text


def extract_local(data: bytes, media_type: str, kind: str = "auto") -> list[dict]:
    text = pdf_text(data) if media_type == "application/pdf" else ocr_image(data)
    return parse_text(text, kind)


# ----------------------------------------------------------------- date reading
_MONTH_WORD = (r"(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|"
               r"september|sept|sep|october|oct|november|nov|december|dec)\b")
_MON = {m: i + 1 for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}

_NUM = re.compile(r"(?<!\d)(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})(?![\d:])")
_ISO = re.compile(r"(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)")
_DMY_TXT = re.compile(r"(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*" + _MONTH_WORD + r"(?:[\s\-/.,]*(\d{4}|\d{2}))?(?![\d:])", re.I)
_MDY_TXT = re.compile(r"\b" + _MONTH_WORD + r"[\s\-/.,]*(\d{1,2})(?:st|nd|rd|th)?(?![\d:])(?:[\s,]+(\d{4}))?", re.I)
_TIME = re.compile(r"(?<!\d)(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?|(?<!\d)(\d{1,2})\s*([ap]\.?m\.?)(?![a-z])", re.I)


def _infer_year(month: int, day: int, today: date) -> int:
    for y in (today.year, today.year + 1):
        try:
            if date(y, month, day) >= today - timedelta(days=30):
                return y
        except ValueError:
            continue
    return today.year


def _find_dates(line: str, today: date) -> list[dict]:
    """All dates in a line: {start, end, date, conf, text}. Day-first (Indian) order assumed."""
    found: list[dict] = []

    for m in _ISO.finditer(line):
        try:
            found.append(dict(start=m.start(), end=m.end(), date=date(int(m[1]), int(m[2]), int(m[3])), conf=0.7))
        except ValueError:
            pass

    for m in _NUM.finditer(line):
        d, mo, y = int(m[1]), int(m[2]), int(m[3])
        y = y + 2000 if y < 100 else y
        conf = 0.65
        try:
            dt = date(y, mo, d)
            if d <= 12 and mo <= 12 and d != mo:
                conf = 0.5                      # could be read month-first
        except ValueError:
            try:
                dt, conf = date(y, d, mo), 0.5  # impossible day-first; try month-first
            except ValueError:
                continue
        found.append(dict(start=m.start(), end=m.end(), date=dt, conf=conf))

    for m in _DMY_TXT.finditer(line):
        mo = _MON[m[2].lower()[:3]]
        d = int(m[1])
        conf = 0.65
        if m[3]:
            y = int(m[3])
            y = y + 2000 if y < 100 else y
        else:
            y, conf = _infer_year(mo, d, today), 0.55
        try:
            found.append(dict(start=m.start(), end=m.end(), date=date(y, mo, d), conf=conf))
        except ValueError:
            pass

    for m in _MDY_TXT.finditer(line):
        mo = _MON[m[1].lower()[:3]]
        d = int(m[2])
        conf = 0.65
        if m[3]:
            y = int(m[3])
        else:
            y, conf = _infer_year(mo, d, today), 0.55
        try:
            found.append(dict(start=m.start(), end=m.end(), date=date(y, mo, d), conf=conf))
        except ValueError:
            pass

    # Drop overlapping matches (e.g. "1 Dec 2026" matched two ways): keep the earliest/longest.
    found.sort(key=lambda f: (f["start"], -(f["end"] - f["start"])))
    kept: list[dict] = []
    for f in found:
        if kept and f["start"] < kept[-1]["end"]:
            continue
        f["text"] = line[f["start"]:f["end"]].strip()
        kept.append(f)
    return kept


def _find_time(text: str) -> Optional[tuple[int, int, tuple[int, int]]]:
    """First clock time in text -> (hour, minute, (start, end)), or None."""
    for m in _TIME.finditer(text):
        if m[1] is not None:
            h, mi, ap = int(m[1]), int(m[2]), (m[3] or "").lower()
        else:
            h, mi, ap = int(m[4]), 0, (m[5] or "").lower()
        if ap.startswith("p") and h < 12:
            h += 12
        elif ap.startswith("a") and h == 12:
            h = 0
        if h < 24 and mi < 60:
            return h, mi, m.span()
    return None


def _clean_title(line: str, spans: list[tuple[int, int]]) -> Optional[str]:
    """The line with its date/time pieces cut out, tidied. None if no real words remain."""
    out, pos = [], 0
    for s, e in sorted(spans):
        out.append(line[pos:s])
        pos = e
    out.append(line[pos:])
    t = re.sub(r"\b[ap]\.?m\.?\b", " ", " ".join(out), flags=re.I)
    t = re.sub(r"\s+", " ", t)
    t = t.strip(" \t-–—:|,.;/()[]")
    return t if len(re.findall(r"[A-Za-z\u0B80-\u0BFF]", t)) >= 2 else None


_DEFAULT_TITLE = {"exam": "Exam", "bill": "Bill due", "food_expiry": "Food item", "warranty": "Warranty", "event": "Event"}


def _guess_kind(text: str) -> str:
    t = text.lower()
    if re.search(r"\bwarrant|\binvoice\b|\btax invoice\b|\bgst\b", t):
        return "invoice"
    if re.search(r"\buse[- ]?by\b|\bbest[- ]?before\b|\bexp(iry|ires|\.)?\b|\bmfg\b|\bpkd\b", t):
        return "dairy"
    if re.search(r"\bexam|\btime ?table\b|\bsemester\b|\bsyllabus\b", t):
        return "timetable"
    if re.search(r"\bbill\b|\bamount\b|\bdue date\b|\bpayable\b", t):
        return "bill"
    return "notice"


def _iso(d: date, time: Optional[tuple[int, int]]) -> str:
    h, mi = time if time else (9, 0)           # no time printed -> 9 AM (user can edit)
    return f"{d.isoformat()}T{h:02d}:{mi:02d}:00"


def _cand(title, category, d, time, conf, text, line, **extra) -> dict:
    return dict(title=title, category=category, due_at=_iso(d, time), date_text=text, label_type=extra.pop("label_type", None),
                confidence=conf, source_snippet=line.strip()[:80], extra=extra)


def parse_text(text: str, kind: str = "auto", today: Optional[date] = None) -> list[dict]:
    """Turn OCR text into candidate dicts shaped like the AI output (see extraction.SYSTEM_PROMPT)."""
    today = today or date.today()
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines()]
    lines = [ln for ln in lines if ln]
    if kind == "auto":
        kind = _guess_kind(text)

    if kind == "dairy":
        return _parse_food(lines, today)
    if kind == "invoice":
        return _parse_invoice(lines, today)
    if kind == "bill":
        out = _parse_bill(lines, today)
        if out:
            return out

    category = {"timetable": "exam", "bill": "bill"}.get(kind, "event")
    out: list[dict] = []
    seen: set = set()
    for i, line in enumerate(lines):
        dates = _find_dates(line, today)
        if not dates:
            continue
        first = dates[0]
        rest = line[:first["start"]] + " " + line[first["end"]:]
        t = _find_time(rest)
        spans = [(first["start"], first["end"])]
        if t:
            # time position is relative to `rest`; recompute against the original line for cutting
            tm = _TIME.search(line[first["end"]:]) or _TIME.search(line[:first["start"]])
            if tm:
                base = first["end"] if _TIME.search(line[first["end"]:]) else 0
                spans.append((base + tm.start(), base + tm.end()))
        title = _clean_title(line, spans)
        if title is None and i > 0 and not _find_dates(lines[i - 1], today):
            prev = _clean_title(lines[i - 1], [])
            title = prev if prev and len(prev) <= 60 else None
        title = title or _DEFAULT_TITLE.get(category, "Event")
        if category == "exam" and not re.search(r"exam|test", title, re.I):
            title += " exam"
        key = (title.lower(), first["date"])
        if key in seen:
            continue
        seen.add(key)
        out.append(_cand(title, category, first["date"], (t[0], t[1]) if t else None, first["conf"], first["text"], line))
        if len(out) >= 40:
            break
    return out


def _parse_food(lines: list[str], today: date) -> list[dict]:
    """Pick the expiry-type date, ignoring manufacture/packed dates. Records what the label says."""
    best = None
    for line in lines:
        low = line.lower()
        if re.search(r"\b(mfg|mfd|manufactur\w*|pkd|packed|packing)\b", low) and not re.search(r"use[- ]?by|best[- ]?before|exp", low):
            continue
        dates = _find_dates(line, today)
        if not dates:
            continue
        kw = None
        for name, pat in (("use_by", r"use[- ]?by"), ("best_before", r"best[- ]?before|\bbb\b"), ("expiry", r"\bexp")):
            km = re.search(pat, low)
            if km:
                kw = (name, km)
                break
        if not kw:
            continue
        label, km = kw
        # "MFG 01/11/26 EXP 30/04/27" on one line: the expiry is the date AFTER the expiry word,
        # never the one after MFG/PKD.
        after = [x for x in dates if x["start"] >= km.end()]
        mfg = re.search(r"\b(mfg|mfd|manufactur\w*|pkd|packed|packing)\b", low)
        if mfg and mfg.start() > km.start():  # "EXP 30/04/27 MFG 01/11/26": expiry date sits before MFG
            after = [x for x in after if x["start"] < mfg.start()] or after
        d = after[0] if after else dates[-1]
        if best is None or d["date"] > best[0]["date"]:
            best = (d, label, line)
    if not best:
        return _parse_food_packed(lines, today)
    d, label, line = best
    product = next((ln for ln in lines if len(re.findall(r"[A-Za-z]", ln)) >= 3 and not _find_dates(ln, today)
                    and len(ln) <= 40 and not re.search(r"mfg|pkd|exp|use|best|batch|price|mrp", ln, re.I)), None)
    return [_cand(product or "Food item", "food_expiry", d["date"], None, min(d["conf"], 0.6), d["text"], line,
                  label_type=label, product=product)]


def _parse_food_packed(lines: list[str], today: date) -> list[dict]:
    """Common Indian label: 'PKD 10/11/2026' + 'Best before 6 months from packaging'.
    Returns packed date + months; the end date is computed later in code (extraction._finalise)."""
    blob = " ".join(lines)
    m = re.search(r"best\s*before\s*(?:use\s*)?(?:within\s*)?(\d{1,2})\s*(month|mon|day|year)s?", blob, re.I)
    if not m:
        return []
    n, unit = int(m[1]), m[2].lower()
    months = n * 12 if unit.startswith("y") else n if unit.startswith("mon") else None
    for line in lines:
        if re.search(r"\b(pkd|packed|packing|mfg|mfd|manufactur\w*)\b", line, re.I):
            ds = _find_dates(line, today)
            if not ds:
                continue
            d = ds[0]
            if months is None:  # "best before 90 days": simple day arithmetic
                end = d["date"] + timedelta(days=n)
                return [_cand("Food item", "food_expiry", end, None, min(d["conf"], 0.55), d["text"], line,
                              label_type="best_before")]
            return [dict(title="Food item", category="food_expiry", due_at=None, date_text=d["text"],
                         label_type="best_before", confidence=min(d["conf"], 0.55), source_snippet=line.strip()[:80],
                         extra={"packed_date": d["date"].isoformat(), "best_before_months": months})]
    return []


def _parse_invoice(lines: list[str], today: date) -> list[dict]:
    """Purchase date + warranty period. The warranty END date is computed later, in code."""
    purchase = None
    for line in lines:
        ds = _find_dates(line, today)
        if ds and re.search(r"date|dated|purchase|bought|invoice", line, re.I):
            purchase = (ds[0], line)
            break
    if purchase is None:
        for line in lines:
            ds = _find_dates(line, today)
            if ds:
                purchase = (ds[0], line)
                break
    blob = " ".join(lines)
    months = None
    m = (re.search(r"(\d{1,2})\s*(year|yr|month|mo)s?\.?\s*(?:of\s*)?(?:limited\s*)?(?:warranty|guarantee)", blob, re.I)
         or re.search(r"(?:warranty|guarantee)\s*(?:period)?\s*[:\-]?\s*(\d{1,2})\s*(year|yr|month|mo)", blob, re.I))
    if m:
        n = int(m[1])
        months = n * 12 if m[2].lower().startswith("y") else n
    if purchase is None and months is None:
        return []
    extra = {"warranty_months": months}
    if purchase:
        extra["purchase_date"] = purchase[0]["date"].isoformat()
    return [dict(title="Warranty", category="warranty", due_at=None, date_text=purchase[0]["text"] if purchase else None,
                 label_type=None, confidence=min(purchase[0]["conf"], 0.6) if purchase else 0.4,
                 source_snippet=(purchase[1] if purchase else lines[0]).strip()[:80], extra=extra)]


def _parse_bill(lines: list[str], today: date) -> list[dict]:
    from .amounts import find_amount
    amount = None
    # Best first: "net amount payable" / "amount payable" / "total amount due", then any amount/total line.
    for pat in (r"net\s*(amount\s*)?payable|amount\s*payable|total\s*amount\s*due|amount\s*due|bill\s*amount|pay\s*this",
                r"amount|total|payable|due|pay"):
        for line in lines:
            if re.search(pat, line, re.I) and not re.search(r"after\s*(the\s*)?due|late|units?|reading|a/?c|account|consumer", line, re.I):
                n, _ = find_amount(line, allow_bare=not _find_dates(line, today))
                if n is not None:
                    amount = n
                    break
        if amount is not None:
            break
    for line in lines:
        ds = _find_dates(line, today)
        if ds and re.search(r"\bdue\b|last date|pay (by|before)", line, re.I):
            d = ds[0]
            title = next((ln for ln in lines if re.search(r"bill", ln, re.I) and not _find_dates(ln, today) and len(ln) <= 50), "Bill due")
            return [_cand(title, "bill", d["date"], None, d["conf"], d["text"], line, amount=amount)]
    return []
