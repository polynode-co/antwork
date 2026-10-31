"""Google Business Profile is a gated platform: valid, but never named.

It works end to end for the allowlisted testers (src/lib/platforms/gated.ts),
so the MCP server accepts it for an account that has it; but until it
launches no agent is told it exists: not in the instructions' limits, not in
the list of valid platforms an error hands back. The connect link and its
requirement are filtered per user by `buildConnectLinks` on the Next side.
"""

from __future__ import annotations

from app.mcp import platform_rules, server
from app.mcp.server import mcp


def test_google_business_is_valid_but_gated():
    assert "google_business" in server.VALID_PLATFORMS
    assert "google_business" in platform_rules.GATED_PLATFORMS
    assert "google_business" not in platform_rules.PUBLIC_PLATFORMS


def test_instructions_do_not_name_a_gated_platform():
    sentence = server._char_limit_sentence()
    assert "Google Business Profile" not in sentence
    assert "Telegram 4096" in sentence
    assert "Google Business Profile" not in mcp.instructions


def test_google_business_rules_reach_python():
    rule = platform_rules.PLATFORM_MEDIA_RULES["google_business"]
    assert rule["maxTotalItems"] == 1
    assert rule["supports"] == {"image"}
    assert platform_rules.media_first_notice("google_business") is None
