"""Life Admin Score: a simple overview of how up to date the user's records are.

Starts at 100 and takes points off for things that need attention, so every point lost
can be explained and fixed. Uses only the user's own saved items. Illustrative only.

  Tasks done in the last 30 days      up to -20 (in proportion to what was missed)
  Unpaid bills past their due date    -10 each, up to -30
  Other overdue items                 -6 each, up to -24
  Documents expiring within 30 days   -4 each, up to -12
  Products needing attention          -2 each, up to -10
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from ..models import LifeScore, Reminder, ScorePart
from .radar import IST, due_utc

LISTS = {"grocery", "inventory", "memory"}
BILLS = {"bill", "subscription"}
DOCS = {"document", "renewal", "vehicle"}
PRODUCTS = {"food_expiry", "warranty", "return"}


def _local_date(r: Reminder):
    return due_utc(r).astimezone(IST).date()


def life_score(reminders: list[Reminder], now: Optional[datetime] = None) -> LifeScore:
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(IST).date()
    items = [r for r in reminders if r.category not in LISTS and not r.recurrence and r.due_at and r.status != "dismissed"]

    tasks = [r for r in items if r.category not in BILLS | DOCS | PRODUCTS and today - timedelta(days=30) <= _local_date(r) <= today]
    tasks_done = sum(r.status == "done" for r in tasks)
    bills = [r for r in items if r.category in BILLS and today - timedelta(days=60) <= _local_date(r) <= today]
    bills_paid = sum(r.status == "done" for r in bills)

    pending = [r for r in items if r.status == "pending"]
    overdue = [r for r in pending if due_utc(r) < now]
    unpaid = [r for r in overdue if r.category in BILLS]
    overdue_other = [r for r in overdue if r.category not in BILLS | PRODUCTS | DOCS]
    soon = [r for r in pending if now <= due_utc(r) and _local_date(r) <= today + timedelta(days=7)]
    docs = [r for r in pending if r.category in DOCS and _local_date(r) <= today + timedelta(days=30)]
    products = [r for r in pending if (r.category == "food_expiry" and _local_date(r) <= today + timedelta(days=2))
                or (r.category in ("warranty", "return") and _local_date(r) <= today + timedelta(days=30))]

    parts: list[ScorePart] = []
    if tasks and tasks_done < len(tasks):
        parts.append(ScorePart(label=f"{len(tasks) - tasks_done} of {len(tasks)} recent tasks not done", points=round(20 * (1 - tasks_done / len(tasks)))))
    if unpaid:
        parts.append(ScorePart(label=f"{len(unpaid)} unpaid bill{'s' if len(unpaid) != 1 else ''} past the due date", points=min(30, 10 * len(unpaid))))
    if overdue_other:
        parts.append(ScorePart(label=f"{len(overdue_other)} overdue item{'s' if len(overdue_other) != 1 else ''}", points=min(24, 6 * len(overdue_other))))
    if docs:
        parts.append(ScorePart(label=f"{len(docs)} document{'s' if len(docs) != 1 else ''} expiring within 30 days", points=min(12, 4 * len(docs))))
    if products:
        parts.append(ScorePart(label=f"{len(products)} product{'s' if len(products) != 1 else ''} needing attention", points=min(10, 2 * len(products))))
    parts = [p for p in parts if p.points > 0]
    score = max(0, min(100, 100 - sum(p.points for p in parts)))

    tips: list[str] = []
    for r in sorted(unpaid, key=due_utc)[:2]:
        tips.append(f"Pay {r.title} and mark it done (+10)")
    for r in sorted(overdue_other, key=due_utc)[:2]:
        tips.append(f"Finish or reschedule {r.title} (+6)")
    for r in sorted(docs, key=due_utc)[:1]:
        tips.append(f"Renew {r.title} before {_local_date(r).strftime('%d %b')} (+4)")

    return LifeScore(
        score=score, tasks_done=tasks_done, tasks_total=len(tasks), bills_paid=bills_paid, bills_total=len(bills),
        pending_deadlines=len(soon), overdue=len(overdue), documents_expiring=len(docs), products_attention=len(products),
        deductions=parts, tips=tips[:4],
    )
