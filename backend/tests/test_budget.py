"""Monthly budget (v0.15): totals, warning levels, alerts, where-to-cut tips, bill reading."""
from datetime import datetime, timezone

import pytest

from app.db import MemoryStore, new_id, now
from app.models import Budget, BudgetIn, Expense, ExpenseIn, Reminder
from app.services import budget as svc
from app.services import receipt
from app.services.account import delete_account

# 20 Nov 2026, 12:00 India time: 11 days left in November, today included.
NOW = datetime(2026, 11, 20, 6, 30, tzinfo=timezone.utc)


def E(store, amount, cat="food", day="2026-11-10", title="Spend", owner="me"):
    return store.add_expense(Expense(id=new_id(), owner=owner, title=title, amount=amount, category=cat,
                                     spent_on=day, created_at=now()))


def S(store, uid="me", month=None, reminders=None):
    return svc.summary(store.get_budget(uid), store.list_expenses(uid), reminders or [], month, now=NOW)


def test_rupees_uses_indian_grouping():
    assert svc.rupees(1234567) == "₹12,34,567"
    assert svc.rupees(999.6) == "₹1,000"
    assert svc.rupees(-250) == "-₹250"


def test_no_budget_still_totals_spending():
    s = MemoryStore()
    E(s, 300, "food")
    E(s, 200, "groceries")
    out = S(s)
    assert out.label == "November 2026" and out.is_current
    assert out.spent == 500 and out.status == "none" and out.left is None
    assert [c.key for c in out.categories] == ["food", "groceries"]
    assert out.categories[0].share == 60
    assert out.days_left == 11


def test_levels_ok_near_over():
    s = MemoryStore()
    s.save_budget(Budget(uid="me", monthly_limit=10000))
    E(s, 7000)
    assert S(s).status == "ok" and S(s).pct == 70
    E(s, 1000)
    assert S(s).status == "near" and S(s).left == 2000
    E(s, 2500)
    out = S(s)
    assert out.status == "over" and out.left == -500 and out.per_day == 0


def test_per_day_and_pace():
    s = MemoryStore()
    s.save_budget(Budget(uid="me", monthly_limit=15000))
    E(s, 10000, "shopping", "2026-11-05")
    out = S(s)
    assert out.per_day == round(5000 / 11, 2)
    assert out.projected == 15000.0  # 10,000 in 20 days -> 15,000 in 30
    E(s, 1000, "food", "2026-11-19")
    out = S(s)
    assert out.projected == 16500.0
    assert out.tips[0].kind == "pace"
    assert "₹16,500" in out.tips[0].title and "₹1,500 more" in out.tips[0].detail


def test_other_months_and_last_month():
    s = MemoryStore()
    E(s, 900, day="2026-10-03")
    E(s, 100, day="2026-11-01")
    assert S(s).last_month_spent == 900
    oct_ = S(s, month="2026-10")
    assert oct_.spent == 900 and not oct_.is_current and oct_.days_left == 0 and oct_.tips == []
    with pytest.raises(ValueError):
        S(s, month="Nov")


def test_category_limits_and_over_tip():
    s = MemoryStore()
    s.save_budget(Budget(uid="me", monthly_limit=20000, limits={"shopping": 3000, "food": 4000}))
    E(s, 4200, "shopping")
    E(s, 3500, "food")
    out = S(s)
    shop = next(c for c in out.categories if c.key == "shopping")
    food = next(c for c in out.categories if c.key == "food")
    assert shop.status == "over" and shop.left == -1200
    assert food.status == "near" and food.pct == 88
    assert out.tips[0].kind == "over" and out.tips[0].category == "shopping"
    assert "₹1,200 over" in out.tips[0].title and "1 December" in out.tips[0].detail
    assert any(t.kind == "near" and t.category == "food" for t in out.tips)


def test_rise_small_spends_and_subscriptions_tips():
    s = MemoryStore()
    E(s, 400, "transport", "2026-10-08")
    E(s, 1500, "transport", "2026-11-08")
    for d in range(1, 7):
        E(s, 150, "food", f"2026-11-{d:02d}")
    subs = [Reminder(id=new_id(), owner="me", created_at=now(), title=t, category="subscription",
                     due_at=datetime(2026, 11, 28), extra={"amount": a, "cycle": "monthly"})
            for t, a in (("Netflix", 199), ("Spotify", 119))]
    out = S(s, reminders=subs)
    kinds = [t.kind for t in out.tips]
    assert kinds == ["rise", "small", "subscriptions"]
    rise = out.tips[0]
    assert rise.category == "transport" and rise.save == 1100
    assert "6 small food & dining spends add up to ₹900" == out.tips[1].title
    assert "Cancelling Netflix would save ₹199" in out.tips[2].detail


