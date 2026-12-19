"""Monthly budget: limits, spending, alerts and "where to cut back".

Everything here is plain arithmetic on the person's own records, so every number and
every suggestion can be explained and checked. No AI is used (the AI only reads photos
of bills, in receipt.py, and the person approves what it read).

  status   ok    under `alert_at` % of the limit (80 % unless changed)
           near  at or above `alert_at` %
           over  more than the limit
  alerts   sent when adding spending moves the month total, or that spending's category,
           up a level (ok -> near, near -> over). The phone shows them at once, and they also
           go to WhatsApp when a number is linked.
  tips     rule-based, each with the numbers it came from:
           over      a category (or the whole budget) is past its limit
           pace      at this month's daily average, month-end spending passes the limit
           near      a category is close to its limit
           rise      a category is up at least ₹500 and 25 % on the same days of last month
           small     5 or more small spends (≤ ₹300) in one category
           subscriptions  paid subscriptions saved in Remino, and the dearest one
           biggest   only when nothing else applies: the largest category
"""
from __future__ import annotations

import calendar
from datetime import date, datetime, timezone
from typing import Optional

from ..models import (BUDGET_CATS, Budget, BudgetAlert, BudgetLine, BudgetSummary, BudgetTip, Expense,
                      Reminder)
from .radar import IST

SMALL = 300
MAX_TIPS = 4
LEVEL = {"none": 0, "ok": 1, "near": 2, "over": 3}
ORDER = {"over": 0, "pace": 1, "near": 2, "rise": 3, "small": 4, "subscriptions": 5, "biggest": 6}


def today_ist(now: Optional[datetime] = None) -> date:
    return (now or datetime.now(timezone.utc)).astimezone(IST).date()


def rupees(x: float) -> str:
    """₹1,23,456 (Indian grouping, whole rupees)."""
    n = int(round(abs(x)))
    s = str(n)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts + [tail])
    return f"{'-' if x < 0 and n else ''}₹{s}"


