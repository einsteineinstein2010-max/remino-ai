"""Storage layer. One interface, two backends:

- MemoryStore    : default; zero setup, resets on restart (good for first demo runs)
- FirestoreStore : set STORE=firestore and provide Firebase credentials

Visibility rule (enforced HERE on the server, not by hiding buttons in the app):
a reminder is visible to its owner, and also to members of its family when its
visibility is "shared". Guests can read shared items but not edit them.
"""
from __future__ import annotations

import logging

import uuid
from datetime import datetime, timezone
from typing import Optional, Protocol

from .config import settings
from .models import Budget, ChatMessage, Comment, Expense, Family, MediaMeta, Profile, Reminder


def new_id() -> str:
    return uuid.uuid4().hex[:20]


def now() -> datetime:
    return datetime.now(timezone.utc)


class Store(Protocol):
    def add_reminder(self, r: Reminder) -> Reminder: ...
    def get_reminder(self, rid: str) -> Optional[Reminder]: ...
    def list_reminders(self, uid: str) -> list[Reminder]: ...
    def update_reminder(self, rid: str, changes: dict) -> Optional[Reminder]: ...
    def delete_reminder(self, rid: str) -> bool: ...
    def create_family(self, name: str, owner: str) -> Family: ...
    def get_family(self, fid: str) -> Optional[Family]: ...
    def add_member(self, fid: str, uid: str, role: str) -> Optional[Family]: ...
    def user_families(self, uid: str) -> list[Family]: ...
    def get_profile(self, uid: str) -> Profile: ...
    def save_profile(self, p: Profile) -> Profile: ...
    def save_family(self, f: Family) -> Family: ...
    def delete_family(self, fid: str) -> None: ...
    def delete_profile(self, uid: str) -> None: ...
    def get_budget(self, uid: str) -> Budget: ...
    def save_budget(self, b: Budget) -> Budget: ...
    def delete_budget(self, uid: str) -> None: ...
    def add_expense(self, e: Expense) -> Expense: ...
    def get_expense(self, eid: str) -> Optional[Expense]: ...
    def list_expenses(self, uid: str) -> list[Expense]: ...
    def delete_expense(self, eid: str) -> bool: ...
    def add_message(self, m: ChatMessage) -> ChatMessage: ...
    def list_messages(self, fid: str, after: Optional[str] = None, limit: int = 200) -> list[ChatMessage]: ...
    def get_message(self, fid: str, mid: str) -> Optional[ChatMessage]: ...
    def save_message(self, m: ChatMessage) -> ChatMessage: ...
    def save_media(self, meta: MediaMeta, data: bytes) -> MediaMeta: ...
    def get_media(self, mid: str) -> Optional[tuple[MediaMeta, bytes]]: ...
    def delete_media(self, mid: str) -> None: ...
    def get_chat_reads(self, fid: str) -> dict[str, str]: ...
    def add_comment(self, c: Comment) -> Comment: ...
    def list_comments(self, rid: str) -> list[Comment]: ...
    def get_comment(self, rid: str, cid: str) -> Optional[Comment]: ...
    def delete_comment(self, rid: str, cid: str) -> bool: ...
    def save_chat_reads(self, fid: str, reads: dict[str, str]) -> None: ...


