"""The MCP surface accepts Google Business Profile as a platform.

As with Telegram, the agent's knowledge of a platform is the shared rules file
(`platform_rules.json`, generated from the web app's): this checks that the
rules reached the Python side and that the tools read them. Counting and the
media rules are TypeScript's (`post-readiness.ts`); the connect link and
requirement come from `buildConnectLinks`.
"""

from __future__ import annotations

from app.mcp import platform_rules, server


def test_google_business_is_a_valid_platform():
    assert "google_business" in server.VALID_PLATFORMS
    assert platform_rules.PLATFORM_MEDIA_RULES["google_business"]["displayName"] == "Google Business Profile"


def test_google_business_needs_no_media_first():
    assert platform_rules.media_first_notice("google_business") is None


def test_google_business_takes_one_photo_and_no_video():
    rule = platform_rules.PLATFORM_MEDIA_RULES["google_business"]
    assert rule["maxTotalItems"] == 1
    assert rule["supports"] == {"image"}


def test_instructions_name_the_google_business_limit():
    assert "Google Business Profile 1500" in server._char_limit_sentence()
