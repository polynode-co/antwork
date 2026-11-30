"""get_performance(post_id=) answers a miss as the other post tools do (#3667).

prd 2026-11-30: an AI passed an Instagram post's own id (as
fetch_platform_posts returns it) with account_id and got a bare
"Post not found.", with no next step. The miss now goes through
`_post_not_found`: a post in another of the caller's workspaces names it,
and a network's own id is pointed at where its numbers are read.
"""

from __future__ import annotations

import pytest

from app.mcp import nextjs_client, server

INSTAGRAM_ID = "17912345678901234"


@pytest.fixture
def wired(monkeypatch):
    """The caller in workspaces Alpha and Bravo; ws-c belongs to someone else."""
    posts = {
        "inBravo": {"id": "inBravo", "workspaceId": "ws-b", "status": "published"},
        "notYours": {"id": "notYours", "workspaceId": "ws-c", "status": "published"},
        "inAlpha": {"id": "inAlpha", "workspaceId": "ws-a", "status": "published"},
    }
    route_calls: list[str] = []

    async def resolve(_w=None, *_a):
        return "ws-a"

    async def workspaces():
        return [{"id": "ws-a", "name": "Alpha"}, {"id": "ws-b", "name": "Bravo"}]

    def history(wid, *, actor_id, days, post_id=None):
        route_calls.append(post_id)
        raise nextjs_client.InternalRefusal({"error": "post_not_found", "message": "Post not found."})

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "get_user_workspaces", workspaces)
    monkeypatch.setattr(server, "get_post_by_id", lambda pid: posts.get(pid))
    monkeypatch.setattr(server, "get_posts_replacing", lambda pid, wid: [])
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "get_user_identity", lambda uid: {})
    monkeypatch.setattr(nextjs_client, "engagement_history", history)
    return route_calls


async def test_a_network_id_points_at_where_its_numbers_are_read(wired):
    out = await server.get_performance(post_id=INSTAGRAM_ID, account_id="acc-ig")
    assert out["error"] == "Post not found."
    assert "fetch_platform_posts" in out["hint"] and "account_id" in out["hint"]
    assert "list_posts" in out["hint"]
    # The comments pointer is get_post's next step, not this tool's.
    assert "get_post with account_id" not in out["hint"]
    assert wired == []


async def test_a_post_in_another_of_the_callers_workspaces_names_it(wired):
    out = await server.get_performance(post_id="inBravo")
    assert out["error"] == "post_in_other_workspace"
    assert (out["workspaceId"], out["workspaceName"]) == ("ws-b", "Bravo")
    assert "workspace_id='ws-b'" in out["message"]
    assert wired == []


async def test_another_users_post_still_reads_as_missing(wired):
    out = await server.get_performance(post_id="notYours")
    assert out["error"] == "Post not found."
    assert "ws-c" not in str(out)
    assert wired == []


async def test_a_post_gone_between_the_two_reads_keeps_the_hint(wired):
    out = await server.get_performance(post_id="inAlpha")
    assert out["error"] == "Post not found."
    assert "fetch_platform_posts" in out["hint"]
    assert wired == ["inAlpha"]


async def test_a_shortened_id_names_this_tools_next_step(wired):
    out = await server.get_performance(post_id="aB3dE5fG")
    assert "shortened" in out["hint"]
    assert "fetch_platform_posts with account_id" in out["hint"]


def test_get_posts_hint_is_unchanged():
    assert server._NOT_FOUND["hint"].endswith("it returns the post's comments.")
