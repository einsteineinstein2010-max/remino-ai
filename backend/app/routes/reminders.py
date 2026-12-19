from typing import Optional

from fastapi import APIRouter, Depends, HTTPException

from ..auth import current_user
from ..db import Store, get_store, new_id, now
from ..models import DEFAULT_OFFSETS, Reminder, ReminderIn, ReminderPatch
from ..services.radar import due_utc

router = APIRouter(prefix="/reminders", tags=["reminders"])


def family_role(store: Store, family_id: Optional[str], uid: str) -> Optional[str]:
    if not family_id:
        return None
    fam = store.get_family(family_id)
    return fam.members.get(uid) if fam else None


def can_edit(store: Store, r: Reminder, uid: str) -> bool:
    if r.owner == uid:
        return True
    return r.visibility == "shared" and family_role(store, r.family_id, uid) in ("owner", "member")


def can_view(store: Store, r: Reminder, uid: str) -> bool:
    return r.owner == uid or (r.visibility == "shared" and family_role(store, r.family_id, uid) is not None)


def build_reminder(store: Store, data: ReminderIn, uid: str) -> Reminder:
    """Validate sharing rules and fill defaults. Used by POST /reminders and /extract/confirm."""
    if data.visibility == "shared":
        if family_role(store, data.family_id, uid) not in ("owner", "member"):
            raise HTTPException(403, "You must be a member of this family circle to share items with it")
    if data.assignee and data.assignee != uid:
        fam = store.get_family(data.family_id) if data.family_id else None
        if data.visibility != "shared" or not fam or data.assignee not in fam.members:
            raise HTTPException(422, "You can only assign shared items to people in your family circle")
    offsets = data.reminder_offsets_min
    if offsets is None:
        offsets = DEFAULT_OFFSETS.get(data.category, [1440])
    fields = data.model_dump()
    fields["reminder_offsets_min"] = offsets
    return Reminder(id=new_id(), owner=uid, created_at=now(), status="pending", **fields)


@router.post("", response_model=Reminder, status_code=201)
def create_reminder(body: ReminderIn, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    return store.add_reminder(build_reminder(store, body, uid))


@router.get("", response_model=list[Reminder])
def timeline(
    status: Optional[str] = None,
    category: Optional[str] = None,
    uid: str = Depends(current_user),
    store: Store = Depends(get_store),
):
    """The Timeline: everything visible to the user, soonest first. Undated items go last."""
    items = store.list_reminders(uid)
    if status:
        items = [r for r in items if r.status == status]
    if category:
        items = [r for r in items if r.category == category]
    far = due_utc  # alias for readability below
    items.sort(key=lambda r: (far(r) is None, far(r) or r.created_at))
    return items


@router.patch("/{rid}", response_model=Reminder)
def update_reminder(rid: str, body: ReminderPatch, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    r = store.get_reminder(rid)
    if not r or not can_view(store, r, uid):
        raise HTTPException(404, "Reminder not found")
    if not can_edit(store, r, uid):
        raise HTTPException(403, "You can view this item but not change it")
    changes = body.model_dump(exclude_unset=True)
    if "amount" in changes:
        amt = changes.pop("amount")
        extra = dict(r.extra or {})
        if amt:
            extra["amount"] = int(amt) if amt == int(amt) else round(amt, 2)
        else:
            extra.pop("amount", None)
        changes["extra"] = extra
    if changes.get("assignee"):
        fam = store.get_family(r.family_id) if r.family_id else None
        if changes["assignee"] != r.owner and (not fam or changes["assignee"] not in fam.members):
            raise HTTPException(422, "You can only assign items to people in the family circle")
    # Family lists: ticking a shopping item means it was bought, so it moves to In stock;
    # ticking an In-stock item means it ran out, so it goes back on the shopping list.
    if r.family_id and changes.get("status") == "done" and r.category in ("grocery", "inventory"):
        changes["category"] = "inventory" if r.category == "grocery" else "grocery"
        changes["status"] = "pending"
    # Only the owner may change who can see an item.
    if "visibility" in changes and r.owner != uid:
        raise HTTPException(403, "Only the owner can change sharing")
    return store.update_reminder(rid, changes)


@router.delete("/{rid}", status_code=204)
def delete_reminder(rid: str, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    r = store.get_reminder(rid)
    if not r or not can_view(store, r, uid):
        raise HTTPException(404, "Reminder not found")
    # Shared shopping and stock lists belong to the whole household: members may remove items.
    shared_list = r.visibility == "shared" and r.category in ("grocery", "inventory") and family_role(store, r.family_id, uid) in ("owner", "member")
    if r.owner != uid and not shared_list:
        raise HTTPException(403, "Only the owner can delete this item")
    if (r.extra or {}).get("comments"):
        for c in store.list_comments(rid):   # Firestore keeps sub-collections, so remove the comments too
            store.delete_comment(rid, c.id)
    store.delete_reminder(rid)