class MemoryStore:
    def __init__(self) -> None:
        self.reminders: dict[str, Reminder] = {}
        self.families: dict[str, Family] = {}
        self.profiles: dict[str, Profile] = {}
        self.budgets: dict[str, Budget] = {}
        self.expenses: dict[str, Expense] = {}
        self.messages: dict[str, dict[str, ChatMessage]] = {}   # family id -> message id -> message
        self.media: dict[str, tuple[MediaMeta, bytes]] = {}
        self.chat_reads: dict[str, dict[str, str]] = {}
        self.comments: dict[str, dict[str, Comment]] = {}   # reminder id -> comment id -> comment

    # reminders
    def add_reminder(self, r: Reminder) -> Reminder:
        self.reminders[r.id] = r
        return r

    def get_reminder(self, rid: str) -> Optional[Reminder]:
        return self.reminders.get(rid)

    def list_reminders(self, uid: str) -> list[Reminder]:
        fids = {f.id for f in self.user_families(uid)}
        return [
            r for r in self.reminders.values()
            if r.owner == uid or (r.visibility == "shared" and r.family_id in fids)
        ]

    def update_reminder(self, rid: str, changes: dict) -> Optional[Reminder]:
        r = self.reminders.get(rid)
        if not r:
            return None
        updated = Reminder.model_validate({**r.model_dump(), **changes})  # re-validates nested place
        self.reminders[rid] = updated
        return updated

    def delete_reminder(self, rid: str) -> bool:
        return self.reminders.pop(rid, None) is not None

    # families
    def create_family(self, name: str, owner: str) -> Family:
        f = Family(id=new_id(), name=name, owner=owner, members={owner: "owner"})
        self.families[f.id] = f
        return f

    def get_family(self, fid: str) -> Optional[Family]:
        return self.families.get(fid)

    def add_member(self, fid: str, uid: str, role: str) -> Optional[Family]:
        f = self.families.get(fid)
        if not f:
            return None
        f.members[uid] = role
        return f

    def user_families(self, uid: str) -> list[Family]:
        return [f for f in self.families.values() if uid in f.members]

    # profiles
    def get_profile(self, uid: str) -> Profile:
        return self.profiles.get(uid) or Profile(uid=uid)

    def save_profile(self, p: Profile) -> Profile:
        self.profiles[p.uid] = p
        return p

    def whatsapp_profiles(self) -> list[Profile]:
        return [p for p in self.profiles.values() if p.phone and p.phone_verified]

    # account deletion
    def save_family(self, f: Family) -> Family:
        self.families[f.id] = f
        return f

    def delete_family(self, fid: str) -> None:
        self.families.pop(fid, None)

    def delete_profile(self, uid: str) -> None:
        self.profiles.pop(uid, None)

    # budget (private: only the owner ever sees it)
    def get_budget(self, uid: str) -> Budget:
        return self.budgets.get(uid) or Budget(uid=uid)

    def save_budget(self, b: Budget) -> Budget:
        self.budgets[b.uid] = b
        return b

    def delete_budget(self, uid: str) -> None:
        self.budgets.pop(uid, None)

    def add_expense(self, e: Expense) -> Expense:
        self.expenses[e.id] = e
        return e

    def get_expense(self, eid: str) -> Optional[Expense]:
        return self.expenses.get(eid)

    def list_expenses(self, uid: str) -> list[Expense]:
        return [e for e in self.expenses.values() if e.owner == uid]

    def delete_expense(self, eid: str) -> bool:
        return self.expenses.pop(eid, None) is not None

    # family chat
    def add_message(self, m: ChatMessage) -> ChatMessage:
        m.updated = m.updated or m.created
        self.messages.setdefault(m.family_id, {})[m.id] = m
        return m

    def list_messages(self, fid: str, after: Optional[str] = None, limit: int = 200) -> list[ChatMessage]:
        if after:
            ms = sorted((m for m in self.messages.get(fid, {}).values() if (m.updated or m.created) > after),
                        key=lambda m: m.updated or m.created)
            return ms[:limit]
        ms = sorted(self.messages.get(fid, {}).values(), key=lambda m: m.created)
        return ms[-limit:]

    def get_message(self, fid: str, mid: str) -> Optional[ChatMessage]:
        return self.messages.get(fid, {}).get(mid)

    def save_message(self, m: ChatMessage) -> ChatMessage:
        return self.add_message(m)

    def save_media(self, meta: MediaMeta, data: bytes) -> MediaMeta:
        self.media[meta.id] = (meta, data)
        return meta

    def get_media(self, mid: str) -> Optional[tuple[MediaMeta, bytes]]:
        return self.media.get(mid)

    def delete_media(self, mid: str) -> None:
        self.media.pop(mid, None)

    def get_chat_reads(self, fid: str) -> dict[str, str]:
        return dict(self.chat_reads.get(fid, {}))

    def save_chat_reads(self, fid: str, reads: dict[str, str]) -> None:
        self.chat_reads[fid] = dict(reads)

    # comments on items
    def add_comment(self, c: Comment) -> Comment:
        self.comments.setdefault(c.reminder_id, {})[c.id] = c
        return c

    def list_comments(self, rid: str) -> list[Comment]:
        return sorted(self.comments.get(rid, {}).values(), key=lambda c: c.created)

    def get_comment(self, rid: str, cid: str) -> Optional[Comment]:
        return self.comments.get(rid, {}).get(cid)

    def delete_comment(self, rid: str, cid: str) -> bool:
        return self.comments.get(rid, {}).pop(cid, None) is not None


_log = logging.getLogger("remino.db")


def _valid(model, docs, what: str) -> list:
    """Validate each Firestore document; skip (and log) any that no longer match the model,
    so one bad record cannot stop a whole screen from loading."""
    out = []
    for d in docs:
        try:
            data = d.to_dict() or {}
            data.pop("member_uids", None)
            out.append(model.model_validate(data))
        except Exception as e:  # noqa: BLE001 - logged with the document id
            _log.warning("Skipped broken %s %s: %s", what, getattr(d, "id", "?"), e)
    return out


