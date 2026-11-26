"""Ideas through MCP: `create_post(idea=true)`, `list_posts(status="idea")`,
`create_post(idea_id=…)`. Each goes to Next's internal `ideas` route
(`src/lib/ideas/ideas.ts`); no new tool."""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.mcp import nextjs_client, server

WID = "ws-1"


@pytest.fixture
def calls():
    seen: list[dict] = []

    def fake_ideas(wid, *, actor_id, op, **fields):
        seen.append({"wid": wid, "actor": actor_id, "op": op, **fields})
        if op == "list":
            return {"ideas": [{"id": f"i{n}", "title": f"Idea {n}"} for n in range(3)]}
        return {"idea": {"id": fields.get("ideaId", "idea-1"), "title": "Oven"}}

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "get_client_name", return_value="ChatGPT"),
        patch.object(nextjs_client, "ideas", side_effect=fake_ideas),
    ):
        yield seen


def test_idea_saves_text_links_and_source_with_no_account(calls):
    out = asyncio.run(server.create_post(idea=True, text="Oven video at 6am https://nighthawk.example/dough"))
    assert out["success"] is True
    # The Ideas page is its own sidebar item (#2711), not a Posts tab.
    assert out["ideasUrl"].endswith("/posts?status=idea")
    (call,) = calls
    assert call["op"] == "create"
    assert call["notes"].startswith("Oven video")
    assert call["links"] == ["https://nighthawk.example/dough"]
    assert call["source"] == "ChatGPT"


def test_idea_refuses_an_account(calls):
    out = asyncio.run(server.create_post(idea=True, text="x", account_id="acc-1"))
    assert out["error"] == "invalid_arguments"
    assert calls == []


def test_list_posts_status_idea_lists_ideas(calls):
    out = asyncio.run(server.list_posts(status="idea", limit=2))
    assert [i["id"] for i in out["ideas"]] == ["i0", "i1"]
    assert out["totalCount"] == 3
    assert calls[0]["op"] == "list"


def test_idea_id_marks_the_idea_after_the_drafts_are_saved(calls):
    async def fake_create_posts(wid, posts, **_k):
        return {"success": True, "posts": [{"postId": "p1"}, {"postId": "p2"}, {"error": "refused"}]}

    with (
        patch.object(server, "_create_posts", side_effect=fake_create_posts),
        patch.object(server, "_enter_routine"),
    ):
        out = asyncio.run(
            server.create_post(idea_id="idea-9", posts=[{"account_id": "a", "text": "A"}, {"account_id": "b", "text": "B"}])
        )
    assert out["ideaConverted"] == "idea-9"
    (call,) = calls
    assert call["op"] == "convert"
    assert call["postIds"] == ["p1", "p2"]


def test_idea_id_leaves_the_idea_when_nothing_was_saved(calls):
    async def refused(wid, posts, **_k):
        return {"error": "every entry refused"}

    with patch.object(server, "_create_posts", side_effect=refused), patch.object(server, "_enter_routine"):
        out = asyncio.run(server.create_post(idea_id="idea-9", posts=[{"account_id": "a", "text": "A"}]))
    assert "ideaConverted" not in out
    assert calls == []


@pytest.fixture
def moves():
    seen: list[dict] = []

    def fake_ideas(wid, *, actor_id, op, **fields):
        seen.append({"wid": wid, "op": op, **fields})
        return {
            "moved": [{"postId": "p1", "ideaId": "post-p1"}],
            "notMoved": [{"postId": "p2", "code": "not_a_draft", "message": "Only unscheduled drafts move to Ideas."}],
            "movedCount": 1,
            "notMovedCount": 1,
        }

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(nextjs_client, "ideas", side_effect=fake_ideas),
    ):
        yield seen


def test_update_post_status_idea_moves_drafts_through_next(moves):
    out = asyncio.run(server.update_post_tool(post_ids=["p1", "p2"], status="idea"))
    (call,) = moves
    assert call["op"] == "from_posts"
    assert call["postIds"] == ["p1", "p2"]
    assert out["movedCount"] == 1 and out["notMovedCount"] == 1
    assert out["notMoved"][0]["code"] == "not_a_draft"
    assert "ideasUrl" in out


def test_update_post_status_idea_takes_one_post_id(moves):
    asyncio.run(server.update_post_tool(post_id="p1", status="idea"))
    assert moves[0]["postIds"] == ["p1"]


