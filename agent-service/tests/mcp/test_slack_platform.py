"""Slack channels are a platform the MCP accepts, gated to testers.

Gated (src/lib/platforms/gated.ts, `gatedPlatforms` in the shared rules) until
tested on real channels: valid, so a tester's Slack account drafts and
publishes, but never named to an agent in the instructions' limits or the
"Valid:" list an error hands back.
"""

from __future__ import annotations

from app.mcp import platform_rules, server
from app.mcp.server import mcp


def test_slack_is_valid_but_gated():
    assert "slack" in server.VALID_PLATFORMS
    assert "slack" in platform_rules.GATED_PLATFORMS
    assert "slack" not in platform_rules.PUBLIC_PLATFORMS


def test_instructions_never_name_slack():
    assert "Slack" not in server._char_limit_sentence()
    assert "Slack 4000" not in mcp.instructions


def test_slack_rules_reach_python():
    rule = platform_rules.PLATFORM_MEDIA_RULES["slack"]
    assert rule["displayName"] == "Slack"
    assert rule["maxTotalItems"] == 10
    assert rule["canMixImageAndVideo"] is True
    assert platform_rules.PLATFORM_CHAR_LIMITS["slack"] == 4000
    assert platform_rules.media_first_notice("slack") is None


def test_create_post_passes_slack_channel_to_the_drafts_route():
    spec = server._draft_spec(
        text="hi", account_id="acc1", hashtags=None, goal=None, user_tags=None, slack_channel="#launch"
    )
    assert spec == {"accountId": "acc1", "text": "hi", "slackChannel": "#launch"}
    # Unset leaves the route to the account's default channel.
    assert "slackChannel" not in server._draft_spec(text="hi", account_id="acc1", hashtags=None, goal=None, user_tags=None)


def test_the_tools_take_slack_channel_without_a_new_tool():
    import inspect

    for tool in (server.create_post, server.update_post_tool):
        fn = getattr(tool, "fn", tool)
        assert "slack_channel" in inspect.signature(fn).parameters, tool
    assert "slack_channel" in server._BULK_UPDATE_FIELDS
    assert "slackChannel" in server._DRAFT_ROW_KEYS
    assert "slack_channel_required" in server._GUARD_CODES
