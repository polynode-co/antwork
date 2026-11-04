"""Google Business Profile is a public platform.

It was gated (src/lib/platforms/gated.ts) while Google's consent screen was in
testers but never named to an agent. This one is not gated, so it is named
everywhere a public platform is: the
instructions' character limits and the "Valid:" list an error hands back.
"""

from __future__ import annotations

from app.mcp import platform_rules, server
from app.mcp.server import mcp


def test_google_business_is_valid_and_public():
    assert "google_business" in server.VALID_PLATFORMS
    assert "google_business" not in platform_rules.GATED_PLATFORMS
    assert "google_business" in platform_rules.PUBLIC_PLATFORMS


def test_instructions_name_google_business_with_its_limit():
    sentence = server._char_limit_sentence()
    assert "Google Business Profile 1500" in sentence
    assert "Telegram 4096" in sentence
    assert "Google Business Profile 1500" in mcp.instructions


def test_google_business_rules_reach_python():
    rule = platform_rules.PLATFORM_MEDIA_RULES["google_business"]
    assert rule["maxTotalItems"] == 1
    assert rule["supports"] == {"image"}
    assert platform_rules.media_first_notice("google_business") is None
