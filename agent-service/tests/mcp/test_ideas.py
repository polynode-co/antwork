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
