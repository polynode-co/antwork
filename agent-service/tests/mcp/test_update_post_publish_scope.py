"""update_post needs the `publish` scope for anything that queues a post.

`schedule_post` is `@requires("publish")`, but `update_post` is `write` and
reached the same Next.js schedule endpoint whenever it was given
`status="scheduled"` or a new `scheduled_for`. A grant with `write` and no
`publish` could therefore send posts out. Scheduling and rescheduling through
update_post now check `publish` before any write; moving a scheduled post back
to draft only takes work out of the queue and stays `write`.
"""

from unittest.mock import MagicMock

import pytest
from mcp import MCPError

from app.mcp import context, server

FUTURE = "2099-01-01T09:00:00+00:00"
LATER = "2099-02-01T09:00:00+00:00"


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture
def stored(monkeypatch):
    post = {
        "id": "p1",
        "workspaceId": "ws1",
        "status": "draft",
        "scheduledFor": FUTURE,
        "platform": "x",
        "accountId": "acc1",
        "text": "hi",
    }
    writes: list[dict] = []

    def _update_post(**kwargs):
        writes.append(kwargs)
        return True

    schedule = MagicMock(return_value={"success": True, "postId": "p1"})
    unschedule = MagicMock(return_value={"success": True, "postId": "p1"})
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_: post)
    monkeypatch.setattr(server, "update_post", _update_post)
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "_publish_blockers", lambda _p: None)
    monkeypatch.setattr(server, "_char_limit_info", lambda _p, _t: {})
    monkeypatch.setattr(server, "_campaign_dispatch_guards", _async(None))
    monkeypatch.setattr(server.nextjs_client, "schedule_post", schedule)
    monkeypatch.setattr(server.nextjs_client, "unschedule_post", unschedule)
    return post, writes, schedule, unschedule


@pytest.fixture
def write_only():
    token = context._scopes.set(frozenset({"read", "write"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


@pytest.fixture
def write_and_publish():
    token = context._scopes.set(frozenset({"read", "write", "publish"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"status": "scheduled", "scheduled_for": FUTURE},
        {"status": "scheduled"},
        {"scheduled_for": LATER},
    ],
    ids=["status+time", "status-only", "time-only"],
)
async def test_write_only_cannot_schedule_a_draft(stored, write_only, kwargs):
    _post, writes, schedule, _unschedule = stored

    with pytest.raises(MCPError, match="publish"):
        await server.update_post_tool(post_id="p1", text="edited", **kwargs)

    schedule.assert_not_called()
    # Refused before anything was written, the text edit included.
    assert writes == []


async def test_write_only_cannot_reschedule_a_scheduled_post(stored, write_only):
    post, writes, schedule, _unschedule = stored
    post["status"] = "scheduled"

    with pytest.raises(MCPError, match="publish"):
        await server.update_post_tool(post_id="p1", scheduled_for=LATER)

    schedule.assert_not_called()
    assert writes == []


async def test_write_only_can_still_edit_a_scheduled_posts_text(stored, write_only):
    post, writes, schedule, _unschedule = stored
    post["status"] = "scheduled"

    # Same time as stored: nothing is re-queued, so `write` is enough.
    result = await server.update_post_tool(post_id="p1", text="edited", scheduled_for=FUTURE)

    assert result["success"] is True
    schedule.assert_not_called()
    assert writes and writes[0]["text"] == "edited"


async def test_write_only_can_unschedule(stored, write_only):
    post, writes, schedule, unschedule = stored
    post["status"] = "scheduled"

    result = await server.update_post_tool(post_id="p1", status="draft")

    assert result["success"] is True
    unschedule.assert_called_once_with("ws1", "p1")
    schedule.assert_not_called()


async def test_publish_scope_can_schedule(stored, write_and_publish):
    _post, _writes, schedule, _unschedule = stored

    result = await server.update_post_tool(post_id="p1", status="scheduled", scheduled_for=LATER)

    assert result["success"] is True
    schedule.assert_called_once_with("ws1", "p1", LATER)


async def test_publish_scope_can_reschedule(stored, write_and_publish):
    post, _writes, schedule, _unschedule = stored
    post["status"] = "scheduled"

    result = await server.update_post_tool(post_id="p1", scheduled_for=LATER)

    assert result["success"] is True
    schedule.assert_called_once_with("ws1", "p1", LATER)
