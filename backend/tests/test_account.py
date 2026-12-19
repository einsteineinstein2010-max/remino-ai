"""Deleting an account removes the person's data and hands over family circles."""
from datetime import datetime

from app.db import MemoryStore, new_id, now
from app.models import Profile, Reminder
from app.services.account import delete_account, delete_login


def R(store, owner, title, **kw):
    return store.add_reminder(Reminder(id=new_id(), owner=owner, created_at=now(), title=title, category="task",
                                       due_at=datetime(2026, 12, 1, 10, 0), **kw))


def test_delete_account_removes_own_data_and_keeps_others():
    s = MemoryStore()
    s.save_profile(Profile(uid="me", display_name="Einstein", phone="+919876543210", phone_verified=True))
    s.save_profile(Profile(uid="amma", display_name="Amma"))
    fam = s.create_family("Home", "me")
    s.add_member(fam.id, "amma", "member")
    R(s, "me", "My private task")
    R(s, "me", "Shared by me", visibility="shared", family_id=fam.id)
    kept = R(s, "amma", "Buy milk", visibility="shared", family_id=fam.id, assignee="me")
    R(s, "amma", "Amma's own")

    out = delete_account(s, "me")

    assert out == {"reminders_deleted": 2, "circles_left": 1, "spending_deleted": 0}
    assert s.list_reminders("me") == []
    titles = sorted(r.title for r in s.list_reminders("amma"))
    assert titles == ["Amma's own", "Buy milk"]
    assert s.get_reminder(kept.id).assignee is None          # back to "Anyone"
    f = s.get_family(fam.id)
    assert f.owner == "amma" and f.members == {"amma": "owner"}
    assert s.get_profile("me").display_name is None and not s.get_profile("me").phone
    assert s.get_profile("amma").display_name == "Amma"


def test_circle_with_nobody_left_is_deleted():
    s = MemoryStore()
    fam = s.create_family("Solo", "me")
    R(s, "me", "Shared", visibility="shared", family_id=fam.id)
    delete_account(s, "me")
    assert s.get_family(fam.id) is None and s.reminders == {}


def test_dev_login_is_not_touched():
    assert delete_login("dev-user") is False
