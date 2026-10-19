"""postQuota in get_post_context: only when the plan caps posts a month."""

import asyncio
from unittest.mock import patch

from app.mcp import server


def _ctx(quota):
    with patch.object(server.nextjs_client, "get_post_quota", return_value=quota):
        return asyncio.run(server._post_quota_context("u1"))


def test_free_plan_gets_its_monthly_allowance_and_the_upgrade_link():
    ctx = _ctx({"used": 7, "limit": 10, "remaining": 3, "cycleEnd": "2026-12-01T00:00:00Z"})
    assert ctx["postQuota"]["remaining"] == 3
    assert "/pricing?start=pro" in ctx["postQuota"]["upgradeUrl"]


def test_uncapped_plans_get_nothing():
    assert _ctx({"used": 40, "limit": None, "remaining": None}) == {}


def test_unreliable_count_gets_nothing():
    assert _ctx({"used": 0, "limit": 10, "remaining": 10, "indexUnavailable": True}) == {}


def test_lookup_failure_gets_nothing():
    with patch.object(server.nextjs_client, "get_post_quota", side_effect=RuntimeError("down")):
        assert asyncio.run(server._post_quota_context("u1")) == {}
    assert asyncio.run(server._post_quota_context(None)) == {}
