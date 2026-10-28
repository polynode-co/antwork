"""A send held for approval reads as `pending_approval`, never as scheduled or published.

In a workspace that requires approval (Agency), Next's publish-post,
schedule-post and retry-post routes answer a held send as a success with
`pendingApproval: true` (`agentPendingApprovalBody` in
`src/lib/posts/send-refusal-payload.ts`). The tools must pass that on: one
post says it is pending and does not wait on a publish that was never
queued; a set counts it apart from what was published or scheduled.
"""

from __future__ import annotations

import copy

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws-a"
POSTS = {
    "p-1": {"id": "p-1", "workspaceId": WID, "platform": "linkedin", "accountId": "acc-1", "status": "draft"},
    "p-2": {"id": "p-2", "workspaceId": WID, "platform": "x", "accountId": "acc-2", "status": "draft"},
    "p-failed": {"id": "p-failed", "workspaceId": WID, "platform": "x", "accountId": "acc-2", "status": "failed"},
}
HELD = {
    "success": True,
    "status": "pending_approval",
    "pendingApproval": True,
    "requestedFor": "2026-11-02T10:00:00.000Z",
    "message": "Sent for approval: not scheduled or published yet.",
}


def _async(value):
    async def _inner(*_a, **_k):
        return value

    return _inner


@pytest.fixture
def env(monkeypatch):
    waited: list[object] = []

    async def stamp(payload, _wid, **_k):
        return payload

    async def wait_one(*args, **_k):
        waited.append(args)
        return {"platformStatus": {}, "complete": False}

    async def wait_many(*args, **_k):
        waited.append(args)
        return {}

    def route(_wid, post_id, *_rest, **_kwargs):
        return {**copy.deepcopy(HELD), "postId": post_id}

    monkeypatch.setattr(server, "get_post_by_id", lambda pid: copy.deepcopy(POSTS.get(pid)))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_wait_for_publish_completion", wait_one)
    monkeypatch.setattr(server, "_wait_for_campaign_completion", wait_many)
    monkeypatch.setattr(nextjs_client, "publish_post", route)
    monkeypatch.setattr(nextjs_client, "schedule_post", route)
    monkeypatch.setattr(nextjs_client, "retry_post", route)
    context.set_user_context("u1", ["read", "write", "publish"])
    return waited


async def test_one_publish_is_pending_and_waits_for_nothing(env):
    out = await server.publish_post(post_id="p-1")
    assert out["status"] == "pending_approval"
    assert out["pendingApproval"] is True
    assert out["postId"] == "p-1"
    assert "not scheduled or published" in out["message"]
    assert "editUrl" in out
    assert env == []


async def test_one_schedule_relays_the_route(env):
    out = await server.schedule_post(post_id="p-1", scheduled_for="2026-11-02T10:00:00Z")
    assert out["status"] == "pending_approval"
    assert out["pendingApproval"] is True


async def test_a_retry_held_for_approval_is_not_reported_requeued(env):
    out = await server.publish_post(post_id="p-failed")
    assert out["status"] == "pending_approval"
    assert "retried" not in out


async def test_a_publish_set_counts_held_posts_apart(env):
    out = await server.publish_post(post_ids=["p-1", "p-2"])
    assert out["success"] is True
    assert out["publishedCount"] == 0
    assert out["pendingApprovalCount"] == 2
    assert [p["status"] for p in out["posts"]] == ["pending_approval", "pending_approval"]


async def test_a_schedule_set_counts_held_posts_apart(env):
    out = await server.schedule_post(post_ids=["p-1", "p-2"], scheduled_for="2026-11-02T10:00:00Z")
    assert out["success"] is True
    assert out["scheduledCount"] == 0
    assert out["pendingApprovalCount"] == 2
    assert {p["postId"] for p in out["posts"]} == {"p-1", "p-2"}


def test_update_post_cannot_set_pending_approval():
    assert "pending_approval" not in server.VALID_STATUSES
