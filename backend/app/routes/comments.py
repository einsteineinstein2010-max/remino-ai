"""Comments on a shared family item: "Paid it", "Buy the blue one", "Can someone pick this up?".

Anyone who can see the item can read and write its comments. The item keeps a count
(extra.comments) so lists can show it without reading the comments themselves.
"""
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response

from ..auth import current_user
from ..db import Store, get_store, new_id
from ..models import Comment, CommentIn, Reminder
from ..services import chat, push
from .reminders import can_view

router = APIRouter(prefix="/reminders/{rid}/comments", tags=["comments"])


def _item(store: Store, rid: str, uid: str) -> Reminder:
    r = store.get_reminder(rid)
    if not r or not can_view(store, r, uid):
        raise HTTPException(404, "Item not found")
    return r


def _count(store: Store, r: Reminder, n: int, last: Comment | None) -> None:
    extra = dict(r.extra or {})
    extra["comments"] = max(0, n)
    extra["last_comment"] = {"author": last.author, "text": last.text[:80], "created": last.created} if last else None
    store.update_reminder(r.id, {"extra": extra})


def _notify(store: Store, r: Reminder, c: Comment) -> None:
    """Alert the rest of the circle (best effort, after the reply is sent)."""
    try:
        if r.visibility != "shared" or not r.family_id:
            return
        fam = store.get_family(r.family_id)
        if not fam:
            return
        name = store.get_profile(c.author).display_name or "Someone"
        for uid in fam.members:
            if uid == c.author:
                continue
            p = store.get_profile(uid)
            if not p.push_tokens:
                continue
            dead = push.send(p.push_tokens, f"{name} on {r.title}"[:80], c.text[:140],
                             {"type": "comment", "fid": fam.id, "rid": r.id})
            if dead:
                p.push_tokens = [t for t in p.push_tokens if t not in dead]
                store.save_profile(p)
    except Exception:  # noqa: BLE001
        pass


@router.get("", response_model=list[Comment])
def list_comments(rid: str, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    _item(store, rid, uid)
    return store.list_comments(rid)


@router.post("", response_model=Comment, status_code=201)
def add_comment(rid: str, body: CommentIn, tasks: BackgroundTasks, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    r = _item(store, rid, uid)
    c = store.add_comment(Comment(id=new_id(), reminder_id=rid, author=uid, text=body.text, created=chat.now_iso()))
    _count(store, r, int((r.extra or {}).get("comments") or 0) + 1, c)
    tasks.add_task(_notify, store, r, c)
    return c


@router.delete("/{cid}", status_code=204)
def delete_comment(rid: str, cid: str, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Delete your own comment (the item's owner may remove any comment on it)."""
    r = _item(store, rid, uid)
    c = store.get_comment(rid, cid)
    if not c:
        raise HTTPException(404, "Comment not found")
    if c.author != uid and r.owner != uid:
        raise HTTPException(403, "You can only delete your own comments")
    store.delete_comment(rid, cid)
    rest = store.list_comments(rid)
    _count(store, r, len(rest), rest[-1] if rest else None)
    return Response(status_code=204)