def month_of(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def parse_month(m: Optional[str], today: date) -> tuple[int, int]:
    if not m:
        return today.year, today.month
    try:
        y, mo = (int(x) for x in m.split("-"))
        date(y, mo, 1)
        return y, mo
    except (ValueError, TypeError):
        raise ValueError("month must look like 2026-11")


def _prev(y: int, m: int) -> tuple[int, int]:
    return (y - 1, 12) if m == 1 else (y, m - 1)


def _status(spent: float, limit: Optional[float], alert_at: int) -> tuple[str, Optional[int], Optional[float]]:
    if not limit:
        return "none", None, None
    pct = int(round(spent / limit * 100))
    left = round(limit - spent, 2)
    if spent > limit:
        return "over", pct, left
    return ("near" if pct >= alert_at else "ok"), pct, left


def _in(e: Expense, y: int, m: int) -> bool:
    return e.spent_on.startswith(f"{y:04d}-{m:02d}")


def _monthly_subs(reminders: list[Reminder]) -> list[tuple[Reminder, float]]:
    from .subs import is_active, monthly_cost  # local import: subs imports radar too
    out = []
    for r in reminders:
        if is_active(r) and not (r.extra or {}).get("trial"):
            cost = monthly_cost(r)
            if cost > 0:
                out.append((r, cost))
    return sorted(out, key=lambda x: -x[1])


def summary(budget: Budget, expenses: list[Expense], reminders: Optional[list[Reminder]] = None,
            month: Optional[str] = None, now: Optional[datetime] = None) -> BudgetSummary:
    today = today_ist(now)
    y, m = parse_month(month, today)
    dim = calendar.monthrange(y, m)[1]
    is_current = (y, m) == (today.year, today.month)
    if is_current:
        days_left, elapsed = dim - today.day + 1, today.day
    elif (y, m) < (today.year, today.month):
        days_left, elapsed = 0, dim
    else:
        days_left, elapsed = dim, 0

    mine = sorted((e for e in expenses if _in(e, y, m)), key=lambda e: (e.spent_on, e.created_at), reverse=True)
    py, pm = _prev(y, m)
    last = [e for e in expenses if _in(e, py, pm)]
    spent = round(sum(e.amount for e in mine), 2)
    limit = budget.monthly_limit or 0
    status, pct, left = _status(spent, limit, budget.alert_at)
    per_day = round(max(left or 0, 0) / days_left, 2) if (limit and is_current and days_left) else None
    projected = round(spent / elapsed * dim, 2) if (is_current and elapsed >= 3 and spent > 0) else None

    lines: list[BudgetLine] = []
    for key, label in BUDGET_CATS.items():
        items = [e for e in mine if e.category == key]
        s = round(sum(e.amount for e in items), 2)
        cap = budget.limits.get(key)
        if not items and not cap:
            continue
        st, p, lf = _status(s, cap, budget.alert_at)
        lines.append(BudgetLine(key=key, label=label, spent=s, limit=cap, left=lf, pct=p, status=st,
                                share=int(round(s / spent * 100)) if spent else 0, count=len(items)))
    lines.sort(key=lambda ln: (-ln.spent, -(ln.limit or 0)))

    out = BudgetSummary(
        month=f"{y:04d}-{m:02d}", label=date(y, m, 1).strftime("%B %Y"), is_current=is_current,
        monthly_limit=limit, alert_at=budget.alert_at, limits=dict(budget.limits),
        spent=spent, left=left, pct=pct, status=status, days_left=days_left, per_day=per_day,
        projected=projected, last_month_spent=round(sum(e.amount for e in last), 2),
        categories=lines, expenses=mine, tips=[],
    )
    if is_current:
        out.tips = tips(out, mine, last, reminders or [], elapsed, dim, date(y, m, 1))
    return out


def tips(s: BudgetSummary, mine: list[Expense], last: list[Expense], reminders: list[Reminder],
         elapsed: int, dim: int, first: date) -> list[BudgetTip]:
    """Where to cut back, most useful first. Pure (tested)."""
    out: list[BudgetTip] = []
    nd = date(first.year + (first.month == 12), first.month % 12 + 1, 1)
    nxt = f"1 {nd.strftime('%B')}"  # no %-d: it does not work on Windows

    for ln in s.categories:
        if ln.status == "over":
            out.append(BudgetTip(kind="over", category=ln.key, save=round(-ln.left, 2),
                                 title=f"{ln.label} is {rupees(-ln.left)} over its limit",
                                 detail=f"You set {rupees(ln.limit)} and have spent {rupees(ln.spent)}. "
                                        f"Hold off on {ln.label.lower()} until {nxt} so it does not grow."))
    if s.status == "over" and not any(t.kind == "over" for t in out):
        top = s.categories[0] if s.categories else None
        out.append(BudgetTip(kind="over", save=round(-s.left, 2),
                             title=f"You are {rupees(-s.left)} over this month's budget",
                             detail="Spend only on essentials until " + nxt + "."
                                    + (f" Your biggest spend was {top.label.lower()} ({rupees(top.spent)})." if top else "")))

    if s.projected and s.monthly_limit and s.projected > s.monthly_limit and s.status != "over":
        over_by = s.projected - s.monthly_limit
        out.append(BudgetTip(kind="pace", save=round(over_by, 2),
                             title=f"At this pace you will spend {rupees(s.projected)} this month",
                             detail=f"That is {rupees(over_by)} more than your {rupees(s.monthly_limit)} budget. "
                                    f"Keep to about {rupees(s.per_day or 0)} a day for the next {s.days_left} days."))

    for ln in s.categories:
        if ln.status == "near" and s.days_left:
            out.append(BudgetTip(kind="near", category=ln.key,
                                 title=f"{ln.label}: only {rupees(ln.left)} left",
                                 detail=f"{ln.pct}% of its {rupees(ln.limit)} limit is used with {s.days_left} "
                                        f"{'day' if s.days_left == 1 else 'days'} to go. "
                                        f"Keep it near {rupees(ln.left / s.days_left)} a day."))

    for key, label in BUDGET_CATS.items():
        now_c = sum(e.amount for e in mine if e.category == key)
        then_c = sum(e.amount for e in last if e.category == key and int(e.spent_on[8:10]) <= elapsed)
        diff = now_c - then_c
        if then_c > 0 and diff >= 500 and now_c >= then_c * 1.25:
            out.append(BudgetTip(kind="rise", category=key, save=round(diff, 2),
                                 title=f"{label} is up {rupees(diff)} on last month",
                                 detail=f"{rupees(now_c)} so far, against {rupees(then_c)} by this day last month."))

    for key, label in BUDGET_CATS.items():
        small = [e for e in mine if e.category == key and e.amount <= SMALL]
        if len(small) >= 5:
            total = sum(e.amount for e in small)
            out.append(BudgetTip(kind="small", category=key, save=round(total / 2, 2),
                                 title=f"{len(small)} small {label.lower()} spends add up to {rupees(total)}",
                                 detail=f"Each was {rupees(SMALL)} or less. Skipping half of them would save about {rupees(total / 2)}."))

    subs = _monthly_subs(reminders)
    total = sum(c for _, c in subs)
    if subs and (len(subs) >= 2 or total >= 300):
        dearest, cost = subs[0]
        out.append(BudgetTip(kind="subscriptions", save=round(cost, 2),
                             title=f"Subscriptions cost {rupees(total)} a month",
                             detail=f"{len(subs)} {'is' if len(subs) == 1 else 'are'} running. "
                                    f"Cancelling {dearest.title} would save {rupees(cost)} a month."))

    if not out and s.categories and s.spent > 0:
        top = s.categories[0]
        out.append(BudgetTip(kind="biggest", category=top.key,
                             title=f"{top.label} is your biggest spend",
                             detail=f"{rupees(top.spent)}, {top.share}% of this month. "
                                    + ("A limit for it is set, and you are within it." if top.limit
                                       else "Set a limit for it to be warned sooner.")))

    out.sort(key=lambda t: (ORDER[t.kind], -(t.save or 0)))
    return out[:MAX_TIPS]


def alerts(before: BudgetSummary, after: BudgetSummary, category: str) -> list[BudgetAlert]:
    """Alerts for spending that moved the month, or its category, up a level. Pure (tested)."""
    if not after.is_current:
        return []
    out: list[BudgetAlert] = []
    if LEVEL[after.status] > LEVEL[before.status] and after.status in ("near", "over"):
        if after.status == "over":
            text = (f"Budget alert: you are {rupees(-after.left)} over your {rupees(after.monthly_limit)} budget "
                    f"for {after.label}. Open Budget in Remino to see where to cut back.")
        else:
            text = (f"Budget alert: {after.pct}% of your {rupees(after.monthly_limit)} monthly budget is used. "
                    f"{rupees(after.left)} left for {after.days_left} {'day' if after.days_left == 1 else 'days'}.")
        out.append(BudgetAlert(level=after.status, scope="total", text=text))
    b = next((ln for ln in before.categories if ln.key == category), None)
    a = next((ln for ln in after.categories if ln.key == category), None)
    if a and a.status in ("near", "over") and LEVEL[a.status] > LEVEL[b.status if b else "none"]:
        if a.status == "over":
            text = f"{a.label} is {rupees(-a.left)} over its {rupees(a.limit)} limit this month."
        else:
            text = f"{a.label} has used {a.pct}% of its {rupees(a.limit)} limit. {rupees(a.left)} left this month."
        out.append(BudgetAlert(level=a.status, scope=category, text=text))
    return out