def test_biggest_tip_only_when_nothing_else():
    s = MemoryStore()
    E(s, 800, "groceries")
    out = S(s)
    assert [t.kind for t in out.tips] == ["biggest"]
    assert "Set a limit" in out.tips[0].detail


def test_alerts_when_a_level_is_crossed():
    s = MemoryStore()
    s.save_budget(Budget(uid="me", monthly_limit=10000, limits={"food": 2000}))
    E(s, 7500, "shopping")
    before = S(s)
    E(s, 1800, "food")
    after = S(s)
    alerts = svc.alerts(before, after, "food")
    assert [(a.scope, a.level) for a in alerts] == [("total", "near"), ("food", "near")]
    assert "93% of your ₹10,000 monthly budget" in alerts[0].text
    # same level again: no new alert
    E(s, 50, "shopping")
    assert svc.alerts(after, S(s), "shopping") == []
    before = S(s)
    E(s, 900, "food")
    alerts = svc.alerts(before, S(s), "food")
    assert [(a.scope, a.level) for a in alerts] == [("total", "over"), ("food", "over")]
    assert "over your ₹10,000 budget for November 2026" in alerts[0].text


def test_no_alerts_for_past_months():
    s = MemoryStore()
    s.save_budget(Budget(uid="me", monthly_limit=100))
    before = S(s, month="2026-10")
    E(s, 500, day="2026-10-02")
    assert svc.alerts(before, S(s, month="2026-10"), "food") == []


def test_input_rules():
    b = BudgetIn(monthly_limit=12000, limits={"food": 3000, "shopping": 0})
    assert b.limits == {"food": 3000.0} and b.alert_at == 80
    with pytest.raises(ValueError):
        BudgetIn(monthly_limit=1000, limits={"pets": 100})
    with pytest.raises(ValueError):
        ExpenseIn(title="  ", amount=10)
    with pytest.raises(ValueError):
        ExpenseIn(title="Tea", amount=0)
    assert ExpenseIn(title="  Tea   and snacks ", amount=40).title == "Tea and snacks"


def test_spending_is_private_and_deleted_with_account():
    s = MemoryStore()
    E(s, 100, owner="me")
    E(s, 200, owner="amma")
    s.save_budget(Budget(uid="me", monthly_limit=5000))
    assert S(s).spent == 100 and S(s, uid="amma").spent == 200
    out = delete_account(s, "me")
    assert out["spending_deleted"] == 1
    assert s.list_expenses("me") == [] and s.get_budget("me").monthly_limit == 0
    assert len(s.list_expenses("amma")) == 1


def test_receipt_offline_reader():
    text = """SRI ANNAPOORNA SWEETS
GSTIN 33ABCDE1234F1Z5
Date: 18/11/2026  Time 7:30 PM
Ghee Roast 1 120.00
Sub Total 180.00
Grand Total Rs. 1,189.00
"""
    out = receipt.parse_text(text)
    assert out == {"merchant": "Sri Annapoorna Sweets", "total": 1189.0, "date": "2026-11-18", "category": "food"}
    fuel = receipt.parse_text("INDIAN OIL\nHP Petrol Bunk\n12-11-26\nAmount Paid 500.00")
    assert fuel["category"] == "transport" and fuel["total"] == 500.0 and fuel["date"] == "2026-11-12"
    nothing = receipt.parse_text("hello")
    assert nothing["total"] is None and nothing["date"] is None


def test_receipt_result_checks_the_ai_answer():
    out = receipt._result({"merchant": "DMart", "total": "1,240.50", "date": "2099-01-01", "category": "pets",
                           "items": ["Atta", "", "Milk"]}, "gemini", [])
    assert out.amount == 1240.5 and out.spent_on is None and out.category == "groceries"
    assert out.items == ["Atta", "Milk"]
    assert any("No date" in w for w in out.warnings)
    bad = receipt._result({"total": "abc"}, "gemini", [])
    assert bad.amount is None and any("total could not be read" in w for w in bad.warnings)


def test_receipt_demo_mode(monkeypatch):
    monkeypatch.setattr(receipt.extraction, "active_provider", lambda: "mock")
    out = receipt.scan(b"x", "image/jpeg")
    assert out.mock and out.amount == 420 and out.category == "food"
