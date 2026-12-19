from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from ..auth import current_user
from ..db import Store, get_store
from ..models import CheckinRequest, CheckinResponse, Profile, ProfileUpdate, PublicProfile
from ..services.account import delete_account, delete_login
from ..services.streak import CheckinError, apply_checkin

router = APIRouter(tags=["profile"])


@router.get("/me", response_model=Profile)
def my_profile(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    return store.get_profile(uid)


@router.delete("/me")
def delete_me(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Delete this account: reminders, profile, WhatsApp number, circle membership and the login."""
    out = delete_account(store, uid)
    out["login_deleted"] = delete_login(uid)
    return out


@router.patch("/me", response_model=Profile)
def update_profile(body: ProfileUpdate, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    p = store.get_profile(uid)
    changes = body.model_dump(exclude_unset=True)
    if "display_name" in changes and changes["display_name"] is not None:
        p.display_name = changes["display_name"]
    if "photo" in changes:
        p.photo = changes["photo"] or None
    return store.save_profile(p)


@router.post("/me/checkin", response_model=CheckinResponse)
def checkin(body: CheckinRequest, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Answer "Did you do it?" for one routine on one day. Yes adds to the streak, No resets it."""
    r = store.get_reminder(body.routine_id)
    if not r or r.owner != uid:
        raise HTTPException(404, "Routine not found")
    try:
        day = date.fromisoformat(body.date)
    except ValueError:
        raise HTTPException(422, "Use a real date like 2026-11-19")
    p = store.get_profile(uid)
    try:
        out = apply_checkin(p, r, day, body.done, date.today())
    except CheckinError as e:
        raise HTTPException(422, str(e))
    if not out.already_answered:
        store.save_profile(p)
    return out


@router.get("/family/{fid}/profiles", response_model=dict[str, PublicProfile])
def family_profiles(fid: str, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Names and photos of everyone in a circle you belong to. Streaks stay private."""
    fam = store.get_family(fid)
    if not fam or uid not in fam.members:
        raise HTTPException(404, "Family circle not found")
    out = {}
    for m in fam.members:
        p = store.get_profile(m)
        out[m] = PublicProfile(display_name=p.display_name, photo=p.photo)
    return out
