"""@mentions per platform, from the shared rules (`mentions` in platform_rules.json).

Pinned here: X/Threads/Instagram/TikTok/YouTube say nothing (the platform links
@handle itself); Facebook and Pinterest warn the mention publishes as plain
text; LinkedIn warns about any @name no user_tags entry covers; Instagram
refuses more than 20 mentions at draft (blocksPublish) and at publish.
"""

from __future__ import annotations

from app.mcp import platform_rules

TWENTY_ONE = " ".join(f"@user{i}" for i in range(21))


def test_platforms_that_link_handles_say_nothing():
    for platform in ("x", "threads", "instagram", "tiktok", "youtube"):
        assert platform_rules.draft_mention_notice(platform, "Thanks @acme") is None


def test_no_mentions_no_notice():
    assert platform_rules.draft_mention_notice("facebook", "mail me at a@b.com") is None


def test_facebook_and_pinterest_warn_plain_text():
    for platform in ("facebook", "pinterest"):
        notice = platform_rules.draft_mention_notice(platform, "Thanks @acme")
        assert "plain text" in notice["message"]
        assert "blocksPublish" not in notice


def test_linkedin_flags_only_untagged_mentions():
    tags = [{"username": "Acme Inc.", "handle": "acme", "platformId": "urn:li:organization:1"}]
    assert platform_rules.draft_mention_notice("linkedin", "Thanks @Acme Inc.", tags) is None
    notice = platform_rules.draft_mention_notice("linkedin", "Thanks @acme and @bob", tags)
    assert "@bob" in notice["message"] and "@acme" not in notice["message"]


def test_instagram_caps_mentions_at_twenty():
    notice = platform_rules.draft_mention_notice("instagram", TWENTY_ONE)
    assert notice["blocksPublish"] is True
    refusal = platform_rules.check_text_for_publish("instagram", TWENTY_ONE)
    assert refusal["error"] == "too_many_mentions"
    assert platform_rules.check_text_for_publish("x", TWENTY_ONE) is None
