"""A time on `create_post` is a proposal, and the response must say so.

On 2026-09-25 a Cursor session called create_post with `scheduled_for`, the
user was left believing the post was booked, and the time passed with nothing
sent. The draft is never scheduled by create_post; only schedule_post arms it.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.mcp import server

WID = "ws-1"
ACCOUNTS = {
    "acc-li": {
        "id": "acc-li",
        "workspaceId": WID,
        "platform": "linkedin",
        "accountName": "Jordan on LinkedIn",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
    "acc-ig": {
        "id": "acc-ig",
        "workspaceId": WID,
        "platform": "instagram",
        "accountName": "Jordan on Instagram",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
}


@pytest.fixture
def env():
    captured: list[dict] = []
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", side_effect=lambda **_k: "post-1"),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async", side_effect=lambda *a, **k: captured.append(k)),
    ):
        yield captured


def _create(**kwargs):
    return asyncio.run(server.create_post(account_id="acc-li", text="Hello", **kwargs))


def test_a_proposed_time_is_not_a_schedule(env):
    result = _create(scheduled_for="2026-09-25T23:00:00+00:00")
    assert result["status"] == "draft"
    assert result["scheduled"] is False
    assert result["scheduledFor"] == "2026-09-25T23:00:00+00:00"
    assert "schedule_post" in result["nextStep"]


def test_no_time_still_says_not_scheduled(env):
    result = _create()
    assert result["status"] == "draft"
    assert result["scheduled"] is False
    # Asks for the next step instead of ending on the draft, and never takes it
    # unasked: people's undated drafts went nowhere.
    assert result["nextStep"] == server.DRAFT_SAVED_NEXT_STEP
    assert "schedule_post" in result["nextStep"]
    assert "only after they say yes" in result["nextStep"]


def test_a_draft_that_cannot_publish_keeps_its_own_next_step(env):
    # Instagram needs media: offering publish_post here would contradict the
    # media notice, which carries the step that unblocks it.
    result = asyncio.run(server.create_post(account_id="acc-ig", text="Hello"))
    assert "mediaRequired" in result
    assert result.get("nextStep") != server.DRAFT_SAVED_NEXT_STEP


def test_analytics_never_reports_a_draft_as_scheduled(env):
    _create(scheduled_for="2026-09-25T23:00:00+00:00")
    props = [c.get("properties", {}) for c in env if c.get("properties", {}).get("post_id")]
    assert props, "post_created was not captured"
    assert props[0]["status"] == "draft"
    assert props[0]["scheduled"] is False
    assert props[0]["has_proposed_time"] is True


def test_instructions_forbid_claiming_a_schedule_from_create_post():
    text = server.mcp.instructions or ""
    assert "scheduled: false" in text
    assert "only a successful" in text
