"""get_post and update_post on an id no Antwork post has answer with the next step (#384).

Such an id is often a post made or scheduled on the network itself, which
was never an Antwork post. The answer says no post with that id is in this
workspace, that a network's own post is not edited here, and where the ids
that exist, the network's posts and a new post come from.
"""

from __future__ import annotations

import pytest

from app.mcp import nextjs_client, server

UNKNOWN = "Zz9Yy8Xx7Ww6Vv5Uu4Tt"  # a full-length id: not read as a shortened one


@pytest.fixture
def no_such_post(monkeypatch):
    async def resolve(_wid=None):
        return "ws1"

    async def not_an_idea(*_a, **_k):
        return False

    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal({"error": "post_not_found"})

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: None)
    monkeypatch.setattr(server, "get_posts_replacing", lambda _pid, _wid: [])
    monkeypatch.setattr(server, "get_user_identity", lambda _uid: {})
    monkeypatch.setattr(server, "_is_idea", not_an_idea)
    monkeypatch.setattr(nextjs_client, "read_post", refuse)


def _names_the_next_step(out: dict) -> None:
    assert out["error"] == "Post not found."
    hint = out["hint"]
    assert "No post with this id is in this workspace" in hint
    assert "directly on a network" in hint and "does not edit" in hint
    for tool in ("list_posts", "fetch_platform_posts", "create_post"):
        assert tool in hint


async def test_get_post_on_an_unknown_id_names_the_next_step(no_such_post):
    _names_the_next_step(await server.get_post(post_id=UNKNOWN))


async def test_update_post_on_an_unknown_id_names_the_next_step(no_such_post):
    _names_the_next_step(await server._update_one(UNKNOWN, text="new caption"))


async def test_an_unresolved_workspace_answers_the_same_hint(monkeypatch):
    async def none(_wid=None):
        return None

    monkeypatch.setattr(server, "resolve_workspace_id", none)
    assert await server._attach_media_via_next(UNKNOWN, [], None) == server._NOT_FOUND
    assert await server._attach_each([{"post_id": UNKNOWN, "media_urls": []}], None) == server._NOT_FOUND


# ---------------------------------------------------------------------------
# Paths that relay a Next.js route's own miss (#418)
# ---------------------------------------------------------------------------


def _miss(*_a, **_k):
    raise nextjs_client.InternalRefusal({"error": "post_not_found", "message": "Post not found."})


@pytest.fixture
def relayed(no_such_post, monkeypatch):
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "require_scope", lambda _scope: None)


async def test_update_post_on_an_unknown_id_through_the_tool(relayed):
    _names_the_next_step(await server.update_post_tool(post_id=UNKNOWN, text="new caption"))


@pytest.mark.parametrize("change", [{"repeat": {"every": 1, "unit": "week"}}, {"repeat": "stop"}, {"evergreen": True}])
async def test_a_repeat_on_an_unknown_id_names_the_next_step(relayed, monkeypatch, change):
    monkeypatch.setattr(nextjs_client, "recurrence", _miss)
    _names_the_next_step(await server.update_post_tool(post_id=UNKNOWN, **change))


async def test_a_post_gone_during_its_update_names_the_next_step(relayed, monkeypatch):
    post = {"id": UNKNOWN, "workspaceId": "ws1", "platform": "x", "status": "draft"}
    monkeypatch.setattr(nextjs_client, "update_post", lambda *_a, **_k: {"refused": {"error": "Post not found."}})
    _names_the_next_step(await server._update_one(UNKNOWN, text="new caption", preloaded=post))


async def test_a_post_gone_during_its_schedule_names_the_next_step(relayed, monkeypatch):
    def gone(*_a, **_k):
        raise nextjs_client.InternalServerError("Post not found", 404)

    monkeypatch.setattr(nextjs_client, "schedule_post", gone)
    post = {"id": UNKNOWN, "workspaceId": "ws1", "platform": "x", "status": "draft"}
    out = await server._schedule_single(post, "ws1", "2030-01-01T09:00:00Z")
    _names_the_next_step(out)
    assert out["postId"] == UNKNOWN


async def test_a_comments_read_that_misses_names_the_next_step(relayed, monkeypatch):
    monkeypatch.setattr(nextjs_client, "post_comments", _miss)
    _names_the_next_step((await server._post_comments(UNKNOWN, None))["commentsUnavailable"])


async def test_a_comments_read_without_a_workspace_names_the_next_step(monkeypatch):
    async def none(_wid=None):
        return None

    monkeypatch.setattr(server, "resolve_workspace_id", none)
    _names_the_next_step((await server._post_comments(UNKNOWN, None))["commentsUnavailable"])
    _names_the_next_step(await server.get_post(post_id="1849000000000000001", account_id="acc1"))


async def test_a_reply_or_a_hide_on_an_unknown_id_names_the_next_step(relayed, monkeypatch):
    monkeypatch.setattr(nextjs_client, "reply_comment", _miss)
    monkeypatch.setattr(nextjs_client, "hide_comment", _miss)
    _names_the_next_step(await server.reply_to_comment(post_id=UNKNOWN, text="Thanks"))
    _names_the_next_step(await server.reply_to_comment(post_id=UNKNOWN, comment_id="c1", hide=True))


async def test_an_unknown_campaign_says_where_its_id_comes_from(relayed, monkeypatch):
    monkeypatch.setattr(nextjs_client, "version_comparison", _miss)
    out = await server._version_comparison("nope", "ws1")
    assert out["error"] == "Post not found."
    assert "campaignId" in out["hint"] and "list_posts" in out["hint"]


async def test_any_other_refusal_is_relayed_as_it_came():
    payload = {"error": "comments_unsupported", "message": "No comments here."}
    assert await server._relayed_refusal(payload, UNKNOWN, "ws1") == payload
