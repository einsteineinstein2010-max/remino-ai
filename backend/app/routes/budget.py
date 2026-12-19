"""Monthly budget: set limits, add spending (typed or read from a bill), see where to cut back.

A budget and its spending are private: only the owner can read or change them.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from ..auth import current_user
from ..db import Store, get_store, new_id, now
from ..models import Budget, BudgetIn, BudgetSummary, Expense, ExpenseIn, ExpenseResult, ReceiptScan
from ..services import budget as svc
from ..services import receipt
from ..services.notifier import deliver, record

router = APIRouter(prefix="/budget", tags=["budget"])
ALLOWED = {"image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"}


def _summary(store: Store, uid: str, month: Optional[str] = None) -> BudgetSummary:
    try:
        return svc.summary(store.get_budget(uid), store.list_expenses(uid), store.list_reminders(uid), month)
    except ValueError as e:
        raise HTTPException(422, str(e))


@router.get("", response_model=BudgetSummary)
def get_budget(month: Optional[str] = None, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """This month (or ?month=2026-10): limit, spent, left, each category, spending and tips."""
    return _summary(store, uid, month)


@router.put("", response_model=BudgetSummary)
def set_budget(body: BudgetIn, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Set the monthly limit (0 turns the budget off), category limits and the warning level."""
    store.save_budget(Budget(uid=uid, monthly_limit=body.monthly_limit, limits=body.limits, alert_at=body.alert_at))
    return _summary(store, uid)


@router.post("/expenses", response_model=ExpenseResult, status_code=201)
def add_expense(body: ExpenseIn, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    """Save spending. Returns alerts when it brings the month, or its category, near or over a limit."""
    spent_on = body.spent_on or svc.today_ist().isoformat()
    try:
        datetime.strptime(spent_on, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(422, "spent_on is not a real date")
    month = spent_on[:7]
    before = _summary(store, uid, month)
    e = store.add_expense(Expense(id=new_id(), owner=uid, title=body.title, amount=round(body.amount, 2),
                                  category=body.category, spent_on=spent_on, source=body.source, created_at=now()))
    after = _summary(store, uid, month)
    alerts = svc.alerts(before, after, e.category)
    if alerts:
        _whatsapp(store, uid, [a.text for a in alerts])
    return ExpenseResult(expense=e, alerts=alerts, summary=after)


@router.delete("/expenses/{eid}", response_model=BudgetSummary)
def delete_expense(eid: str, uid: str = Depends(current_user), store: Store = Depends(get_store)):
    e = store.get_expense(eid)
    if not e or e.owner != uid:
        raise HTTPException(404, "Spending not found")
    store.delete_expense(eid)
    return _summary(store, uid, e.spent_on[:7])


@router.post("/scan", response_model=ReceiptScan)
async def scan_bill(file: UploadFile = File(...), uid: str = Depends(current_user)):
    """Photo or PDF of a bill -> shop, total, date and category, for the user to check. Saves nothing."""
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
    return receipt.scan(data, ctype)


def _whatsapp(store: Store, uid: str, texts: list[str]) -> None:
    """Budget alerts also go to WhatsApp when a number is linked. Never fails the request."""
    try:
        p = store.get_profile(uid)
        at = datetime.now(timezone.utc)
        changed = False
        if p.phone and p.phone_verified and p.wa_reminders:
            for t in texts:
                record(p, t, deliver(p, t, at), at)
            changed = True
        if changed:
            store.save_profile(p)
    except Exception:
        pass
