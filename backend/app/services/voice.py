"""Voice note -> text, so the microphone in "Speak to Remino" works on any phone.

The app records a short clip (AAC) and the server asks Gemini to write down what was said.
English, Tamil and Tanglish all work; the words are written in English letters where possible
so the rule-based reader can find dates in them. Claude cannot listen to audio, so voice
needs a GEMINI_API_KEY; without one a clearly marked demo sentence is returned.
"""
from __future__ import annotations

import base64

from . import extraction

PROMPT = (
    "Write down exactly what the speaker says in this voice note. It is a reminder, for example "
    "'Pay the EB bill on Friday' or 'Dentist tomorrow at 5 pm'. The speaker may use English, Tamil "
    "or a mix. Write it in English (translate Tamil words to English), keep dates, times, numbers "
    "and names as spoken. Reply with only the words, no quotes or notes. If nothing is said, reply "
    "with an empty line."
)
AUDIO_TYPES = {"audio/aac", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/mpeg", "audio/wav", "audio/ogg", "audio/webm", "audio/3gpp"}
DEMO = "Dentist tomorrow at 5 pm"


class VoiceError(Exception):
    """Shown to the user as is."""


def transcribe(data: bytes, mime: str) -> tuple[str, bool]:
    """Returns (text, is_demo)."""
    provider = extraction.active_provider()
    if provider == "mock" or not extraction.settings.GEMINI_API_KEY:
        if provider == "mock":
            return DEMO, True
        raise VoiceError("Voice needs a free GEMINI_API_KEY on the server. You can still type the reminder.")
    gemini_mime = "audio/aac" if mime in ("audio/aac", "audio/x-aac") else ("audio/mp4" if "m4a" in mime or mime == "audio/mp4" else mime)
    try:
        text = extraction._gemini_generate(
            [{"inlineData": {"mimeType": gemini_mime, "data": base64.standard_b64encode(data).decode()}}, {"text": PROMPT}])
    except Exception as e:
        raise VoiceError(f"Could not listen to the recording: {extraction._short(e, 140)}")
    text = " ".join((text or "").replace('"', "").split())
    return text[:300], False
