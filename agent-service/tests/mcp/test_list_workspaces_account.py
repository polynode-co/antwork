"""`list_workspaces` carries the user's account: profile, plan and post quota, best-effort.

Folded in from `whoami` (2026-10-16), which list_workspaces now answers as
`account`. There is no usage display anywhere in the product, so this is the
only place the model can learn how much room is left before it starts drafting
a batch. It is also the call a session opens with, so neither the profile read
nor the quota lookup may fail it.
"""

from unittest.mock import MagicMock

import pytest

from app.mcp import server


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture(autouse=True)
def workspaces(monkeypatch):
    """One workspace, the default; the stamp and hint stay off Firestore."""
    monkeypatch.setattr(server, "get_user_workspaces", _async([{"id": "ws_1", "name": "Mine"}]))
    monkeypatch.setattr(server, "get_user_default_workspace_id", _async("ws_1"))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(None))


async def _call():
    result = await server.list_workspaces()
    return result["account"]


@pytest.fixture
def user_doc(monkeypatch):
    """Seed a users/<uid> document for list_workspaces to read."""
    snap = MagicMock()
    snap.exists = True
    snap.to_dict.return_value = {
        "email": "someone@example.com",
        "displayName": "Someone",
        "plan": "free",
        "subscriptionStatus": "active",
        "defaultWorkspaceId": "ws_1",
    }
    mock_db = MagicMock()
    mock_db.collection.return_value.document.return_value.get.return_value = snap
    monkeypatch.setattr("app.firestore.client.get_db", lambda: mock_db)
    return snap


async def test_reports_remaining_posts(monkeypatch, user_doc):
    monkeypatch.setattr(
        server.nextjs_client,
        "get_post_quota",
        lambda _uid: {
            "plan": "free",
            "used": 6,
            "limit": 20,
            "remaining": 14,
            "cycleStart": "2026-08-01T00:00:00.000Z",
            "cycleEnd": "2026-09-01T00:00:00.000Z",
            "workspaces": {"used": 1, "limit": 1, "remaining": 0},
        },
    )

    result = await _call()

    assert result["quota"]["posts"] == {
        "used": 6,
        "limit": 20,
        "remaining": 14,
        "cycleEnd": "2026-09-01T00:00:00.000Z",
        "unlimited": False,
    }
    # One workspace on free, and it is already in use.
    assert result["quota"]["workspaces"] == {
        "used": 1,
        "limit": 1,
        "remaining": 0,
        "unlimited": False,
    }


async def test_marks_an_uncapped_plan_as_unlimited(monkeypatch, user_doc):
    monkeypatch.setattr(
        server.nextjs_client,
        "get_post_quota",
        lambda _uid: {
            "plan": "pro",
            "used": 0,
            "limit": None,
            "remaining": None,
            "cycleStart": "2026-08-01T00:00:00.000Z",
            "cycleEnd": "2026-09-01T00:00:00.000Z",
            "workspaces": {"used": 0, "limit": None, "remaining": None},
        },
    )

    result = await _call()

    assert result["quota"]["posts"]["unlimited"] is True
    assert result["quota"]["posts"]["limit"] is None
    assert result["quota"]["workspaces"]["unlimited"] is True


async def test_flags_usage_it_could_not_count(monkeypatch, user_doc):
    # The count query's index can be missing mid-deploy. `used` is 0 in that
    # state but is not a real count, and reporting it as fact would tell the
    # user they have their whole allowance left.
    monkeypatch.setattr(
        server.nextjs_client,
        "get_post_quota",
        lambda _uid: {
            "plan": "free",
            "used": 0,
            "limit": 20,
            "remaining": 20,
            "cycleStart": "2026-08-01T00:00:00.000Z",
            "cycleEnd": "2026-09-01T00:00:00.000Z",
            "indexUnavailable": True,
            "workspaces": {"used": 1, "limit": 1, "remaining": 0},
        },
    )

    result = await _call()

    assert result["quota"]["posts"]["usageUnavailable"] is True


async def test_a_failed_quota_lookup_does_not_fail_the_call(monkeypatch, user_doc):
    def boom(_uid):
        raise RuntimeError("internal service unreachable")

    monkeypatch.setattr(server.nextjs_client, "get_post_quota", boom)

    result = await _call()

    # The identity answer is still complete and correct; only the advisory
    # block is absent.
    assert result["email"] == "someone@example.com"
    assert result["plan"] == "free"
    assert "quota" not in result


async def test_the_workspace_list_is_unchanged_beside_it(monkeypatch, user_doc):
    monkeypatch.setattr(server.nextjs_client, "get_post_quota", lambda _uid: {})

    result = await server.list_workspaces()

    assert result["workspaces"] == [{"id": "ws_1", "name": "Mine", "isDefault": True, "isOwner": False}]
    assert result["defaultWorkspaceId"] == "ws_1"
    # One copy of the default: top level, not again inside `account`.
    assert "defaultWorkspaceId" not in result["account"]


async def test_a_missing_profile_still_answers(monkeypatch):
    snap = MagicMock()
    snap.exists = False
    mock_db = MagicMock()
    mock_db.collection.return_value.document.return_value.get.return_value = snap
    monkeypatch.setattr("app.firestore.client.get_db", lambda: mock_db)
    monkeypatch.setattr(server.nextjs_client, "get_post_quota", lambda _uid: {})

    result = await server.list_workspaces()

    assert "error" not in result
    assert result["account"]["userId"] == "test-user"


async def test_the_resolved_workspace_brings_its_accounts(monkeypatch, user_doc):
    accounts = [{"id": "a1", "platform": "x", "accountName": "Iker", "isActive": True}]
    monkeypatch.setattr(server.nextjs_client, "get_post_quota", lambda _uid: {})
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws_1"))
    monkeypatch.setattr(server, "get_connections_modified_at", lambda _w: 1000)
    monkeypatch.setattr(server, "get_default_workspace_switched_at", _async(None))
    monkeypatch.setattr(server, "peek_social_accounts", lambda _w: None)
    monkeypatch.setattr(server, "get_workspace_social_accounts", lambda _w: accounts)
    monkeypatch.setattr(server, "workspace_has_posts", lambda _w: True)

    result = await server.list_workspaces()

    assert result["activeWorkspace"]["id"] == "ws_1"
    assert [a["id"] for a in result["workspaceAccounts"]] == ["a1"]
    # The list is this result's own `workspaces`; no second copy.
    assert "workspaceHeader" not in result


def test_whoami_is_gone():
    names = {t.name for t in server.mcp._tool_manager.list_tools()}
    assert "whoami" not in names
    assert not hasattr(server, "whoami")
