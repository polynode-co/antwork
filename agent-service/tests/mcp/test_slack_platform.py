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
