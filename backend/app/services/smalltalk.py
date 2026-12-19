"""Friendly replies to small talk: "hi", "thanks", "how are you", "vanakkam", "who are you"...

Used by Ask Remino (Home), the Type a reminder page and the family chat bot, so a greeting gets a
greeting back instead of "Nothing pending" or a reminder called "Hi".

Only a message that is ALL small talk counts: "hi, remind me to pay the EB bill" is a reminder.
"""
from __future__ import annotations

import re
from typing import Literal, Optional

Where = Literal["ask", "create", "chat"]

# Words the user might add around small talk: "hi remino", "hey there", "ok da", "thanks bro".
_FILLER = r"(?:\s+(?:remino(?:\s+ai)?|there|bro|da|di|dear|buddy|ma|pa|sir|madam|anna|akka|machan|everyone|all|again|so\s+much|a\s+lot|very\s+much))*"

_KINDS: list[tuple[str, str]] = [
    ("greet", r"(?:hi+|hii+|hello+|hel+o|hey+|hai+|helo|yo|hola|namaste|vanakkam|vanakam|good\s+(?:morning|afternoon|evening|day)|gm|morning|evening|sup|wassup|what'?s\s+up|hi\s+there)"),
    ("how", r"(?:how\s+are\s+(?:you|u)(?:\s+doing)?|how\s+r\s+u|how\s+is\s+it\s+going|how'?s\s+it\s+going|epdi\s+irukk?(?:a|e|inga|ga)|eppadi\s+irukk?(?:a|e|inga|ga)|nalla\s+irukk?(?:a|inga|ga)|sowkiyama|are\s+you\s+(?:ok|okay|fine|there))"),
    ("thanks", r"(?:thanks?|thank\s+(?:you|u)|thx|tq|ty|tnx|thanks?\s+a\s+lot|nandri|romba\s+nandri|great\s+thanks)"),
    ("who", r"(?:who\s+are\s+(?:you|u)|what\s+are\s+you|what'?s\s+your\s+name|your\s+name|what\s+is\s+your\s+name|nee\s+yaaru|neenga\s+yaaru)"),
    ("help", r"(?:help|what\s+can\s+(?:you|u)\s+do|how\s+(?:do|does)\s+(?:this|it|you)\s+work|how\s+to\s+use(?:\s+(?:this|it|you))?|menu|commands)"),
    ("bye", r"(?:bye+|good\s*bye|see\s+(?:you|ya|u)(?:\s+later)?|good\s+night|gn|tata|poitu\s+varen|cya)"),
    ("ok", r"(?:ok+|okay+|okie|k+|kk+|cool|nice|great|super|awesome|fine|alright|sure|done|got\s+it|hmm+|ha+|haha+|lol|seri|sari|correct)"),
    ("love", r"(?:i\s+love\s+(?:you|u|this|it|this\s+app|remino)|love\s+(?:you|u|it|this)|you'?re\s+(?:great|awesome|the\s+best|cool)|good\s+(?:job|work|bot))"),
]
_MATCHERS = [(k, re.compile(rf"^(?:{p}){_FILLER}$", re.I)) for k, p in _KINDS]


def _clean(text: str) -> str:
    t = (text or "").strip().lower()
    t = re.sub(r"[\U0001F000-\U0001FAFF☀-➿️]", " ", t)   # emoji
    t = re.sub(r"[!?.,;:~*'\"()\[\]-]+", " ", t).replace("’", "'")
    return re.sub(r"\s+", " ", t).strip()


def kind(text: str) -> Optional[str]:
    """greet / how / thanks / who / help / bye / ok / love, or None if it is not (only) small talk."""
    t = _clean(text)
    if not t:
        return "ok" if (text or "").strip() else None   # a lone emoji like 👍
    if len(t.split()) > 8:
        return None
    # "hi how are you", "hello thanks", "ok thanks": two kinds back to back.
    for k, m in _MATCHERS:
        if m.match(t):
            return k
    for k1, m1 in _MATCHERS:
        for k2, m2 in _MATCHERS:
            parts = t.split()
            for i in range(1, len(parts)):
                if m1.match(" ".join(parts[:i])) and m2.match(" ".join(parts[i:])):
                    return k2 if k1 in ("greet", "ok") else k1
    return None


def _first(name: Optional[str]) -> str:
    n = (name or "").strip().split()
    return f" {n[0]}" if n else ""


_TRY = {
    "ask": "Ask me things like “What’s due this week?”, “Which bills are unpaid?” or “What am I forgetting?”",
    "create": "Tell me what to remind you about, like “Pay EB bill 1846 on Friday” or “Dentist tomorrow 5pm”.",
    "chat": "Type / to see what I can do here, like /remind, /bill or /due.",
}


def reply(text: str, where: Where = "ask", name: Optional[str] = None, status: str = "") -> Optional[str]:
    """A short friendly answer, or None when the message is not small talk.
    status: an optional one-line summary to add after a greeting ("9 overdue, nothing today")."""
    k = kind(text)
    if not k:
        return None
    you = _first(name)
    tip = _TRY[where]
    if k == "greet":
        hello = "Vanakkam" if re.search(r"vanak", text or "", re.I) else "Hi"
        return f"{hello}{you}! 👋 " + (f"{status} " if status else "") + tip
    if k == "how":
        return "I’m doing great, thanks for asking! 😊 " + (f"{status} " if status else "") + tip
    if k == "thanks":
        return "You’re welcome! 😊 Happy to help anytime."
    if k == "who":
        return ("I’m Remino AI, your life manager. I remember bills, tasks, exams, warranties and family "
                "to-dos, and remind you before they are due. " + tip)
    if k == "help":
        return ("I can save reminders from what you type or say, read bills and labels from a photo, tell you "
                "what’s due and how much to pay, and keep your family on the same list. " + tip)
    if k == "bye":
        return f"Bye{you}! 👋 I’ll keep an eye on your reminders."
    if k == "love":
        return "Aww, thank you! 💜 I’m glad Remino helps."
    return "👍 " + ("Anything else I can help with?" if where != "create" else tip)


def status_line(overdue: int, today: int) -> str:
    """'You have 9 overdue items and nothing due today.' for a greeting on Ask."""
    if not overdue and not today:
        return "You’re all caught up."
    parts = []
    if today:
        parts.append(f"{today} thing{'s' if today != 1 else ''} due today")
    if overdue:
        parts.append(f"{overdue} overdue item{'s' if overdue != 1 else ''}")
    return "You have " + " and ".join(parts) + "."