class FirestoreStore:
    """Firestore backend. NOTE: written to the same interface as MemoryStore but
    not yet exercised against a live project - Member 1 should test it."""

    def __init__(self) -> None:
        from firebase_admin import firestore

        from .firebase_init import init_firebase

        init_firebase()
        self.db = firestore.client()

    def _rem(self, snap) -> Optional[Reminder]:
        return Reminder.model_validate(snap.to_dict()) if snap.exists else None

    def add_reminder(self, r: Reminder) -> Reminder:
        self.db.collection("reminders").document(r.id).set(r.model_dump(mode="json"))
        return r

    def get_reminder(self, rid: str) -> Optional[Reminder]:
        return self._rem(self.db.collection("reminders").document(rid).get())

    def list_reminders(self, uid: str) -> list[Reminder]:
        col = self.db.collection("reminders")
        out = {d.id: d for d in col.where("owner", "==", uid).stream()}
        for fam in self.user_families(uid):
            q = col.where("family_id", "==", fam.id).where("visibility", "==", "shared")
            out.update({d.id: d for d in q.stream()})
        return _valid(Reminder, out.values(), "reminder")

    def update_reminder(self, rid: str, changes: dict) -> Optional[Reminder]:
        r = self.get_reminder(rid)
        if not r:
            return None
        return self.add_reminder(Reminder.model_validate({**r.model_dump(), **changes}))

    def delete_reminder(self, rid: str) -> bool:
        ref = self.db.collection("reminders").document(rid)
        existed = ref.get().exists
        ref.delete()
        return existed

    def _fam_write(self, f: Family) -> Family:
        data = f.model_dump(mode="json")
        data["member_uids"] = list(f.members.keys())  # enables array_contains queries
        self.db.collection("family_circles").document(f.id).set(data)
        return f

    def create_family(self, name: str, owner: str) -> Family:
        return self._fam_write(Family(id=new_id(), name=name, owner=owner, members={owner: "owner"}))

    def get_family(self, fid: str) -> Optional[Family]:
        snap = self.db.collection("family_circles").document(fid).get()
        if not snap.exists:
            return None
        d = snap.to_dict()
        d.pop("member_uids", None)
        return Family.model_validate(d)

    def add_member(self, fid: str, uid: str, role: str) -> Optional[Family]:
        f = self.get_family(fid)
        if not f:
            return None
        f.members[uid] = role
        return self._fam_write(f)

    def user_families(self, uid: str) -> list[Family]:
        q = self.db.collection("family_circles").where("member_uids", "array_contains", uid)
        return _valid(Family, q.stream(), "family circle")

    def get_profile(self, uid: str) -> Profile:
        snap = self.db.collection("profiles").document(uid).get()
        return Profile(**snap.to_dict()) if snap.exists else Profile(uid=uid)

    def save_profile(self, p: Profile) -> Profile:
        self.db.collection("profiles").document(p.uid).set(p.model_dump(mode="json"))
        return p

    def whatsapp_profiles(self) -> list[Profile]:
        snaps = self.db.collection("profiles").where("phone_verified", "==", True).stream()
        return [Profile(**s.to_dict()) for s in snaps]

    # account deletion
    def save_family(self, f: Family) -> Family:
        return self._fam_write(f)

    def delete_family(self, fid: str) -> None:
        self.db.collection("family_circles").document(fid).delete()

    def delete_profile(self, uid: str) -> None:
        self.db.collection("profiles").document(uid).delete()

    # budget: one document per person in "budgets", spending in "expenses" (owner field)
    def get_budget(self, uid: str) -> Budget:
        snap = self.db.collection("budgets").document(uid).get()
        return Budget(**snap.to_dict()) if snap.exists else Budget(uid=uid)

    def save_budget(self, b: Budget) -> Budget:
        self.db.collection("budgets").document(b.uid).set(b.model_dump(mode="json"))
        return b

    def delete_budget(self, uid: str) -> None:
        self.db.collection("budgets").document(uid).delete()

    def add_expense(self, e: Expense) -> Expense:
        self.db.collection("expenses").document(e.id).set(e.model_dump(mode="json"))
        return e

    def get_expense(self, eid: str) -> Optional[Expense]:
        snap = self.db.collection("expenses").document(eid).get()
        return Expense.model_validate(snap.to_dict()) if snap.exists else None

    def list_expenses(self, uid: str) -> list[Expense]:
        q = self.db.collection("expenses").where("owner", "==", uid)
        return _valid(Expense, q.stream(), "expense")

    def delete_expense(self, eid: str) -> bool:
        ref = self.db.collection("expenses").document(eid)
        existed = ref.get().exists
        ref.delete()
        return existed

    # family chat: families/{fid}/messages; private chats: dms/{key}/messages (ordered by "created", no extra index needed).
    # Photos, videos and voice notes go in media/{id} + media/{id}/chunks/{n}: a Firestore
    # document holds at most 1 MB, so a file is split into 900 KB pieces.
    CHUNK = 900_000

    def _conv(self, key: str):
        # A private chat (key "<fid>__dm__<uid>__<uid>") lives in dms/{key}; the family chat in families/{fid}.
        return self.db.collection("dms" if "__dm__" in key else "families").document(key)

    def _msgs(self, fid: str):
        return self._conv(fid).collection("messages")

    def add_message(self, m: ChatMessage) -> ChatMessage:
        m.updated = m.updated or m.created
        self._msgs(m.family_id).document(m.id).set(m.model_dump(mode="json"))
        return m

    def list_messages(self, fid: str, after: Optional[str] = None, limit: int = 200) -> list[ChatMessage]:
        from google.cloud import firestore as gfs

        q = self._msgs(fid)
        if after:
            # Changes since a time: new messages, reactions and deletions all set "updated".
            q = q.where("updated", ">", after).order_by("updated").limit(limit)
            return _valid(ChatMessage, q.stream(), "chat message")
        q = q.order_by("created", direction=gfs.Query.DESCENDING).limit(limit)
        return list(reversed(_valid(ChatMessage, q.stream(), "chat message")))

    def get_message(self, fid: str, mid: str) -> Optional[ChatMessage]:
        snap = self._msgs(fid).document(mid).get()
        return ChatMessage.model_validate(snap.to_dict()) if snap.exists else None

    def save_message(self, m: ChatMessage) -> ChatMessage:
        return self.add_message(m)

    def get_chat_reads(self, fid: str) -> dict[str, str]:
        snap = self._conv(fid).collection("meta").document("reads").get()
        return dict((snap.to_dict() or {}).get("reads", {})) if snap.exists else {}

    def save_chat_reads(self, fid: str, reads: dict[str, str]) -> None:
        self._conv(fid).collection("meta").document("reads").set({"reads": reads})

    # comments on items: reminders/{rid}/comments
    def _comments(self, rid: str):
        return self.db.collection("reminders").document(rid).collection("comments")

    def add_comment(self, c: Comment) -> Comment:
        self._comments(c.reminder_id).document(c.id).set(c.model_dump(mode="json"))
        return c

    def list_comments(self, rid: str) -> list[Comment]:
        return sorted(_valid(Comment, self._comments(rid).limit(300).stream(), "comment"), key=lambda c: c.created)

    def get_comment(self, rid: str, cid: str) -> Optional[Comment]:
        snap = self._comments(rid).document(cid).get()
        return Comment.model_validate(snap.to_dict()) if snap.exists else None

    def delete_comment(self, rid: str, cid: str) -> bool:
        ref = self._comments(rid).document(cid)
        existed = ref.get().exists
        ref.delete()
        return existed

    def save_media(self, meta: MediaMeta, data: bytes) -> MediaMeta:
        doc = self.db.collection("media").document(meta.id)
        pieces = [data[i:i + self.CHUNK] for i in range(0, len(data), self.CHUNK)] or [b""]
        meta.chunks = len(pieces)
        for n, piece in enumerate(pieces):
            doc.collection("chunks").document(str(n)).set({"n": n, "data": piece})
        doc.set(meta.model_dump(mode="json"))  # written last: the file is complete once this exists
        return meta

    def get_media(self, mid: str) -> Optional[tuple[MediaMeta, bytes]]:
        doc = self.db.collection("media").document(mid)
        snap = doc.get()
        if not snap.exists:
            return None
        meta = MediaMeta.model_validate(snap.to_dict())
        parts = sorted((c.to_dict() for c in doc.collection("chunks").stream()), key=lambda c: c["n"])
        return meta, b"".join(bytes(c["data"]) for c in parts)

    def delete_media(self, mid: str) -> None:
        doc = self.db.collection("media").document(mid)
        for c in doc.collection("chunks").stream():
            c.reference.delete()
        doc.delete()


_store: Optional[Store] = None


def get_store() -> Store:
    global _store
    if _store is None:
        _store = FirestoreStore() if settings.STORE == "firestore" else MemoryStore()
    return _store


def reset_store_for_tests() -> None:
    global _store
    _store = MemoryStore()
