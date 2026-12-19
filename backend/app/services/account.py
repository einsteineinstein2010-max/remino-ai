"""Delete an account and everything Remino keeps about it.

What happens:
  - every reminder the person created is deleted (private ones and the ones they shared);
  - shared items they were asked to do go back to "Anyone";
  - they leave every family circle. A circle they own passes to the next member
    (a member before a guest); a circle with nobody else in it is deleted;
  - their budget and every spending entry are deleted;
  - their family chat messages, photos, videos and voice notes are deleted;
  - their profile (name, photo, streak, WhatsApp number) is deleted;
  - with Firebase sign-in, their login is deleted too, so the email can sign up again.
"""
from __future__ import annotations

import logging

from ..db import Store
from . import otp

log = logging.getLogger("remino.account")


def delete_account(store: Store, uid: str) -> dict:
    families = store.user_families(uid)
    fids = {f.id for f in families}
    removed = 0
    for r in store.list_reminders(uid):
        if r.owner == uid:
            store.delete_reminder(r.id)
            removed += 1
        elif r.assignee == uid and r.family_id in fids:
            store.update_reminder(r.id, {"assignee": None})

    # Family chat: their photos, videos and voice notes are deleted, and their messages show
    # as "deleted" to the others.
    for f in families:
        for m in store.list_messages(f.id, limit=100_000):
            if m.sender == uid and not m.deleted:
                if m.media_id:
                    store.delete_media(m.media_id)
                m.text, m.media_id, m.deleted = "", None, True
                store.save_message(m)

    left = 0
    for f in families:
        others = {m: role for m, role in f.members.items() if m != uid}
        if not others:
            for r in store.list_reminders(uid):  # nobody else can see these any more
                if r.family_id == f.id:
                    store.delete_reminder(r.id)
            store.delete_family(f.id)
        else:
            f.members = others
            if f.owner == uid:
                f.owner = next((m for m, role in others.items() if role == "member"), next(iter(others)))
                f.members[f.owner] = "owner"
            store.save_family(f)
        left += 1

    spending = 0
    for e in store.list_expenses(uid):
        store.delete_expense(e.id)
        spending += 1
    store.delete_budget(uid)

    store.delete_profile(uid)
    otp.forget(uid)
    return {"reminders_deleted": removed, "circles_left": left, "spending_deleted": spending}


def delete_login(uid: str) -> bool:
    """Delete the Firebase sign-in for this person. False when there is none (dev mode)."""
    if uid.startswith("dev"):
        return False
    try:
        from firebase_admin import auth as fb_auth

        from ..firebase_init import init_firebase

        init_firebase()
        fb_auth.delete_user(uid)
        return True
    except Exception as e:  # the data is already gone; report but do not fail
        log.warning("Could not delete Firebase login: %s: %s", type(e).__name__, str(e)[:200])
        return False
