"""Family chat: everyone in the circle is in it automatically. Text, photos, voice notes, videos,
documents and locations. Add ?with=<uid> to any chat route for a private chat with one member."""
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Response, UploadFile

from ..auth import current_user
from ..db import Store, get_store, new_id
from ..models import ChatLast, ChatMessage, ChatOut, ChatRead, ChatReact, ChatState, ChatText, ChatThread, ExtractResponse, MediaMeta, PushToken
from ..services import chat, chat_bot, push, smalltalk

router = APIRouter(tags=["chat"])


def _member(store: Store, fid: str, uid: str):
    fam = chat.cached_family(store, fid)
    if not fam or uid not in fam.members:
        chat.forget_family(fid)          # maybe just joined: check the database once more
        fam = chat.cached_family(store, fid)
        if not fam or uid not in fam.members:
            raise HTTPException(404, "Family circle not found")
    return fam


def _conv(store: Store, fid: str, uid: str, peer: str):
    """The circle and the chat's storage key: the family chat, or a private chat with `peer`.
    With peer "remino" it is the person's own Remino AI chat (fid "me" works without a family)."""
    if peer == chat.AI:
        return (None if fid == "me" else _member(store, fid, uid)), chat.conv_key(fid, uid, peer)
    fam = _member(store, fid, uid)
    if peer and (peer == uid or peer not in fam.members):
        raise HTTPException(404, "That person is not in this family circle")
    return fam, chat.conv_key(fid, uid, peer or None)


def _notify(store: Store, fam, m: ChatMessage, peer: str = "") -> None:
    """Phone alerts (runs after the reply is sent): everyone else in the circle, or just the other person in a private chat."""
    try:
        name = "Remino" if m.bot else (store.get_profile(m.sender).display_name or "Someone")
        for uid in ([peer] if peer else fam.members):
            if uid == m.sender:
                continue
            p = store.get_profile(uid)
            if not p.push_tokens:
                continue
            dead = push.send(p.push_tokens, name if peer else f"{name} in {fam.name}", chat.preview_of(m),
                             {"type": "chat", "fid": fam.id, "with": m.sender if peer else ""})
            if dead:
                p.push_tokens = [t for t in p.push_tokens if t not in dead]
                store.save_profile(p)
    except Exception:  # noqa: BLE001 - alerts are best effort
        pass


def _reply_preview(store: Store, fid: str, mid: str | None) -> dict | None:
    if not mid:
        return None
    r = store.get_message(fid, mid)
    if not r:
        return None
    return {"id": r.id, "sender": r.sender, "kind": r.kind, "text": chat.preview_of(r)[:140]}


