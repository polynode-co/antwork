"""The MCP surface accepts Mastodon as a tenth platform.

As with Bluesky, everything the agent knows about a platform comes from the
shared rules file (`platform_rules.json`, generated from the web app's): the
platform is valid, text-only posts need no media, and the instructions name
its limit. Its connect link and requirement come from `buildConnectLinks`
(`connect-links.test.ts`), and the counting rules are TypeScript's
(`mastodon-count.test.ts`).
"""

from __future__ import annotations

from app.mcp import platform_rules, server


def test_mastodon_is_a_valid_platform():
    assert "mastodon" in server.VALID_PLATFORMS
    assert platform_rules.PLATFORM_MEDIA_RULES["mastodon"]["displayName"] == "Mastodon"


def test_text_only_mastodon_posts_get_no_media_first_notice():
    assert platform_rules.media_first_notice("mastodon") is None


def test_instructions_name_the_mastodon_limit():
    assert "Mastodon 500" in server._char_limit_sentence()


def test_mastodon_counts_links_at_a_flat_23():
    assert platform_rules._RULES["graphemeUrlLength"] == {"mastodon": 23}
