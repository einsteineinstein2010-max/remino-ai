"""Remino AI: a private chat with an assistant that answers anything and adds reminders.

It lives in the normal chat system as a private chat with the sender "remino", so photos,
voice notes, documents, replies, reactions and delete all work as in any other chat.

What Remino does with each message:
  * text or voice note -> one AI call that writes the answer and, when the person asks for it,
    the reminders to add ("remind me to pay rent on the 5th");
  * photo or PDF -> the document reader first: a bill, ticket or notice with a date becomes a
    reminder (with the amount to pay); anything else is described or the caption is answered;
  * without an AI key -> small talk, the rule-based date reader and the saved-records answers.
Reminders are added for the person only (private), and shown as cards they can tap.
"""
from __future__ import annotations

import base64
import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from ..models import Candidate, Reminder
from . import extraction, radar, smalltalk
from .text_parse import parse_sentence

BOT = "remino"
IST = timezone(timedelta(hours=5, minutes=30))
HISTORY = 14          # earlier messages given to the AI, for follow-up questions
MAX_ITEMS = 5         # reminders one message can add

SYSTEM = """You are Remino AI, the friendly assistant inside Remino, a life-manager app made by a student
team in Coimbatore, India. You chat with one person in a private chat.

You can talk about anything: answer questions, explain things, help with studies, plan the day, write
messages, give ideas, do maths, chat casually. Keep answers short and clear for a phone screen (usually
1 to 6 sentences; use short "- " lists when listing). Reply in the language the person uses (English,
Tamil or Tanglish). Never invent facts about the person; their saved reminders are listed below.

You can also ADD REMINDERS. Add one only when the person asks to be reminded, to add/save/note/track
something with a date, or clearly states a bill, exam, appointment or task with a date for themselves.
Questions ("what is due this week?") never add anything: answer them from the saved reminders.
If they ask for a reminder but give no day or date, ask for it and add nothing.

Return ONLY JSON, no prose around it:
{"reply": "your message to the person",
 "add": [{"title": "short title, e.g. 'Pay electricity bill'",
          "category": "exam|assignment|bill|subscription|appointment|food_expiry|warranty|renewal|event|task|return|document|vehicle|health|travel|other",
          "due_at": "local India time, ISO like 2026-12-10T09:00:00",
          "amount": number or null}]}
"add" is [] when nothing should be added. When you add something, the reply says what you added and when.
Use 9 AM when no time is given. Amounts are rupees as plain numbers (1846, not "Rs.1,846")."""

QUESTION = re.compile(r"\?|^\s*(what|who|why|how|which|where|when|is|are|can|could|explain|describe|tell|translate|read|solve|summar)", re.I)


class Answer:
    """What Remino sends back: a text reply and the reminders it added (cards)."""

    def __init__(self, text: str, added: Optional[list[Reminder]] = None):
        self.text = text
        self.added = added or []


# ----------------------------------------------------------------- helpers
def _first(name: Optional[str]) -> str:
    return (name or "").strip().split(" ")[0] if name else ""


def _when(r: Reminder) -> str:
    d = radar.due_utc(r)
    if not d:
        return "no date"
    return d.astimezone(IST).strftime("%a %d %b %Y, %I:%M %p").replace(" 0", " ")


def _rupees(v) -> str:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return ""
    s = str(int(round(n)))
    if len(s) > 3:   # Indian grouping: 1,84,600
        head, tail = s[:-3], s[-3:]
        head = re.sub(r"(\d)(?=(\d\d)+$)", r"\1,", head)
        s = f"{head},{tail}"
    return f"₹{s}"


def context(reminders: list[Reminder], name: Optional[str], now: Optional[datetime] = None) -> str:
    """Today's date and the person's open reminders, for the AI."""
    now = (now or datetime.now(timezone.utc)).astimezone(IST)
    lines = [f"Now: {now.strftime('%A %d %B %Y, %I:%M %p')} (India time).",
             f"Person's name: {_first(name) or 'not known'}."]
    open_items = [r for r in reminders if r.status == "pending"]
    open_items.sort(key=lambda r: (radar.due_utc(r) is None, radar.due_utc(r) or now))
    if open_items:
        lines.append("Their open reminders (soonest first):")
        for r in open_items[:40]:
            amt = (r.extra or {}).get("amount")
            bits = [r.title, r.category, _when(r)]
            if amt:
                bits.append(f"pay {_rupees(amt)}")
            if r.visibility == "shared":
                bits.append("family")
            lines.append("- " + " | ".join(bits))
    else:
        lines.append("They have no open reminders.")
    return "\n".join(lines)