@router.get("/family/{fid}/chats", response_model=list[ChatThread])
def chats(fid: str, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """The chat list: the family group first, then a private chat with each member (latest first)."""
    fam = _member(store, fid, uid)

    def row(thread: str, key: str, name: str, photo=None, group=False) -> ChatThread:
        msgs = chat.recent(store, key)
        last = ChatLast(**msgs[-1]) if msgs else None
        return ChatThread(thread=thread, name=name, photo=photo, group=group, members=len(fam.members) if group else 0,
                          last=last, unread=chat.unread(store, key, uid))

    people = []
    for m in fam.members:
        if m == uid:
            continue
        p = chat.cached_profile(store, m)
        people.append(row(m, chat.conv_key(fid, uid, m), p.display_name or "Family member", p.photo))
    people.sort(key=lambda r: (r.last.created if r.last else "", r.name.lower()), reverse=True)
    people.sort(key=lambda r: r.last is None)      # people you have talked to first, then the rest
    return [row("family", fid, fam.name, group=True)] + people


@router.get("/family/{fid}/chat", response_model=list[ChatOut])
def messages(fid: str, after: Optional[str] = None, uid: str = Depends(current_user), store: Store = Depends(get_store), peer: str = Query("", alias="with")):
    """The latest 200 messages, oldest first, or only those after a time (the app asks every few seconds)."""
    _, key = _conv(store, fid, uid, peer)
    return [chat.out(m) for m in store.list_messages(key, after)]


@router.post("/family/{fid}/chat", response_model=ChatOut, status_code=201)
def send_text(fid: str, body: ChatText, tasks: BackgroundTasks, uid: str = Depends(current_user), store: Store = Depends(get_store), peer: str = Query("", alias="with")):
    """A text message, a reply, a shared location, or one of your items as a card. "@Remino ..." gets an answer."""
    fam, key = _conv(store, fid, uid, peer)
    item, place, kind = None, None, "text"
    if body.item_id:
        from .reminders import can_view   # imported here to avoid a circular import
        r = store.get_reminder(body.item_id)
        if not r or not can_view(store, r, uid):
            raise HTTPException(404, "That item was not found")
        item, kind = chat.snapshot(r), "item"
    elif body.location:
        place, kind = body.location.model_dump(), "location"
    elif not body.text:
        raise HTTPException(422, "Type a message")
    m = ChatMessage(id=new_id(), family_id=key, sender=uid, kind=kind, text=body.text, item=item, location=place,
                    reply_to=body.reply_to, reply=_reply_preview(store, key, body.reply_to), created=chat.now_iso())
    store.add_message(m)
    chat.remember(key, m)
    chat.stop_typing(key, uid)
    if peer == chat.AI:
        chat.set_typing(key, chat.AI)
        tasks.add_task(_ai_reply, store, fid, uid, key, m)
        return chat.out(m)
    tasks.add_task(_notify, store, fam, m, peer)
    if kind == "text" and not peer and chat_bot.called(body.text):
        tasks.add_task(_bot_reply, store, fam, uid, m)
    return chat.out(m)


def _bot_reply(store: Store, fam, uid: str, asked: ChatMessage) -> None:
    """Remino answers in the chat a moment after the question (it shows on the next refresh)."""
    from .reminders import build_reminder
    q = chat_bot.command(asked.text)
    item, text = None, None
    try:
        hello = smalltalk.reply(q, "chat", getattr(chat.cached_profile(store, uid), "display_name", None)) if q else None
        if hello:
            text = hello
        elif chat_bot.wants_add(q):
            data = chat_bot.parse_add(q)
            if data is None:
                text = 'I could not find a date in that. Try: "@Remino remind us to pay rent on 5 Dec".'
            else:
                data.family_id = fam.id
                r = store.add_reminder(build_reminder(store, data, uid))
                item = chat.snapshot(r)
                text = "Added for everyone. It is on the Family tab and everyone gets the reminder."
        else:
            shared = [r for r in store.list_reminders(uid) if r.family_id == fam.id and r.visibility == "shared"]
            text = chat_bot.answer(q, shared)
    except HTTPException as e:
        text = f"I could not do that: {e.detail}"
    except Exception:  # noqa: BLE001
        text = "Sorry, I could not answer that just now."
    m = ChatMessage(id=new_id(), family_id=fam.id, sender=chat_bot.BOT, bot=True, kind="item" if item else "text",
                    text=text or "", item=item, reply_to=asked.id,
                    reply={"id": asked.id, "sender": asked.sender, "kind": "text", "text": asked.text[:140]}, created=chat.now_iso())
    store.add_message(m)
    chat.remember(fam.id, m)
    _notify(store, fam, m)


def _ai_save(store: Store, uid: str, source: str):
    """Saves one reminder Remino AI found (private to the person), skipping duplicates."""
    from .reminders import build_reminder
    from ..models import ReminderIn
    from ..services.radar import find_duplicate

    def save(c):
        try:
            if find_duplicate(store.list_reminders(uid), c.title, c.due_at):
                return None
            data = ReminderIn(title=c.title, category=c.category, due_at=c.due_at, source=source, confidence=c.confidence,
                              label_type=c.label_type, extra=dict(c.extra or {}), confirmed=True)
            return store.add_reminder(build_reminder(store, data, uid))
        except Exception:  # noqa: BLE001 - one bad item never stops the answer
            return None
    return save


def _ai_reply(store: Store, fid: str, uid: str, key: str, asked: ChatMessage) -> None:
    """Remino AI answers a message in the person's private Remino chat (runs after the send returns)."""
    from ..services import ai_chat, voice

    texts: list[str] = []
    added = []
    try:
        history = [x for x in store.list_messages(key, limit=40) if x.id != asked.id]
        reminders = store.list_reminders(uid)
        name = getattr(chat.cached_profile(store, uid), "display_name", None)
        if asked.kind == "text":
            ans = ai_chat.answer_text(asked.text, history, reminders, name, _ai_save(store, uid, "text"))
        elif asked.kind == "voice":
            found = store.get_media(asked.media_id) if asked.media_id else None
            said, _demo = voice.transcribe(found[1], found[0].mime) if found else ("", False)
            if said:
                ans = ai_chat.answer_text(said, history, reminders, name, _ai_save(store, uid, "voice"))
                ans.text = f"🎙 \"{said}\"\n\n{ans.text}"
            else:
                ans = ai_chat.Answer("I could not hear any words in that voice note. Try again a little closer to the phone.")
        elif asked.kind in ("image", "file") and (asked.mime or "").split(";")[0] in ("image/jpeg", "image/png", "image/webp", "application/pdf"):
            found = store.get_media(asked.media_id) if asked.media_id else None
            if not found:
                ans = ai_chat.Answer("That file was deleted, so I cannot read it.")
            else:
                ans = ai_chat.answer_file(found[1], found[0].mime, asked.text, history, reminders, name, _ai_save(store, uid, "scan"))
        elif asked.kind == "item" and asked.item:
            ans = ai_chat.answer_text(f"I shared my reminder \"{asked.item.get('title')}\". Tell me about it briefly.",
                                      history, reminders, name, lambda c: None)
        else:
            ans = ai_chat.Answer(ai_chat.unsupported(asked.kind, asked.file_name))
        texts, added = [ans.text], ans.added
    except Exception:  # noqa: BLE001
        texts = ["Sorry, something went wrong on my side. Try again in a moment."]
    finally:
        chat.stop_typing(key, chat.AI)

    reply = {"id": asked.id, "sender": asked.sender, "kind": asked.kind, "text": chat.preview_of(asked)[:140]}
    out: list[ChatMessage] = []
    if len(added) == 1:
        out.append(ChatMessage(id=new_id(), family_id=key, sender=chat.AI, bot=True, kind="item", text=texts[0] or "",
                               item=chat.snapshot(added[0]), reply_to=asked.id, reply=reply, created=chat.now_iso()))
    else:
        out.append(ChatMessage(id=new_id(), family_id=key, sender=chat.AI, bot=True, kind="text", text=texts[0] or "Okay.",
                               reply_to=asked.id, reply=reply, created=chat.now_iso()))
        for r in added:
            out.append(ChatMessage(id=new_id(), family_id=key, sender=chat.AI, bot=True, kind="item", text="",
                                   item=chat.snapshot(r), created=chat.now_iso()))
    for m in out:
        store.add_message(m)
        chat.remember(key, m)
    try:  # a phone alert when the app is closed
        p = store.get_profile(uid)
        if p.push_tokens:
            dead = push.send(p.push_tokens, "Remino AI", chat.preview_of(out[0]), {"type": "chat", "fid": fid, "with": chat.AI})
            if dead:
                p.push_tokens = [t for t in p.push_tokens if t not in dead]
                store.save_profile(p)
    except Exception:  # noqa: BLE001
        pass


@router.post("/family/{fid}/chat/media", response_model=ChatOut, status_code=201)
async def send_media(
    fid: str,
    tasks: BackgroundTasks,
    file: UploadFile = File(...),
    kind: str = Form(...),
    text: str = Form(""),
    duration: float = Form(0),
    reply_to: str = Form(""),
    uid: str = Depends(current_user),
    store: Store = Depends(get_store),
    peer: str = Query("", alias="with"),
):
    """A photo, video, voice note or document (PDF, Word, Excel...)."""
    fam, key = _conv(store, fid, uid, peer)
    if kind not in chat.TYPES:
        raise HTTPException(422, "kind must be image, video, voice or file")
    mime = chat.clean_mime(kind, file.content_type, file.filename or "")
    if mime not in chat.TYPES[kind]:
        raise HTTPException(415, "This kind of document cannot be sent. Send a PDF, Word, Excel, PowerPoint, text or zip file."
                            if kind == "file" else f"This {kind} type is not supported ({mime or 'unknown'}).")
    data = await file.read()
    if not data:
        raise HTTPException(422, "The file is empty.")
    if len(data) > chat.LIMITS[kind]:
        mb = chat.LIMITS[kind] // (1024 * 1024)
        raise HTTPException(413, f"This {kind} is larger than {mb} MB." + (" Send a shorter video (30 seconds or less)." if kind == "video" else ""))
    name = chat.safe_name(file.filename or "") if kind == "file" else None
    meta = store.save_media(MediaMeta(id=new_id(), family_id=fid, owner=uid, mime=mime, size=len(data), chunks=0,
                                      created=chat.now_iso(), name=name), data)
    m = ChatMessage(id=new_id(), family_id=key, sender=uid, kind=kind, text=(text or "").strip()[:500], media_id=meta.id,
                    mime=mime, size=len(data), duration_s=round(duration, 1) if duration else None, created=chat.now_iso(),
                    reply_to=reply_to or None, reply=_reply_preview(store, key, reply_to or None), file_name=name)
    store.add_message(m)
    chat.remember(key, m)
    if peer == chat.AI:
        chat.set_typing(key, chat.AI)
        tasks.add_task(_ai_reply, store, fid, uid, key, m)
        return chat.out(m)
    tasks.add_task(_notify, store, fam, m, peer)
    return chat.out(m)


@router.delete("/family/{fid}/chat/{mid}", response_model=ChatOut)
def delete_message(fid: str, mid: str, uid: str = Depends(current_user), store: Store = Depends(get_store), peer: str = Query("", alias="with")):
    """Delete your own message for everyone ("This message was deleted")."""
    _, key = _conv(store, fid, uid, peer)
    m = store.get_message(key, mid)
    if not m:
        raise HTTPException(404, "Message not found")
    if m.sender != uid:
        raise HTTPException(403, "You can only delete your own messages")
    if m.media_id:
        store.delete_media(m.media_id)
    m.text, m.media_id, m.deleted, m.item, m.reactions, m.location, m.file_name = "", None, True, None, {}, None, None
    m.updated = chat.now_iso()
    store.save_message(m)
    chat.remember(key, m)
    return chat.out(m)


READABLE = {"image/jpeg", "image/png", "image/webp", "application/pdf"}


@router.post("/family/{fid}/chat/{mid}/extract", response_model=ExtractResponse)
def extract_message(fid: str, mid: str, uid: str = Depends(current_user), store: Store = Depends(get_store), peer: str = Query("", alias="with")):
    """Long-press > Add to reminder: read a text, photo or PDF message and return reminders to check.
    Saves nothing; the app shows them in the review screen. A bill photo comes back with its amount."""
    from ..services import extraction
    from ..services.radar import find_duplicate

    _, key = _conv(store, fid, uid, peer)
    m = store.get_message(key, mid)
    if not m or m.deleted:
        raise HTTPException(404, "Message not found")
    if m.kind == "text" or (m.kind in ("image", "file") and m.text and not m.media_id):
        if len((m.text or "").strip()) < 2:
            raise HTTPException(422, "There is no text in this message to turn into a reminder.")
        result = extraction.extract_text(m.text)
    elif m.kind in ("image", "file"):
        mime = (m.mime or "").split(";")[0]
        if mime not in READABLE:
            raise HTTPException(415, "Remino can read photos and PDFs. Open this file and send a photo or PDF of it.")
        found = store.get_media(m.media_id) if m.media_id else None
        if not found:
            raise HTTPException(404, "This file was deleted.")
        result = extraction.extract(found[1], mime, "auto")
        if m.text and not result.candidates:
            result = extraction.extract_text(m.text)    # nothing in the picture: try its caption
    elif m.kind == "item" and m.item:
        raise HTTPException(422, "This is already a reminder. Long-press it and choose Add to my Timeline.")
    else:
        raise HTTPException(415, "Only text, photos and PDFs can be turned into a reminder.")
    existing = store.list_reminders(uid)
    for c in result.candidates:
        c.duplicate_of = find_duplicate(existing, c.title, c.due_at)
    return result


@router.post("/family/{fid}/chat/{mid}/react", response_model=ChatOut)
def react(fid: str, mid: str, body: ChatReact, uid: str = Depends(current_user), store: Store = Depends(get_store), peer: str = Query("", alias="with")):
    """Add a reaction, change it, or tap the same one again to take it off."""
    _, key = _conv(store, fid, uid, peer)
    m = store.get_message(key, mid)
    if not m or m.deleted:
        raise HTTPException(404, "Message not found")
    if m.reactions.get(uid) == body.emoji:
        m.reactions.pop(uid)
    else:
        m.reactions[uid] = body.emoji
    m.updated = chat.now_iso()
    return chat.out(store.save_message(m))


@router.post("/family/{fid}/chat/read", response_model=ChatState)
def read(fid: str, body: ChatRead, uid: str = Depends(current_user), store: Store = Depends(get_store), peer: str = Query("", alias="with")):
    """"I have seen everything up to this time" (for "Seen by ..." and the unread counts)."""
    _, key = _conv(store, fid, uid, peer)
    return ChatState(typing=chat.typing(key, uid), reads=chat.mark_read(store, key, uid, body.upto))


@router.post("/family/{fid}/chat/typing", status_code=204)
def typing(fid: str, uid: str = Depends(current_user), store: Store = Depends(get_store), peer: str = Query("", alias="with")):
    _, key = _conv(store, fid, uid, peer)
    chat.set_typing(key, uid)
    return Response(status_code=204)


@router.get("/family/{fid}/chat/state", response_model=ChatState)
def state(fid: str, uid: str = Depends(current_user), store: Store = Depends(get_store), peer: str = Query("", alias="with")):
    """Who is typing, and how far each person has read. Kept in memory: no database reads."""
    _, key = _conv(store, fid, uid, peer)
    return ChatState(typing=chat.typing(key, uid), reads=chat.reads(store, key))


@router.post("/push/token", status_code=204)
def save_push_token(body: PushToken, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """This phone's Expo push token, so chat messages can alert it when the app is closed."""
    p = store.get_profile(uid)
    if body.token not in p.push_tokens:
        p.push_tokens = (p.push_tokens + [body.token])[-5:]
        store.save_profile(p)
    return Response(status_code=204)


@router.delete("/push/token", status_code=204)
def drop_push_token(body: PushToken, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    p = store.get_profile(uid)
    if body.token in p.push_tokens:
        p.push_tokens = [t for t in p.push_tokens if t != body.token]
        store.save_profile(p)
    return Response(status_code=204)


@router.get("/media/{media_id}")
def get_media(media_id: str, exp: int = 0, sig: str = "", store: Store = Depends(get_store)):
    """A chat photo, video or voice note, from a signed link."""
    if not chat.check_link(media_id, exp, sig):
        raise HTTPException(403, "This link has expired. Open the chat again.")
    found = store.get_media(media_id)
    if not found:
        raise HTTPException(404, "This file was deleted.")
    meta, data = found
    headers = {"Cache-Control": "private, max-age=21600"}
    if meta.name:
        headers["Content-Disposition"] = f'inline; filename="{chat.safe_name(meta.name)}"'
    return Response(content=data, media_type=meta.mime, headers=headers)