def test_update_post_status_idea_refuses_other_changes(moves):
    out = asyncio.run(server.update_post_tool(post_ids=["p1"], status="idea", text="new"))
    assert out["error"] == "invalid_arguments"
    assert "text" in out["message"]
    assert moves == []


def test_update_post_status_idea_caps_the_batch(moves):
    out = asyncio.run(server.update_post_tool(post_ids=[f"p{n}" for n in range(51)], status="idea"))
    assert out["error"] == "too_many_posts"
    assert moves == []


def test_update_post_status_idea_relays_a_refusal():
    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal({"error": "role_forbidden", "message": "Your role cannot edit posts."})

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(nextjs_client, "ideas", side_effect=refuse),
    ):
        out = asyncio.run(server.update_post_tool(post_ids=["p1"], status="idea"))
    assert out["error"] == "role_forbidden"


# Editing and deleting ideas from the chat (#2945): an AI asked to add photos to
# existing ideas and change their notes found web editing only.


def test_update_post_idea_id_rewrites_the_notes(calls):
    out = asyncio.run(server.update_post_tool(idea_id="idea-3", text="Oven at 6am, new angle https://x.test/d"))
    assert out["success"] is True and "ideasUrl" in out
    (call,) = calls
    assert call["op"] == "update" and call["ideaId"] == "idea-3"
    assert call["notes"].startswith("Oven at 6am")
    # The title follows the new notes; the link found in them is kept as a link.
    assert call["title"] == "" and call["links"] == ["https://x.test/d"]


def test_update_post_idea_id_takes_only_text(calls):
    out = asyncio.run(server.update_post_tool(idea_id="idea-3", text="x", scheduled_for="2026-11-20T09:00:00Z"))
    assert out["error"] == "invalid_arguments" and "scheduled_for" in out["message"]
    out = asyncio.run(server.update_post_tool(idea_id="idea-3"))
    assert out["error"] == "invalid_arguments" and "attach_to_post_ids" in out["message"]
    assert calls == []


def test_update_post_with_an_ideas_id_as_post_id_edits_the_idea(calls):
    async def missing(*_a, **_k):
        return dict(server._NOT_FOUND)

    with patch.object(server, "_update_one", side_effect=missing):
        out = asyncio.run(server.update_post_tool(post_id="idea-3", text="Better notes"))
    assert out["success"] is True
    assert [c["op"] for c in calls] == ["get", "update"]


def test_update_post_not_found_stays_not_found_when_it_is_no_idea():
    async def missing(*_a, **_k):
        return dict(server._NOT_FOUND)

    def no_idea(*_a, op, **_k):
        raise nextjs_client.InternalRefusal({"error": "idea_not_found", "message": "No idea."})

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_update_one", side_effect=missing),
        patch.object(nextjs_client, "ideas", side_effect=no_idea),
    ):
        out = asyncio.run(server.update_post_tool(post_id="gone", text="x"))
    assert out["error"] == server._NOT_FOUND["error"]


def test_delete_post_idea_id_deletes_the_idea(calls):
    out = asyncio.run(server.delete_post_tool(idea_id="idea-3"))
    assert out["success"] is True
    assert calls == [{"wid": WID, "actor": "user-1", "op": "delete", "ideaId": "idea-3"}]


def test_delete_post_with_an_ideas_id_names_the_idea_call_and_deletes_nothing(calls):
    async def missing(*_a, **_k):
        return dict(server._NOT_FOUND)

    with patch.object(server, "_delete_one", side_effect=missing):
        out = asyncio.run(server.delete_post_tool(post_id="idea-3"))
    assert out["error"] == "is_an_idea" and 'delete_post(idea_id="idea-3")' in out["message"]
    assert [c["op"] for c in calls] == ["get"]


def test_attach_media_on_an_idea_says_so():
    answer = {"attached": ["idea-3"], "notAttached": [], "publishBlockers": {}, "ideas": ["idea-3"]}
    with (
        patch.object(server, "resolve_workspace_id", side_effect=lambda _w: _ready(WID)),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(nextjs_client, "attach_media", return_value=answer),
    ):
        out = asyncio.run(server._attach_media_via_next("idea-3", ["https://x.test/a.jpg"], None, stamp=False))
    assert out["success"] is True and out["isIdea"] is True


