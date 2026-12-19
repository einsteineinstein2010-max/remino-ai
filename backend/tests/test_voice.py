"""Speak to Remino (v0.19): the voice note is written down, then read like typed text."""
import pytest

from app.services import extraction, voice


def test_demo_mode_gives_a_marked_sample(monkeypatch):
    monkeypatch.setattr(extraction, "active_provider", lambda: "mock")
    assert voice.transcribe(b"x" * 600, "audio/aac") == (voice.DEMO, True)


def test_needs_gemini_for_real_voice(monkeypatch):
    monkeypatch.setattr(extraction, "active_provider", lambda: "anthropic")
    monkeypatch.setattr(extraction.settings, "GEMINI_API_KEY", "")
    with pytest.raises(voice.VoiceError, match="GEMINI_API_KEY"):
        voice.transcribe(b"x" * 600, "audio/aac")


def test_gemini_text_is_cleaned(monkeypatch):
    seen = {}
    monkeypatch.setattr(extraction, "active_provider", lambda: "gemini")
    monkeypatch.setattr(extraction.settings, "GEMINI_API_KEY", "k")

    def fake(parts, system=None, json_mode=False):
        seen["mime"] = parts[0]["inlineData"]["mimeType"]
        return ' "Pay the EB bill   on Friday" \n'
    monkeypatch.setattr(extraction, "_gemini_generate", fake)
    assert voice.transcribe(b"x" * 600, "audio/aac") == ("Pay the EB bill on Friday", False)
    assert seen["mime"] == "audio/aac"
    voice.transcribe(b"x" * 600, "audio/x-m4a")
    assert seen["mime"] == "audio/mp4"


def test_gemini_errors_are_friendly(monkeypatch):
    monkeypatch.setattr(extraction, "active_provider", lambda: "gemini")
    monkeypatch.setattr(extraction.settings, "GEMINI_API_KEY", "k")

    def boom(*a, **k):
        raise RuntimeError("quota exceeded")
    monkeypatch.setattr(extraction, "_gemini_generate", boom)
    with pytest.raises(voice.VoiceError, match="quota exceeded"):
        voice.transcribe(b"x" * 600, "audio/aac")
