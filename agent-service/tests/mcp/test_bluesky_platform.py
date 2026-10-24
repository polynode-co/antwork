"""The MCP surface accepts Bluesky as a ninth platform.

Everything the agent knows about a platform comes from the shared rules file
(`platform_rules.json`, generated from the web app's), so most of this is a
check that the rules reached the Python side intact and that the tools read
them: the platform is valid and named in the instructions. Its connect link
and requirement come from `buildConnectLinks` (`internal-connect-urls.test.ts`),
and the counting and media rules are TypeScript's (`post-readiness.ts`).
"""

from __future__ import annotations

from app.mcp import platform_rules, server


def test_bluesky_is_a_valid_platform():
    assert "bluesky" in server.VALID_PLATFORMS
    assert platform_rules.PLATFORM_MEDIA_RULES["bluesky"]["displayName"] == "Bluesky"


def test_text_only_bluesky_posts_get_no_media_first_notice():
    assert platform_rules.media_first_notice("bluesky") is None


def test_instructions_name_the_bluesky_limit():
    assert "Bluesky 300" in server._char_limit_sentence()
