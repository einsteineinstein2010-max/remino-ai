from fastapi import APIRouter, Depends, HTTPException

from ..auth import current_user
from ..db import Store, get_store
from ..models import Family, FamilyCreate, MemberAdd, Reminder
from ..services.radar import due_utc

router = APIRouter(prefix="/family", tags=["family"])


@router.post("", response_model=Family, status_code=201)
def create_family(body: FamilyCreate, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    return store.create_family(body.name, uid)


@router.get("", response_model=list[Family])
def my_families(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    return store.user_families(uid)


@router.post("/{fid}/members", response_model=Family)
def add_member(fid: str, body: MemberAdd, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Owner adds a member by uid. (Invite links/codes are a later phase.)"""
    fam = store.get_family(fid)
    if not fam or uid not in fam.members:
        raise HTTPException(404, "Family circle not found")
    if fam.members[uid] != "owner":
        raise HTTPException(403, "Only the owner can add members")
    return store.add_member(fid, body.uid, body.role)


@router.get("/{fid}/tasks", response_model=list[Reminder])
def shared_items(fid: str, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Shared tasks, bills and grocery items for the circle. Private items never appear here."""
    fam = store.get_family(fid)
    if not fam or uid not in fam.members:
        raise HTTPException(404, "Family circle not found")
    items = [r for r in store.list_reminders(uid) if r.family_id == fid and r.visibility == "shared"]
    items.sort(key=lambda r: (due_utc(r) is None, due_utc(r) or r.created_at))
    return items
