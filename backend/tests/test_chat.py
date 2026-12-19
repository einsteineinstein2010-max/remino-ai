"""Family chat (v0.19): messages, chunked media, signed links, account deletion."""
from app.db import MemoryStore, new_id
from app.models import ChatMessage, ChatText, MediaMeta
from app.services import chat
from app.services.account import delete_account

import pytest


def msg(store, fid, sender, text="hi", media=None):
    return store.add_message(ChatMessage(id=new_id(), family_id=fid, sender=sender, text=text, created=chat.now_iso(),
                                         media_id=media, kind="image" if media else "text"))


def test_times_sort_as_text_and_after_filter():
    s = MemoryStore()
    a = msg(s, "f", "me", "one")
    b = msg(s, "f", "amma", "two")
    assert len(a.created) == len(b.created) and a.created < b.created
    assert [m.text for m in s.list_messages("f")] == ["one", "two"]
    assert [m.text for m in s.list_messages("f", after=a.created)] == ["two"]
    assert s.list_messages("other") == []


def test_signed_links_are_stable_and_expire():
    url = chat.media_url("m1", now=1_000_000)
    assert url == chat.media_url("m1", now=1_000_000 + 3600)  # same within the window: players do not reload
    exp = int(url.split("exp=")[1].split("&")[0]); sig = url.split("sig=")[1]
    assert chat.check_link("m1", exp, sig, now=1_000_000)
    assert not chat.check_link("m2", exp, sig, now=1_000_000)       # another file
    assert not chat.check_link("m1", exp, "0" * 32, now=1_000_000)  # forged
    assert not chat.check_link("m1", exp, sig, now=exp + 1)         # expired


def test_media_round_trip_and_out():
    s = MemoryStore()
    s.save_media(MediaMeta(id="m1", family_id="f", owner="me", mime="image/jpeg", size=3, chunks=0, created=chat.now_iso()), b"abc")
    assert s.get_media("m1")[1] == b"abc"
    m = msg(s, "f", "me", "", media="m1")
    assert chat.out(m).url.startswith("/media/m1?exp=")
    m.deleted = True
    assert chat.out(m).url is None


def test_mime_cleanup():
    assert chat.clean_mime("image", "image/jpg") == "image/jpeg"
    assert chat.clean_mime("voice", "application/octet-stream", "voice.aac") == "audio/aac"
    assert chat.clean_mime("video", "", "clip.mp4") == "video/mp4"


def test_text_rules():
    assert ChatText(text="  hello ").text == "hello"
    assert ChatText(text="   ").text == ""          # allowed in the model; the route needs text or an item
    with pytest.raises(ValueError):
        ChatText(text="x" * 2001)


def test_account_deletion_removes_their_chat_media():
    s = MemoryStore()
    fam = s.create_family("Home", "me")
    s.add_member(fam.id, "amma", "member")
    s.save_media(MediaMeta(id="m1", family_id=fam.id, owner="me", mime="image/jpeg", size=3, chunks=0, created=chat.now_iso()), b"abc")
    mine = msg(s, fam.id, "me", "photo", media="m1")
    theirs = msg(s, fam.id, "amma", "hello")
    delete_account(s, "me")
    assert s.get_media("m1") is None
    assert s.get_message(fam.id, mine.id).deleted and s.get_message(fam.id, mine.id).text == ""
    assert s.get_message(fam.id, theirs.id).text == "hello"


# ------------------------------------------------------------------ v0.21
from app.services import chat_bot, push


def test_changes_after_a_time_include_reactions_and_deletes():
    s = MemoryStore()
    a = ChatMessage(id="a", family_id="f", sender="me", text="hi", created="2026-11-25T10:00:00.000000+00:00")
    b = ChatMessage(id="b", family_id="f", sender="amma", text="yo", created="2026-11-25T10:01:00.000000+00:00")
    s.add_message(a); s.add_message(b)
    assert a.updated == a.created
    cut = "2026-11-25T10:05:00.000000+00:00"
    assert s.list_messages("f", cut) == []
    a.reactions["amma"] = "❤️"; a.updated = "2026-11-25T10:06:00.000000+00:00"; s.save_message(a)
    assert [m.id for m in s.list_messages("f", cut)] == ["a"]
    assert [m.id for m in s.list_messages("f")] == ["a", "b"]     # full list stays in sending order


