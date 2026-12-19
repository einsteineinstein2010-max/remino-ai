"""v0.24: small talk, online dots, Ask by voice."""
from datetime import datetime, timezone

from app.models import Reminder
from app.services import presence, radar, smalltalk


def test_small_talk_is_only_small_talk():
    for t in ["Hi", "hii", "Hello Remino", "vanakkam", "good morning", "how are you?", "epdi irukka", "thanks", "👍", "ok thanks", "who are you", "bye"]:
        assert smalltalk.kind(t), t
    for t in ["hi remind me to pay EB bill", "Pay EB bill on Friday", "hello world program due friday", "gym 6am", "ok so dentist tomorrow 5pm"]:
        assert smalltalk.kind(t) is None, t


def test_replies_fit_where_they_are_asked():
    assert smalltalk.reply("hi", "ask", "Einstein Raj", "You have 9 overdue items.").startswith("Hi Einstein! 👋 You have 9 overdue items.")
    assert "Pay EB bill" in smalltalk.reply("Hi", "create")
    assert "/remind" in smalltalk.reply("hello", "chat")
    assert smalltalk.reply("vanakkam", "ask").startswith("Vanakkam")
    assert smalltalk.reply("Pay rent on 5th", "create") is None
    assert smalltalk.status_line(0, 0) == "You’re all caught up."
    assert smalltalk.status_line(9, 1) == "You have 1 thing due today and 9 overdue items."


def test_online_for_75_seconds_then_gone():
    presence.mark("a", now=1000)
    presence.mark("b", now=900)
    assert presence.who_is_online(["a", "b", "c"], now=1050) == {"a": True, "b": False, "c": False}
    presence.forget("a")
    assert not presence.is_online("a", now=1050)


def test_no_unpaid_bills_says_so():
    now = datetime(2026, 12, 7, 10, tzinfo=timezone.utc)
    paid = Reminder(id="x", owner="u", created_at=now, title="EB bill", category="bill", due_at=now, status="done")
    assert radar.ask("which bills are unpaid", [paid], now).answer.startswith("No unpaid bills")
