"""The MCP surface accepts Telegram channels as a platform.

As with Bluesky, the agent's knowledge of a platform is the shared rules file
(`platform_rules.json`, generated from the web app's): this checks that the
rules reached the Python side and that the tools read them. Counting, the
caption limit and the media rules are TypeScript's (`post-readiness.ts`); the
connect link and requirement come from `buildConnectLinks`.
"""

from __future__ import annotations

from app.mcp import platform_rules, server


def test_telegram_is_a_valid_platform():
    assert "telegram" in server.VALID_PLATFORMS
    assert platform_rules.PLATFORM_MEDIA_RULES["telegram"]["displayName"] == "Telegram"


def test_telegram_needs_no_media_first():
    assert platform_rules.media_first_notice("telegram") is None


def test_telegram_albums_take_ten_and_mix_photos_with_video():
    rule = platform_rules.PLATFORM_MEDIA_RULES["telegram"]
    assert rule["maxTotalItems"] == 10
    assert rule["canMixImageAndVideo"] is True


def test_instructions_name_the_telegram_limits():
    sentence = server._char_limit_sentence()
    assert "Telegram 4096 (1024 with media)" in sentence
