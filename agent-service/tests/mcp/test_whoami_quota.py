"""`whoami` carries the post-quota position, best-effort.

There is no usage display anywhere in the product, so this is the only place the
model can learn how much room is left before it starts drafting a batch. It is
also the tool everything calls, so a quota lookup must never be able to fail it.
"""

from unittest.mock import MagicMock

import pytest

from app.mcp import server


@pytest.fixture
def user_doc(monkeypatch):
    """Seed a users/<uid> document for whoami to read."""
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

    result = await server.whoami()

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

    result = await server.whoami()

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

    result = await server.whoami()

    assert result["quota"]["posts"]["usageUnavailable"] is True


async def test_a_failed_quota_lookup_does_not_fail_whoami(monkeypatch, user_doc):
    def boom(_uid):
        raise RuntimeError("internal service unreachable")

    monkeypatch.setattr(server.nextjs_client, "get_post_quota", boom)

    result = await server.whoami()

    # The identity answer is still complete and correct; only the advisory
    # block is absent.
    assert result["email"] == "someone@example.com"
    assert result["plan"] == "free"
    assert result["defaultWorkspaceId"] == "ws_1"
    assert "quota" not in result
