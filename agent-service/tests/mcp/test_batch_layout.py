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
    monkeypatch.setattr(nextjs_client, "batch_layout", lambda _wid, moves, staying=None: layout(posts, moves, staying))
    context.set_user_context("u1", ["read", "write", "publish"])
    return posts


def layout(posts: dict, moves: list[dict], staying: list[str] | None) -> dict:
    """Next's `checkBatchLayout` for the gap alone: the same two passes as `judgeAccountMoves`."""
    batch = [m["postId"] for m in moves] + list(staying or [])
    fixed = [
        datetime.fromisoformat(p["scheduledFor"])
        for pid, p in posts.items()
        if pid not in batch and p["status"] == "scheduled"
    ]
    old = {pid: datetime.fromisoformat(posts[pid]["scheduledFor"]) for pid in batch}
    new = {m["postId"]: datetime.fromisoformat(m["scheduledFor"]) for m in moves}
    state = {pid: "refused" for pid in staying or []}
    verdict: dict[str, dict] = {}

    def times(self: str, with_refused: bool) -> list[datetime]:
        out = list(fixed)
        for pid, s in state.items():
            if pid != self and s == "accepted":
                out.append(new[pid])
            elif pid != self and s == "refused" and with_refused:
                out.append(old[pid])
        return out

    def clash(self: str, with_refused: bool) -> bool:
        return any(abs(t - new[self]) < GAP for t in times(self, with_refused))

    def refuse(pid: str) -> None:
        state[pid] = "refused"
        if clash(pid, False):
            verdict[pid] = {"postId": pid, "error": "posting_too_close"}
        else:
            near = [o for o, s in state.items() if o != pid and s == "refused" and abs(old[o] - new[pid]) < GAP]
            verdict[pid] = {"postId": pid, "error": "batch_conflict", "dependsOn": near}

    for m in moves:
        if clash(m["postId"], True):
            refuse(m["postId"])
        else:
            state[m["postId"]] = "accepted"
    changed = True
    while changed:
        changed = False
        for pid in [m["postId"] for m in moves]:
            if state[pid] == "accepted" and clash(pid, True):
                refuse(pid)
                changed = True
    return {"refused": list(verdict.values())}


def assert_spaced(posts: dict) -> None:
    """No two scheduled posts on the account within the gap: the invariant every batch must keep."""
    times = sorted(datetime.fromisoformat(p["scheduledFor"]) for p in posts.values() if p["status"] == "scheduled")
    assert all(b - a >= GAP for a, b in zip(times, times[1:])), times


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


async def test_a_move_refused_in_the_middle_takes_its_dependents_with_it(queue, monkeypatch):
    """c cannot move (a post outside the batch at 11:40), so b and a must not move into its wake."""
    queue["z"] = {"id": "z", "workspaceId": WID, "platform": "x", "accountId": "x1", "status": "scheduled", "scheduledFor": at(100)}
    calls: list = []

    def route(_wid, post_id, when, *, actor_id, moving_post_ids=None, **_extra):
        return commit(queue, calls, post_id, when, moving_post_ids)

    monkeypatch.setattr(nextjs_client, "schedule_post", route)
    out = await server.schedule_post(schedules=[
        {"post_id": "a", "scheduled_for": at(30)},
        {"post_id": "b", "scheduled_for": at(60)},
        {"post_id": "c", "scheduled_for": at(90)},
    ])
    rows = {r["postId"]: r for r in out["posts"]}
    assert rows["c"]["error"] == "posting_too_close"
    assert rows["b"]["error"] == "batch_conflict" and rows["b"]["dependsOn"] == ["c"]
    assert rows["a"]["error"] == "batch_conflict" and rows["a"]["dependsOn"] == ["b"]
    assert out["scheduledCount"] == 0 and calls == []
    assert_spaced(queue)


async def test_a_move_that_fails_when_applied_stops_the_moves_after_it(queue, monkeypatch):
    """b is refused by its own route (published meanwhile) after c already moved: a must not land on b."""
    calls: list = []

    def route(_wid, post_id, when, *, actor_id, moving_post_ids=None, **_extra):
        if post_id == "b":
            calls.append((post_id, moving_post_ids))
            raise nextjs_client.InternalRefusal({"error": "already_published", "message": "Published meanwhile."})
        return commit(queue, calls, post_id, when, moving_post_ids)

    monkeypatch.setattr(nextjs_client, "schedule_post", route)
    out = await server.schedule_post(schedules=[
        {"post_id": "a", "scheduled_for": at(30)},
        {"post_id": "b", "scheduled_for": at(60)},
        {"post_id": "c", "scheduled_for": at(90)},
    ])
    rows = {r["postId"]: r for r in out["posts"]}
    assert rows["c"]["status"] == "scheduled"
    assert rows["b"]["status"] == "failed"
    assert rows["a"]["error"] == "batch_conflict" and rows["a"]["dependsOn"] == ["b"]
    assert [c[0] for c in calls] == ["c", "b"]
    assert_spaced(queue)


async def test_updates_refuse_a_dependent_move_too(queue, monkeypatch):
    queue["z"] = {"id": "z", "workspaceId": WID, "platform": "x", "accountId": "x1", "status": "scheduled", "scheduledFor": at(100)}
    calls: list = []

    def route(_wid, post_id, *, actor_id, **fields):
        return commit(queue, calls, post_id, fields["scheduledFor"], fields.get("movingPostIds"))

    monkeypatch.setattr(nextjs_client, "update_post", route)
    out = await server.update_post_tool(updates=[
        {"post_id": "b", "scheduled_for": at(60)},
        {"post_id": "c", "scheduled_for": at(90)},
    ])
    rows = {r["postId"]: r for r in out["posts"]}
    assert rows["c"]["error"] == "posting_too_close"
    assert rows["b"]["error"] == "batch_conflict"
    assert out["updatedCount"] == 0 and calls == []
    assert_spaced(queue)


async def test_without_an_answer_from_next_the_batch_runs_as_before(queue, monkeypatch):
    calls: list = []

    def route(_wid, post_id, when, *, actor_id, moving_post_ids=None, **_extra):
        return commit(queue, calls, post_id, when, moving_post_ids)

    def down(*_a, **_k):
        raise nextjs_client.InternalServerError("Status 500", 500)

    monkeypatch.setattr(nextjs_client, "schedule_post", route)
    monkeypatch.setattr(nextjs_client, "batch_layout", down)
    out = await server.schedule_post(schedules=[
        {"post_id": "b", "scheduled_for": at(60)},
        {"post_id": "c", "scheduled_for": at(90)},
    ])
    assert out["scheduledCount"] == 2, out
