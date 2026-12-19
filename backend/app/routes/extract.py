from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile

from ..auth import current_user
from ..db import Store, get_store
from ..models import ConfirmRequest, ConfirmResponse, ExtractResponse, ListScanResponse, TextExtractRequest
from ..services import chat, extraction, list_scan, smalltalk, voice
from ..services.radar import find_duplicate
from .reminders import build_reminder

router = APIRouter(prefix="/extract", tags=["scanner"])

ALLOWED = {"image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"}
MAX_BYTES = 10 * 1024 * 1024
KINDS = {"auto", "timetable", "bill", "invoice", "dairy", "notice"}


@router.post("", response_model=ExtractResponse)
async def extract_document(
    file: UploadFile = File(...),
    kind: str = Form("auto"),
    uid: str = Depends(current_user),
    store: Store = Depends(get_store),
):
    """Step 1 of the scanner flow. Returns candidates for the user to review. Saves nothing."""
    ctype = (file.content_type or "").lower()
    if ctype in ("image/jpg", "image/pjpeg", "application/octet-stream", ""):
        ctype = "image/jpeg"  # some phones send these names for ordinary photos
    if ctype not in ALLOWED:
        raise HTTPException(415, f"Unsupported file type: {ctype}")
    if kind not in KINDS:
        raise HTTPException(422, f"kind must be one of {sorted(KINDS)}")
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File is larger than 10 MB")
    if not data:
        raise HTTPException(422, "Empty file")
    if ctype.startswith("image/") and len(data) > 5 * 1024 * 1024:
        # The AI service accepts images up to 5 MB.
        raise HTTPException(413, "This picture is larger than 5 MB. Use a smaller picture or lower the camera quality.")

    result = extraction.extract(data, ctype, kind)

    # Flag probable duplicates of records the user already has.
    existing = store.list_reminders(uid)
    for c in result.candidates:
        c.duplicate_of = find_duplicate(existing, c.title, c.due_at)
    return result


@router.post("/items", response_model=ListScanResponse)
async def extract_items(file: UploadFile = File(...), uid: str = Depends(current_user)):
    """Photo of a shopping list or a shop bill -> item names for Groceries / In stock. Saves nothing."""
    ctype = (file.content_type or "").lower()
    if ctype in ("image/jpg", "image/pjpeg", "application/octet-stream", ""):
        ctype = "image/jpeg"
    if ctype not in ALLOWED:
        raise HTTPException(415, f"Unsupported file type: {ctype}")
    data = await file.read()
    if not data:
        raise HTTPException(422, "Empty file")
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "This picture is larger than 5 MB. Use a smaller picture.")
    return list_scan.scan(data, ctype)


@router.post("/text", response_model=ExtractResponse)
def extract_from_text(body: TextExtractRequest, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Typed or spoken reminder ('Dentist tomorrow 5pm') -> candidates to review. Saves nothing.
    Small talk ("hi") gets a friendly reply and no candidates, not a reminder called "Hi"."""
    hello = _smalltalk(store, uid, body.text)
    if hello:
        return ExtractResponse(candidates=[], provider="smalltalk", reply=hello)
    result = extraction.extract_text(body.text)
    existing = store.list_reminders(uid)
    for c in result.candidates:
        c.duplicate_of = find_duplicate(existing, c.title, c.due_at)
    return result


@router.post("/voice")
async def extract_from_voice(file: UploadFile = File(...), uid: str = Depends(current_user), store: Store = Depends(get_store),
                             only: str = Query("")):
    """A voice note -> what was said, plus the reminders found in it. Saves nothing.
    only=transcript: just write down what was said (the mic on Ask Remino)."""
    mime = (file.content_type or "audio/aac").lower()
    if mime == "application/octet-stream":
        mime = "audio/aac"
    if mime not in voice.AUDIO_TYPES:
        raise HTTPException(415, f"Unsupported audio type: {mime}")
    data = await file.read()
    if len(data) < 500:
        raise HTTPException(422, "The recording is empty. Hold the phone closer and try again.")
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "The recording is too long. Keep it under a minute.")
    try:
        text, demo = voice.transcribe(data, mime)
    except voice.VoiceError as e:
        raise HTTPException(503, str(e))
    if not text:
        return {"transcript": "", "candidates": [], "warnings": ["Remino did not hear any words. Try again a little louder."], "demo": demo}
    if only == "transcript":
        return {"transcript": text, "candidates": [], "warnings": [], "demo": demo}
    hello = _smalltalk(store, uid, text)
    if hello:
        return {"transcript": text, "candidates": [], "warnings": [], "demo": demo, "reply": hello}
    result = extraction.extract_text(text)
    existing = store.list_reminders(uid)
    for c in result.candidates:
        c.duplicate_of = find_duplicate(existing, c.title, c.due_at)
    out = result.model_dump(mode="json")
    out["transcript"], out["demo"] = text, demo
    if demo:
        out["warnings"] = ["Demo mode: a SAMPLE sentence, not your voice. Add a free GEMINI_API_KEY to the server."] + out["warnings"]
    return out


@router.post("/confirm", response_model=ConfirmResponse)
def confirm(body: ConfirmRequest, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Step 2. Saves only what the user approved (after any edits they made in the review screen)."""
    existing = store.list_reminders(uid)
    created, skipped = [], []
    for item in body.items:
        if item.source in ("scan", "text", "voice") and item.due_at is None and item.place is None:
            raise HTTPException(422, f"'{item.title}' has no date. Add a date or remove it before saving.")
        if body.skip_duplicates and find_duplicate(existing + created, item.title, item.due_at):
            skipped.append(item.title)
            continue
        item.confirmed = True
        created.append(store.add_reminder(build_reminder(store, item, uid)))
    return ConfirmResponse(created=created, skipped_duplicates=skipped)


def _smalltalk(store: Store, uid: str, text: str):
    if not smalltalk.kind(text):
        return None
    name = getattr(chat.cached_profile(store, uid), "display_name", None)
    return smalltalk.reply(text, "create", name)
