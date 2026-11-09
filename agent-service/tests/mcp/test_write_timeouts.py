"""A write whose internal route times out (nextjs_client's 504) may have landed.

A write can time out while an app instance starts (autoscaling), answer
"Failed to update post." and still land, so a retry a few seconds later
succeeds. The answer now says the change may have been saved and
to check before repeating it, so a retry cannot make it twice.
"""

from __future__ import annotations

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws-1"


def _timeout(*_args, **_kwargs):
    raise nextjs_client.InternalServerError("Timed out after 20s (ReadTimeout)", 504)


def _boom(*_args, **_kwargs):
    raise nextjs_client.InternalServerError("route failed", 500)


@pytest.fixture(autouse=True)
def _user():
    context.set_user_context("user-1", ["read", "write", "publish"])


async def _update(post_id="p1"):
    return await server._update_post_via_next(
        {"id": post_id, "workspaceId": WID, "status": "draft"},
        WID,
        post_id,
        reschedule=False,
        text="new text",
        account_id=None,
        hashtags=None,
        goal=None,
        status=None,
        scheduled_for=None,
        campaign_id=None,
        pinterest_board_id=None,
        platform_options=None,
    )


async def test_update_timeout_says_check_before_retrying(monkeypatch):
    monkeypatch.setattr(nextjs_client, "update_post", _timeout)
    out = await _update()
    assert out["error"] == "temporarily_unavailable"
    assert out["postId"] == "p1"
    assert "may or may not have been saved" in out["message"]
    assert "get_post" in out["nextStep"]


async def test_update_other_failure_keeps_its_answer(monkeypatch):
    monkeypatch.setattr(nextjs_client, "update_post", _boom)
    assert await _update() == {"error": "Failed to update post."}


async def test_delete_timeout_says_check_before_retrying(monkeypatch):
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: {"id": "p1", "workspaceId": WID, "status": "draft"})

    async def _wid(_ws):
        return WID

    monkeypatch.setattr(server, "resolve_workspace_id", _wid)
    monkeypatch.setattr(nextjs_client, "delete_post", _timeout)
    out = await server._delete_one("p1", None, None, None, stamp=False)
    assert out["error"] == "temporarily_unavailable"
    assert out["postId"] == "p1"

