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