def transcript(history: list, me: str, limit: int = HISTORY) -> str:
    """The last few messages as plain lines (photos and files as short notes)."""
    out = []
    for m in history[-limit:]:
        if m.deleted:
            continue
        who = "Remino" if m.sender == BOT else "Person"
        if m.kind == "text":
            body = m.text
        elif m.kind == "item" and m.item:
            body = f"[added reminder: {m.item.get('title')}] {m.text}".strip()
        else:
            body = f"[{m.kind}{': ' + m.file_name if m.file_name else ''}] {m.text}".strip()
        if body:
            out.append(f"{who}: {body[:600]}")
    return "\n".join(out)


def _call(parts: list, system: str) -> dict:
    """One AI call that returns {"reply", "add"} (Gemini, or Claude when that key is set)."""
    provider = extraction.active_provider()
    if provider == "anthropic":
        content = []
        for p in parts:
            if "inlineData" in p:
                mt = p["inlineData"]["mimeType"]
                kind = "document" if mt == "application/pdf" else "image"
                content.append({"type": kind, "source": {"type": "base64", "media_type": mt, "data": p["inlineData"]["data"]}})
            else:
                content.append({"type": "text", "text": p["text"]})
        raw = extraction._anthropic_generate(content, system=system, max_tokens=1500)
    elif provider == "gemini" or extraction.settings.GEMINI_API_KEY:
        raw = extraction._gemini_generate(parts, system=system, json_mode=True)
    else:
        raise extraction.AIError("No AI key on the server.")
    try:
        data = extraction._parse_json(raw)
    except Exception:
        text = (raw or "").strip()
        if not text:
            raise extraction.AIError("Empty answer")
        return {"reply": text[:3000], "add": []}
    if not isinstance(data, dict):
        return {"reply": str(data)[:3000], "add": []}
    return data


def to_candidates(adds) -> list[Candidate]:
    """The AI's "add" list -> checked candidates (amounts and bill rules applied in code)."""
    out: list[Candidate] = []
    for a in (adds or [])[:MAX_ITEMS]:
        if not isinstance(a, dict) or not a.get("title") or not a.get("due_at"):
            continue
        raw = {"title": str(a["title"])[:80], "category": a.get("category") or "task", "due_at": a.get("due_at"),
               "confidence": 0.9, "extra": {"amount": a.get("amount")} if a.get("amount") else {}}
        try:
            c = extraction._finalise(raw)
        except Exception:
            try:
                c = extraction._finalise({**raw, "category": "task"})
            except Exception:
                continue
        if c.due_at is not None:
            out.append(c)
    return out


def _summary(cands: list[Candidate], reminders_added: list[Reminder]) -> str:
    rows = []
    for r in reminders_added:
        amt = (r.extra or {}).get("amount")
        rows.append(f"- {r.title}, {_when(r)}" + (f", pay {_rupees(amt)}" if amt else ""))
    return "\n".join(rows)


# ----------------------------------------------------------------- answers
def answer_text(text: str, history: list, reminders: list[Reminder], name: Optional[str], save) -> Answer:
    """A typed message (or what was said in a voice note). `save(candidate)` stores a reminder."""
    text = (text or "").strip()
    if not text:
        return Answer("I did not catch that. Type or say it again?")
    prompt = (context(reminders, name) + "\n\nChat so far:\n" + (transcript(history, "") or "(new chat)")
              + f"\n\nPerson's new message: {text}")
    try:
        data = _call([{"text": prompt}], SYSTEM)
        cands = to_candidates(data.get("add"))
        added = [save(c) for c in cands]
        added = [r for r in added if r is not None]
        reply = (data.get("reply") or "").strip()
        if added and not reply:
            reply = "Added:\n" + _summary(cands, added)
        return Answer(reply or "Okay.", added)
    except Exception:
        return offline(text, reminders, name, save)


