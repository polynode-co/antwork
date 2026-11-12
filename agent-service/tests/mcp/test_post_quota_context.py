"""postQuota in get_post_context: Next.js sends it only when the plan caps posts a month."""

import asyncio
from unittest.mock import patch

from app.mcp import server


async def _passthrough(payload, *_args, **_kwargs):
    return payload


def _ctx(result):
    with (
        patch.object(server, "get_user_id", return_value="u1"),
        patch.object(server.nextjs_client, "post_context", return_value={"result": result}),
        patch.object(server, "_stamp_connections", _passthrough),
        patch.object(server, "_with_first_draft_hint", _passthrough),
    ):
        return asyncio.run(server._post_context_via_next("ws1", single_platform="x", platform="x"))


def test_capped_plan_gets_its_allowance_and_the_upgrade_link():
    quota = {"used": 7, "limit": 10, "remaining": 3, "cycleEnd": "2026-12-01T00:00:00Z"}
    ctx = _ctx({"account": {"platform": "x"}, "recentPosts": [], "postQuota": dict(quota)})
    assert ctx["postQuota"]["remaining"] == 3
    assert ctx["postQuota"]["upgradeUrl"].endswith(
        "/workspace/ws1/settings?section=billing&plan=pro&reason=post_limit&ref=mcp_quota"
    )


def test_uncapped_plans_get_nothing():
    ctx = _ctx({"account": {"platform": "x"}, "recentPosts": []})
    assert "postQuota" not in ctx