def test_typing_expires_and_reads_only_move_forward():
    s = MemoryStore()
    chat.set_typing("f2", "amma", now=100.0)
    assert chat.typing("f2", "me", now=103.0) == ["amma"]
    assert chat.typing("f2", "amma", now=103.0) == []
    assert chat.typing("f2", "me", now=110.0) == []
    chat.mark_read(s, "f2", "amma", "2026-11-25T10:01:00")
    chat.mark_read(s, "f2", "amma", "2026-11-25T09:00:00")
    assert s.get_chat_reads("f2") == {"amma": "2026-11-25T10:01:00"}


def test_remino_commands():
    assert chat_bot.called("@Remino what are we forgetting?")
    assert chat_bot.called("@ remino, hi")
    assert not chat_bot.called("hey @remino")
    q = chat_bot.command("@Remino remind us to pay rent on 5 Dec")
    assert chat_bot.wants_add(q)
    r = chat_bot.parse_add(q)
    assert r is not None and r.visibility == "shared" and r.due_at.day == 5 and r.due_at.month == 12
    assert "rent" in r.title.lower()
    assert chat_bot.parse_add("remind us to call the plumber") is None   # no date: ask, never guess
    assert not chat_bot.wants_add("what are we forgetting?")
    assert "Try" in chat_bot.answer("", [])


def test_push_preview_and_token_filter():
    assert push.preview("voice", "") == "Sent a voice note"
    assert push.preview("item", "", {"title": "Rent"}) == "Shared: Rent"
    assert push.send(["not-a-token"], "t", "b", {}) == []           # nothing valid: no network call


# ---------------------------------------------------------------- v0.22: private chats, documents, locations
def test_private_chat_key_is_the_same_both_ways():
    from app.services import chat as S
    assert S.conv_key("f1", "amma", "me") == S.conv_key("f1", "me", "amma")
    assert S.conv_key("f1", "me", None) == "f1"
    assert S.conv_key("f1", "me", "amma") != S.conv_key("f1", "me", "appa")


def test_preview_and_file_rules():
    from app.models import ChatMessage
    from app.services import chat as S
    m = ChatMessage(id="1", family_id="f", sender="me", kind="file", file_name="bill.pdf", created="2026-11-25T10:00:00.000000+00:00")
    assert S.preview_of(m) == "Document: bill.pdf"
    m = ChatMessage(id="2", family_id="f", sender="me", kind="location", location={"lat": 11, "lng": 77, "label": "Home"}, created="x")
    assert S.preview_of(m) == "Location: Home"
    assert S.clean_mime("file", "application/octet-stream", "a.xlsx").endswith("spreadsheetml.sheet")
    assert "application/x-msdownload" not in S.TYPES["file"]
    assert S.safe_name('../../a"b.pdf') == "....ab.pdf"


def test_unread_counts_from_memory():
    from app.db import MemoryStore
    from app.models import ChatMessage
    from app.services import chat as S
    st = MemoryStore()
    key = S.conv_key("fam9", "me", "amma")
    for i, who in enumerate(["amma", "me", "amma"]):
        m = ChatMessage(id=str(i), family_id=key, sender=who, text="hi", created=f"2026-11-25T10:00:0{i}.000000+00:00")
        st.add_message(m)
        S.remember(key, m)
    assert S.unread(st, key, "me") == 2
    S.mark_read(st, key, "me", "2026-11-25T10:00:01.000000+00:00")
    assert S.unread(st, key, "me") == 1


def test_slash_commands():
    from app.services import chat_bot
    assert chat_bot.called("/remind pay rent on 5 Dec") and chat_bot.called("/due") and not chat_bot.called("hello /remind x")
    a = chat_bot.parse_add(chat_bot.command("/bill EB 1846 on 10 Dec"))
    assert a.category == "bill" and a.extra["amount"] == 1846 and a.title == "EB bill"
    assert chat_bot.parse_add(chat_bot.command("/task clean the fan tomorrow")).category == "task"
    assert chat_bot.command("/help") == "" and chat_bot.command("/remind") == ""
    assert chat_bot.command("/ask what is overdue") == "what is overdue"


def test_comment_storage():
    from app.db import MemoryStore
    from app.models import Comment, CommentIn
    st = MemoryStore()
    st.add_comment(Comment(id="b", reminder_id="r", author="me", text="second", created="2026-11-25T10:00:02.000000+00:00"))
    st.add_comment(Comment(id="a", reminder_id="r", author="amma", text="first", created="2026-11-25T10:00:01.000000+00:00"))
    assert [c.text for c in st.list_comments("r")] == ["first", "second"]
    assert st.delete_comment("r", "a") and not st.delete_comment("r", "a")
    assert CommentIn(text="  ok ").text == "ok"
