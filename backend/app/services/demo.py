"""Sample history for the hackathon demo (dev mode only). Dates are relative to today."""
from __future__ import annotations

from datetime import datetime, time, timedelta, timezone

import calendar

from ..db import new_id, now
from ..models import DEFAULT_OFFSETS, Budget, Expense, Reminder, ReminderIn
from .radar import IST


def _month_day(today, months_back: int, day: int):
    y, m = today.year, today.month - months_back
    while m <= 0:
        y, m = y - 1, m + 12
    return datetime(y, m, min(day, calendar.monthrange(y, m)[1]))


def seed(store, uid: str) -> int:
    today = datetime.now(timezone.utc).astimezone(IST).date()
    at = lambda d, h=10, mi=0: datetime.combine(d, time(h, mi))  # noqa: E731
    recharge_day = ((today.day + 3 - 1) % 28) + 1  # a few days ahead, so the prediction is useful
    items = [
        # two past mobile recharges around the same day -> "usually around the Nth"
        (ReminderIn(title="Mobile recharge", category="bill", due_at=_month_day(today, 2, recharge_day).replace(hour=10), extra={"amount": 299}), "done"),
        (ReminderIn(title="Mobile recharge", category="bill", due_at=_month_day(today, 1, recharge_day).replace(hour=10), extra={"amount": 299}), "done"),
        # bike insurance a year ago -> "may be due again"
        (ReminderIn(title="Bike insurance renewal", category="renewal", due_at=at(today - timedelta(days=355))), "done"),
        # things coming up
        (ReminderIn(title="Netflix", category="subscription", due_at=at(today + timedelta(days=5)), extra={"amount": 199, "cycle": "monthly", "kind": "streaming"}), "pending"),
        (ReminderIn(title="YouTube Premium", category="subscription", due_at=at(today + timedelta(days=2)), extra={"amount": 149, "cycle": "monthly", "kind": "streaming", "trial": True}), "pending"),
        (ReminderIn(title="Spotify", category="subscription", due_at=at(today + timedelta(days=18)), extra={"amount": 119, "cycle": "monthly", "kind": "streaming"}), "pending"),
        (ReminderIn(title="Physics record submission", category="assignment", due_at=at(today + timedelta(days=2), 9)), "pending"),
        (ReminderIn(title="Laptop warranty", category="warranty", due_at=at(today + timedelta(days=20))), "pending"),
        (ReminderIn(title="Driving licence renewal", category="document", due_at=at(today + timedelta(days=25))), "pending"),
        (ReminderIn(title="Electricity bill", category="bill", due_at=at(today - timedelta(days=2))), "pending"),
        (ReminderIn(title="Water bill", category="bill", due_at=at(today - timedelta(days=12))), "done"),
        (ReminderIn(title="Return library books", category="task", due_at=at(today - timedelta(days=4), 17)), "done"),
        (ReminderIn(title="Buy chart paper", category="task", due_at=at(today - timedelta(days=1), 18)), "pending"),
    ]
    for data, status in items:
        fields = data.model_dump()
        fields["reminder_offsets_min"] = DEFAULT_OFFSETS.get(data.category, [1440])
        store.add_reminder(Reminder(id=new_id(), owner=uid, created_at=now(), status=status, **fields))
    seed_budget(store, uid, today)
    return len(items)


# (days ago, what, rupees, category). This month comes to ₹6,627: 83% of ₹8,000 (near the limit),
# with Shopping over its ₹2,000 limit, so the demo shows both kinds of warning and the tips.
SPENDING = [
    (0, "Tea and snacks", 60, "food"), (1, "Petrol", 500, "transport"), (2, "DMart groceries", 1240, "groceries"),
    (3, "Dinner with friends", 850, "food"), (4, "T-shirt", 899, "shopping"), (5, "Swiggy order", 320, "food"),
    (6, "Auto to college", 90, "transport"), (7, "Movie ticket", 190, "entertainment"), (8, "Pharmacy", 240, "health"),
    (9, "Earphones", 1499, "shopping"), (10, "Canteen lunch", 110, "food"), (11, "Mobile recharge", 299, "bills"),
    (12, "Bakery", 150, "food"), (13, "Notebook and pens", 180, "education"),
]
LAST_MONTH = [(3, "Groceries", 1500, "groceries"), (6, "Food court", 900, "food"), (9, "Bus pass", 400, "transport")]


def seed_budget(store, uid: str, today) -> None:
    """A sample budget with this month's and last month's spending. Skipped if one exists."""
    if store.get_budget(uid).monthly_limit or store.list_expenses(uid):
        return
    store.save_budget(Budget(uid=uid, monthly_limit=8000, limits={"shopping": 2000, "food": 3000}))
    first = today.replace(day=1)
    for ago, title, amount, cat in SPENDING:
        day = max(first, today - timedelta(days=ago))
        store.add_expense(Expense(id=new_id(), owner=uid, title=title, amount=amount, category=cat,
                                  spent_on=day.isoformat(), created_at=now()))
    last = first - timedelta(days=1)
    for day, title, amount, cat in LAST_MONTH:
        store.add_expense(Expense(id=new_id(), owner=uid, title=title, amount=amount, category=cat,
                                  spent_on=last.replace(day=day).isoformat(), created_at=now()))
