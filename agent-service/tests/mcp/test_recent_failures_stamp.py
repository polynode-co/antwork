"""`recentFailures` on workspace-scoped results.

A scheduled post fails while its owner is in another conversation. Before this
the model only learned of it if it happened to call list_posts.
"""

from unittest.mock import AsyncMock, patch

import pytest

from app.mcp import server

FAILED = [
    {
        "id": "p1",
        "platform": "x",
        "failedAt": "2026-10-26T11:00:00+00:00",
        "advice": "Antwork has reached its X posting limit for this month.",
        "autoRetrying": True,
    }
]


def _stamps():
    return (
        patch.object(server, "get_connections_modified_at", return_value=None),
        patch.object(server, "get_default_workspace_switched_at", new=AsyncMock(return_value=None)),
        patch.object(server, "get_user_workspaces", new=AsyncMock(return_value=[{"id": "ws1", "name": "W"}])),
    )


@pytest.mark.asyncio
async def test_failed_posts_ride_on_the_compact_stamp(monkeypatch):
    monkeypatch.setattr(server, "get_recent_failed_posts", lambda _wid: FAILED)
    a, b, c = _stamps()
    with a, b, c:
        payload = await server._stamp_connections({}, "ws1")
    assert payload["recentFailures"] == FAILED


@pytest.mark.asyncio
async def test_no_failures_adds_nothing():
    a, b, c = _stamps()
    with a, b, c:
        payload = await server._stamp_connections({}, "ws1")
    assert "recentFailures" not in payload


@pytest.mark.asyncio
async def test_a_failed_read_never_breaks_the_result(monkeypatch):
    def boom(_wid):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(server, "get_recent_failed_posts", boom)
    a, b, c = _stamps()
    with a, b, c:
        payload = await server._stamp_connections({}, "ws1")
    assert "recentFailures" not in payload
    assert payload["activeWorkspace"]["id"] == "ws1"


def test_the_instructions_name_it():
    assert "`recentFailures`" in server.mcp.instructions
