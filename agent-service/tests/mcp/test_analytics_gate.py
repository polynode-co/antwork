"""Analytics on the plans: Free owners get the upgrade refusal, everyone else the numbers."""

import asyncio
from unittest.mock import patch

from app.mcp import server


def _refusal(quota=None, workspace=None, quota_error=None):
    ws = workspace if workspace is not None else {"ownerId": "owner1"}
    quota_patch = (
        patch.object(server.nextjs_client, "get_post_quota", side_effect=quota_error)
        if quota_error
        else patch.object(server.nextjs_client, "get_post_quota", return_value=quota)
    )
    with patch.object(server, "get_workspace", return_value=ws), quota_patch as mocked:
        result = asyncio.run(server._analytics_refusal("ws1"))
        return result, mocked


def test_free_owner_is_refused_with_the_upgrade_link():
    result, mocked = _refusal({"analytics": False})
    assert result["error"] == "analytics_requires_upgrade"
    assert "ref=mcp_analytics" in result["upgradeUrl"]
    # The owner's plan is asked about, not the caller's.
    mocked.assert_called_once_with("owner1")


def test_paid_and_other_models_pass():
    assert _refusal({"analytics": True})[0] is None
    # A Next.js that predates the field says nothing: not a refusal.
    assert _refusal({"used": 1})[0] is None


def test_fails_open():
    assert _refusal(quota_error=RuntimeError("down"))[0] is None
    assert _refusal({"analytics": False}, workspace={})[0] is None
