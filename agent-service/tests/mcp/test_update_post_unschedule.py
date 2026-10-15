"""Moving a scheduled post back to draft cancels its Cloud Task.

`update_post(status="draft")` used to write the status straight to Firestore.
The task minted when the post was scheduled stayed queued, so a post the user
had moved back to draft published anyway at its old time — the card said draft
and the platform said otherwise. The status flip now routes through Next.js,
which cancels the task and clears `cloudTaskName`, the same sequence the web
app's own "Move to draft" has always run.
"""

from unittest.mock import MagicMock

import pytest

from app.mcp import server


@pytest.fixture
def stored(monkeypatch):
    """A scheduled post, and a record of what the direct Firestore write got."""
    post = {
        "id": "p1",
        "workspaceId": "ws1",
        "status": "scheduled",
        "scheduledFor": "2099-01-01T09:00:00+00:00",
        "platform": "x",
        "text": "hi",
    }
    writes: list[dict] = []

    def _update_post(**kwargs):
        writes.append(kwargs)
        return True

    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_: post)
    monkeypatch.setattr(server, "update_post", _update_post)
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "_publish_blockers", lambda _p: None)
    monkeypatch.setattr(server, "_char_limit_info", lambda _p, _t: {})
    return post, writes


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


async def test_draft_status_routes_through_the_unschedule_endpoint(monkeypatch, stored):
    post, writes = stored
    unschedule = MagicMock(return_value={"success": True, "postId": "p1"})
    monkeypatch.setattr(server.nextjs_client, "unschedule_post", unschedule)

    result = await server.update_post_tool(post_id="p1", status="draft")

    assert result["success"] is True
    unschedule.assert_called_once_with("ws1", "p1")
    # The direct write must not also set the status — Next.js owns that flip
    # along with the task cancellation, and two writers would race.
    assert writes and writes[0]["status"] is None


async def test_a_text_edit_on_a_scheduled_post_does_not_unschedule(monkeypatch, stored):
    post, _writes = stored
    unschedule = MagicMock()
    monkeypatch.setattr(server.nextjs_client, "unschedule_post", unschedule)

    await server.update_post_tool(post_id="p1", text="edited")

    unschedule.assert_not_called()


async def test_draft_status_on_a_draft_is_a_plain_write(monkeypatch, stored):
    post, writes = stored
    post["status"] = "draft"
    unschedule = MagicMock()
    monkeypatch.setattr(server.nextjs_client, "unschedule_post", unschedule)

    await server.update_post_tool(post_id="p1", status="draft")

    # Nothing to cancel, so no round-trip; the status goes straight down.
    unschedule.assert_not_called()
    assert writes and writes[0]["status"] == "draft"


async def test_a_failed_cancel_does_not_report_success(monkeypatch, stored):
    post, _writes = stored
    monkeypatch.setattr(
        server.nextjs_client,
        "unschedule_post",
        MagicMock(side_effect=RuntimeError("tasks unavailable")),
    )

    result = await server.update_post_tool(post_id="p1", status="draft")

    # The task may still be live, so the caller must not be told it is a draft.
    assert "error" in result
    assert "unschedule" in result["error"]
