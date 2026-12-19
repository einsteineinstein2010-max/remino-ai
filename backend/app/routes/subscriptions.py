from fastapi import APIRouter, Depends, HTTPException

from ..auth import current_user
from ..db import Store, get_store
from ..models import Reminder, SubAction, SubSummary
from ..services import subs
from .reminders import can_edit, can_view

router = APIRouter(prefix="/subscriptions", tags=["subscriptions"])


@router.get("/summary", response_model=SubSummary)
def subscription_summary(uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Monthly and yearly totals, how many trials are running, what renews this week."""
    return subs.summary(store.list_reminders(uid))


@router.post("/{rid}/action", response_model=Reminder)
def subscription_action(rid: str, body: SubAction, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """renewed: move to the next renewal date. keep: a free trial becomes paid. cancel: stop reminding."""
    r = store.get_reminder(rid)
    if not r or not can_view(store, r, uid):
        raise HTTPException(404, "Subscription not found")
    if not can_edit(store, r, uid):
        raise HTTPException(403, "You can view this item but not change it")
    try:
        changes = subs.apply_action(r, body.action)
    except subs.SubError as e:
        raise HTTPException(422, str(e))
    return store.update_reminder(rid, changes)