def test_attach_media_relays_an_idea_refusal():
    refusal = {"error": "invalid_idea", "message": "An idea keeps up to 10 media."}
    answer = {"attached": [], "notAttached": [{"postId": "idea-3", "reason": "idea_refused", "message": refusal["message"], "refusal": refusal}], "publishBlockers": {}}
    with (
        patch.object(server, "resolve_workspace_id", side_effect=lambda _w: _ready(WID)),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(nextjs_client, "attach_media", return_value=answer),
    ):
        out = asyncio.run(server._attach_media_via_next("idea-3", ["https://x.test/a.jpg"], None, stamp=False))
    assert out["error"] == "invalid_idea" and out["notAttached"] is True


async def _ready(value):
    return value


# Titles (#3073): an AI planning six dated ideas could not rename one (2026-11-19).


def test_update_post_idea_id_sets_the_title_alone(calls):
    out = asyncio.run(server.update_post_tool(idea_id="idea-3", title="  Week 2: the night shift  "))
    assert out["success"] is True
    (call,) = calls
    assert call["title"] == "Week 2: the night shift"
    assert "notes" not in call and "links" not in call


def test_update_post_idea_id_sets_title_and_notes(calls):
    asyncio.run(server.update_post_tool(idea_id="idea-3", title="Plan", text="Notes https://x.test/e"))
    (call,) = calls
    assert call["title"] == "Plan" and call["notes"] == "Notes https://x.test/e" and call["links"] == ["https://x.test/e"]


def test_title_without_an_idea_is_refused(calls):
    async def not_idea(*_a, **_k):
        return False

    with patch.object(server, "_is_idea", side_effect=not_idea):
        out = asyncio.run(server.update_post_tool(post_id="p1", title="x"))
    assert out["error"] == "invalid_arguments" and "idea_id" in out["message"]
    assert calls == []


def test_title_with_an_ideas_id_as_post_id_edits_the_idea(calls):
    async def is_idea(*_a, **_k):
        return True

    with patch.object(server, "_is_idea", side_effect=is_idea):
        out = asyncio.run(server.update_post_tool(post_id="idea-3", title="Renamed"))
    assert out["success"] is True
    (call,) = calls
    assert call["ideaId"] == "idea-3" and call["title"] == "Renamed"


# get_post on an idea's id (#3441): an AI read back an idea it kept editing
# with update_post(idea_id=…) and met "Deleted or never existed".


def _no_such_post(wid, *, actor_id, post_id):
    raise nextjs_client.InternalRefusal({"error": "post_not_found"})


@pytest.fixture
def no_posts(monkeypatch):
    async def resolve(_w=None, *_a):
        return WID

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "get_post_by_id", lambda pid: None)
    monkeypatch.setattr(server, "get_posts_replacing", lambda pid, wid: [])
    monkeypatch.setattr(server, "get_user_identity", lambda uid: {})
    monkeypatch.setattr(nextjs_client, "read_post", _no_such_post)


def test_get_post_on_an_ideas_id_names_the_idea_and_the_calls(calls, no_posts):
    out = asyncio.run(server.get_post(post_id="idea-3"))
    assert out["error"] == "is_an_idea" and out["ideaId"] == "idea-3"
    assert 'list_posts(status="idea")' in out["message"]
    assert 'update_post(idea_id="idea-3"' in out["message"]
    assert "Deleted or never existed" not in str(out)
    assert calls == [{"wid": WID, "actor": "user-1", "op": "get", "ideaId": "idea-3"}]


def test_get_post_batch_names_an_ideas_id_in_its_row(calls, no_posts):
    out = asyncio.run(server.get_post(post_ids=["idea-3"]))
    (row,) = out["posts"]
    assert row["error"] == "is_an_idea" and row["postId"] == "idea-3"


def test_get_post_on_an_unknown_id_keeps_the_not_found(no_posts):
    def no_idea(*_a, op, **_k):
        raise nextjs_client.InternalRefusal({"error": "idea_not_found", "message": "No idea."})

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(nextjs_client, "ideas", side_effect=no_idea),
    ):
        out = asyncio.run(server.get_post(post_id="aB3dE5fG7hJ9kL1mN3pQ"))
    assert out["error"] == server._NOT_FOUND["error"]
    assert out["hint"].startswith(server._NOT_FOUND["hint"])
