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
    assert "ideasUrl" in out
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
