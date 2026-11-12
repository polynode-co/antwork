"""Analytics on the plans: Next.js refuses Free owners, the tool adds the upgrade link.

The plan check lives in the internal `performance-table` and
`engagement-history` routes (`ownerHasAnalytics`, the workspace owner's plan);
the agent only re-emits the refusal with `upgradeUrl`.
"""

import asyncio
from unittest.mock import patch

from app.mcp import nextjs_client, server

REFUSAL = {"error": "analytics_requires_upgrade", "message": "Analytics are part of Pro."}


def test_plan_refusal_gets_the_upgrade_link():
    result = server._analytics_refusal_payload(dict(REFUSAL))
    assert result["error"] == "analytics_requires_upgrade"
    assert "ref=mcp_analytics" in result["upgradeUrl"]
    assert "/billing?" in result["upgradeUrl"]


def test_plan_refusal_links_the_workspace_billing_section():
    result = server._analytics_refusal_payload(dict(REFUSAL), "ws1")
    assert result["upgradeUrl"].endswith(
        "/workspace/ws1/settings?section=billing&plan=pro&reason=analytics&ref=mcp_analytics"
    )


def test_next_wording_and_link_win_over_the_fallback():
    sent = {**REFUSAL, "upgradeUrl": "https://antwork.io/billing?ref=mcp_analytics", "userMessage": "Upgrade here."}
    assert server._analytics_refusal_payload(dict(sent)) == sent


def test_other_refusals_pass_through_unchanged():
    other = {"error": "invalid_arguments", "message": "days must be an integer."}
    assert server._analytics_refusal_payload(other) == other


def test_one_posts_history_re_emits_the_plan_refusal():
    async def _wid(_=None):
        return "ws1"

    with (
        patch.object(server, "get_post_by_id", return_value={"id": "p1", "workspaceId": "ws1"}),
        patch.object(server, "resolve_workspace_id", _wid),
        patch.object(server, "get_user_id", return_value="u1"),
        patch.object(
            server.nextjs_client,
            "engagement_history",
            side_effect=nextjs_client.InternalRefusal(dict(REFUSAL)),
        ),
    ):
        result = asyncio.run(server.get_performance(post_id="p1"))
    assert result["error"] == "analytics_requires_upgrade"
    assert "/workspace/ws1/settings?section=billing&plan=pro" in result["upgradeUrl"]
    assert "ref=mcp_analytics" in result["upgradeUrl"]