def offline(text: str, reminders: list[Reminder], name: Optional[str], save) -> Answer:
    """No AI (no key, or Google is busy): small talk, the date reader and saved-records answers."""
    hello = smalltalk.reply(text, "chat", name)
    if hello:
        return Answer(hello)
    if re.search(r"\b(remind|add|save|note|track|set)\b", text, re.I) and not QUESTION.match(text):
        cands = []
        for raw in parse_sentence(re.sub(r"^\s*(please\s+)?(remind\s+me\s+(to\s+)?|add\s+|save\s+|note\s+)", "", text, flags=re.I)):
            try:
                c = extraction._finalise(raw)
            except Exception:
                continue
            if c.due_at is not None:
                cands.append(c)
        if cands:
            added = [r for r in (save(c) for c in cands[:MAX_ITEMS]) if r is not None]
            if added:
                return Answer("Added:\n" + _summary(cands, added), added)
        return Answer('I need a day or date for that. Try: "remind me to pay rent on 5 Dec at 9 am".')
    try:
        return Answer(radar.ask(text, reminders).answer)
    except Exception:
        return Answer("My AI brain is offline right now, but I can still add reminders. "
                      'Try: "remind me to pay the EB bill on Friday".')


def answer_file(data: bytes, mime: str, caption: str, history: list, reminders: list[Reminder],
                name: Optional[str], save) -> Answer:
    """A photo or PDF. Bills, tickets and notices with dates become reminders; anything else is described."""
    caption = (caption or "").strip()
    asks = bool(caption) and bool(QUESTION.search(caption)) and not re.search(r"\b(remind|add|save|track)\b", caption, re.I)
    if not asks:
        try:
            found = extraction.extract(data, mime, "auto")
        except Exception:
            found = None
        if found is not None and not found.mock:
            cands = [c for c in found.candidates if c.due_at is not None][:MAX_ITEMS]
            if cands:
                added = [r for r in (save(c) for c in cands) if r is not None]
                if added:
                    bill = any(r.category in ("bill", "subscription", "renewal") for r in added)
                    head = "This looks like a bill. I added a reminder:" if bill and len(added) == 1 else "I read it and added:"
                    tail = "\nCheck the date and amount on the card. You can change it on your Timeline."
                    return Answer(f"{head}\n{_summary(cands, added)}{tail}", added)
            undated = [c for c in found.candidates if c.due_at is None]
            if undated and not caption:
                t = undated[0]
                amt = (t.extra or {}).get("amount")
                return Answer(f'I found "{t.title}"' + (f" ({_rupees(amt)})" if amt else "")
                              + " but no clear due date. Tell me the date and I will add it, e.g. \"due on 10 Dec\".")
    # Describe it or answer the caption.
    question = caption or "What is this? Describe it briefly and say anything useful about it."
    prompt = (context(reminders, name) + "\n\nChat so far:\n" + (transcript(history, "") or "(new chat)")
              + f"\n\nThe person sent this {'PDF' if mime == 'application/pdf' else 'photo'}"
              + (f' with the message: "{caption}"' if caption else " with no message") + f". Answer: {question}")
    try:
        out = _call([{"inlineData": {"mimeType": mime, "data": base64.standard_b64encode(data).decode()}}, {"text": prompt}], SYSTEM)
        cands = to_candidates(out.get("add"))
        added = [r for r in (save(c) for c in cands) if r is not None]
        return Answer((out.get("reply") or "").strip() or "I looked at it but could not say much. Ask me something about it?", added)
    except Exception:
        return Answer("I could not read that picture just now. Try again in a minute, or type what you need.")


def unsupported(kind: str, file_name: Optional[str] = None) -> str:
    if kind == "video":
        return "I cannot watch videos yet. Send a photo, a PDF or a voice note and I will help."
    if kind == "location":
        return "Got your location. To be reminded when you reach a place, open Create and choose Location."
    return (f'I can read photos and PDFs, but not {file_name or "this kind of file"} yet. '
            "Send it as a PDF or a photo and I will read it.")


def parse_reply(raw: str) -> dict:
    """Pure helper for tests: what _call does with a model's raw text."""
    try:
        return extraction._parse_json(raw)
    except Exception:
        return {"reply": (raw or "").strip(), "add": []}

