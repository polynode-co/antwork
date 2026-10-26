"""The MCP surface accepts Discord (channel webhooks) as a platform.

As for Bluesky, everything the agent knows about a platform comes from the
shared rules file (`platform_rules.json`, generated from the web app's), so
this checks that Discord's rules reached the Python side and that the tools
read them. Its connect link and requirement come from `buildConnectLinks`
(`connect-links.test.ts`); publishing is TypeScript's (`discord-publisher.test.ts`).
"""

from __future__ import annotations

from app.mcp import platform_rules, server


def test_discord_is_a_valid_platform():
    assert "discord" in server.VALID_PLATFORMS
    assert platform_rules.PLATFORM_MEDIA_RULES["discord"]["displayName"] == "Discord"


def test_text_only_discord_posts_get_no_media_first_notice():
    assert platform_rules.media_first_notice("discord") is None


def test_instructions_name_the_discord_limit():
    assert "Discord 2000" in server._char_limit_sentence()
