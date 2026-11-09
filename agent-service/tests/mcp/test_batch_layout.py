"""A schedules / updates batch is held to its final layout, not to the times its own posts leave.

One user's assistant needed a long run of calls to make room
in a packed X queue, because each move was checked against the old times of
posts about to move too. The fake routes below enforce X's 30-minute gap the
way Next does (`assertPostingAllowed`), leaving out `movingPostIds`.
"""

from __future__ import annotations

import copy
from datetime import datetime, timedelta, timezone

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws1"
T0 = datetime(2027, 1, 5, 10, 0, tzinfo=timezone.utc)
GAP = timedelta(minutes=30)


def at(minutes: int) -> str:
    return (T0 + timedelta(minutes=minutes)).isoformat()


def _async(value):
    async def inner(*_a, **_k):
        return value

    return inner


@pytest.fixture
def queue(monkeypatch):
    """A packed X queue: a 10:00, b 10:30, c 11:00 scheduled; n a draft."""
    posts = {
        pid: {"id": pid, "workspaceId": WID, "platform": "x", "accountId": "x1", "status": "scheduled", "scheduledFor": at(m)}
        for pid, m in (("a", 0), ("b", 30), ("c", 60))
    }
    posts["n"] = {"id": "n", "workspaceId": WID, "platform": "x", "accountId": "x1", "status": "draft"}

    async def stamp(payload, wid, **_k):
        return {**payload, "activeWorkspace": {"id": wid}}

    monkeypatch.setattr(server, "get_post_by_id", lambda pid, *_: copy.deepcopy(posts.get(pid)))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    context.set_user_context("u1", ["read", "write", "publish"])
    return posts


def commit(posts: dict, calls: list, post_id: str, when: str, moving: list[str] | None) -> dict:
    """Next's gap check: every other scheduled post counts, except the ones still to move."""
    calls.append((post_id, moving))
    t = datetime.fromisoformat(when)
    for pid, p in posts.items():
        if pid == post_id or pid in (moving or []) or p["status"] != "scheduled":
            continue
        if abs(datetime.fromisoformat(p["scheduledFor"]) - t) < GAP:
            raise nextjs_client.InternalRefusal({"error": "posting_too_close", "postId": post_id})
    posts[post_id].update(status="scheduled", scheduledFor=t.isoformat())
    return {"success": True, "postId": post_id, "scheduledFor": t.isoformat(), "platform": "x"}


async def test_inserting_into_a_packed_queue_is_one_call(queue, monkeypatch):
    calls: list = []

    def route(_wid, post_id, when, *, actor_id, moving_post_ids=None, **_extra):
        return commit(queue, calls, post_id, when, moving_post_ids)

    monkeypatch.setattr(nextjs_client, "schedule_post", route)
    out = await server.schedule_post(schedules=[
        {"post_id": "n", "scheduled_for": at(30)},
        {"post_id": "b", "scheduled_for": at(60)},
        {"post_id": "c", "scheduled_for": at(90)},
    ])
    assert out["scheduledCount"] == 3, out
    # Rows in the order given; run latest move first, the new post last.
    assert [r["postId"] for r in out["posts"]] == ["n", "b", "c"]
    assert [c[0] for c in calls] == ["c", "b", "n"]
    assert calls[0] == ("c", ["b"])


async def test_a_swap_holds_to_the_final_layout(queue, monkeypatch):
    calls: list = []

    def route(_wid, post_id, when, *, actor_id, moving_post_ids=None, **_extra):
        return commit(queue, calls, post_id, when, moving_post_ids)

    monkeypatch.setattr(nextjs_client, "schedule_post", route)
    out = await server.schedule_post(schedules=[
        {"post_id": "a", "scheduled_for": at(30)},
        {"post_id": "b", "scheduled_for": at(0)},
    ])
    assert out["scheduledCount"] == 2, out
    assert calls == [("a", ["b"]), ("b", None)]


async def test_a_real_collision_is_still_refused(queue, monkeypatch):
    calls: list = []

    def route(_wid, post_id, when, *, actor_id, moving_post_ids=None, **_extra):
        return commit(queue, calls, post_id, when, moving_post_ids)

    monkeypatch.setattr(nextjs_client, "schedule_post", route)
    # c moves 10 minutes after a, which stays.
    out = await server.schedule_post(schedules=[{"post_id": "c", "scheduled_for": at(10)}])
    assert out["posts"][0]["status"] == "failed"
    assert out["posts"][0]["error"] == "posting_too_close"


async def test_updates_shift_earlier_earliest_first_after_an_unschedule(queue, monkeypatch):
    calls: list = []

    def route(_wid, post_id, *, actor_id, **fields):
        if fields.get("status") == "draft":
            calls.append((post_id, "draft"))
            queue[post_id]["status"] = "draft"
            return {"text": None}
        return commit(queue, calls, post_id, fields["scheduledFor"], fields.get("movingPostIds"))

    monkeypatch.setattr(nextjs_client, "update_post", route)
    out = await server.update_post_tool(updates=[
        {"post_id": "c", "scheduled_for": at(30)},
        {"post_id": "b", "scheduled_for": at(0)},
        {"post_id": "a", "status": "draft"},
    ])
    assert out["updatedCount"] == 3, out
    assert [r["postId"] for r in out["posts"]] == ["c", "b", "a"]
    assert calls == [("a", "draft"), ("b", ["c"]), ("c", None)]


async def test_an_update_held_for_approval_says_so(queue, monkeypatch):
    """Two people's assistants meant only to propose a time; a gated workspace never schedules it."""
    queue["n"]["status"] = "draft"

    def route(_wid, post_id, *, actor_id, **_fields):
        queue[post_id]["status"] = "pending_approval"
        return {"text": None, "pendingApproval": True, "status": "pending_approval", "message": "Held for approval."}

    monkeypatch.setattr(nextjs_client, "update_post", route)
    one = await server.update_post_tool(post_id="n", status="scheduled", scheduled_for=at(120))
    assert one["status"] == "pending_approval"
    assert one["pendingApproval"] is True
    assert one["message"] == "Held for approval."
    many = await server.update_post_tool(updates=[{"post_id": "n", "status": "scheduled", "scheduled_for": at(150)}])
    assert many["posts"][0]["postStatus"] == "pending_approval"
    assert many["posts"][0]["pendingApproval"] is True
