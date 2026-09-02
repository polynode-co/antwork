"""`create_workspace` respects the plan's workspace allowance.

The limit and the count both live in the Next.js app, so this asks rather than
recomputing. A second implementation here could drift from the one the web route
enforces, which is the failure the post quota was built to avoid. The write
itself goes the same way now, so these assert the app was asked and nothing was
written locally.
"""

from unittest.mock import MagicMock

import pytest

from app.mcp import server


@pytest.fixture
def created(monkeypatch):
    """Capture whether the app's workspace-create endpoint was reached."""
    calls: list[tuple[str, str]] = []

    def _create(user_id, *, name=None, provision=False):
        calls.append((user_id, name))
        return {"workspaceId": "ws_new", "name": name}

    monkeypatch.setattr(server.nextjs_client, "create_workspace", _create)
    monkeypatch.setattr(server, "_workspaces_cache", MagicMock(), raising=False)
    return calls


def _quota(used: int, limit: int | None):
    return lambda _uid: {
        "plan": "free" if limit is not None else "pro",
        "used": 0,
        "limit": 20,
        "remaining": 20,
        "cycleStart": "2026-08-01T00:00:00.000Z",
        "cycleEnd": "2026-09-01T00:00:00.000Z",
        "workspaces": {
            "used": used,
            "limit": limit,
            "remaining": None if limit is None else max(0, limit - used),
        },
    }


async def test_refuses_a_second_workspace_on_free(monkeypatch, created):
    monkeypatch.setattr(server.nextjs_client, "get_post_quota", _quota(used=1, limit=1))

    result = await server.create_workspace("Second brand")

    assert result["error"] == "workspace_limit_reached"
    assert result["limit"] == 1
    assert result["used"] == 1
    assert "/pricing" in result["upgradeUrl"]
    # Nothing was written.
    assert created == []


async def test_allows_the_first_workspace(monkeypatch, created):
    monkeypatch.setattr(server.nextjs_client, "get_post_quota", _quota(used=0, limit=1))

    result = await server.create_workspace("My brand")

    assert result["success"] is True
    assert result["workspaceId"] == "ws_new"
    assert created == [("test-user", "My brand")]


async def test_allows_any_number_on_an_uncapped_plan(monkeypatch, created):
    monkeypatch.setattr(server.nextjs_client, "get_post_quota", _quota(used=9, limit=None))

    result = await server.create_workspace("Ninth brand")

    assert result["success"] is True
    assert created == [("test-user", "Ninth brand")]


async def test_a_failed_quota_lookup_does_not_block_creation(monkeypatch, created):
    # The web route enforces the same limit on its own path, so a lookup that
    # cannot run should not strand a user who is entitled to the workspace.
    def boom(_uid):
        raise RuntimeError("internal service unreachable")

    monkeypatch.setattr(server.nextjs_client, "get_post_quota", boom)

    result = await server.create_workspace("My brand")

    assert result["success"] is True
    assert created == [("test-user", "My brand")]
