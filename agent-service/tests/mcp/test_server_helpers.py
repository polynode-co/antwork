"""Unit tests for pure MCP server helpers (char limits, platform validation)."""

from __future__ import annotations

from app.mcp import server


class TestCharLimitInfo:
    def test_within_limit(self):
        info = server._char_limit_info("x", "hello")
        assert info["characterCount"] == 5
        assert info["characterLimit"] == 280
        assert info["charactersRemaining"] == 275
        assert "overLimit" not in info

    def test_over_limit_flags_and_warns(self):
        info = server._char_limit_info("x", "a" * 281)
        assert info["overLimit"] is True
        assert info["charactersRemaining"] == -1
        assert "characterLimitWarning" in info

    def test_exact_limit_is_not_over(self):
        info = server._char_limit_info("threads", "a" * 500)
        assert info["charactersRemaining"] == 0
        assert "overLimit" not in info

    def test_unknown_platform_returns_count_only(self):
        assert server._char_limit_info("myspace", "hi") == {"characterCount": 2}

    def test_none_text_counts_zero(self):
        assert server._char_limit_info("x", None)["characterCount"] == 0


class TestValidatePlatforms:
    def test_none_and_empty_are_ok(self):
        assert server._validate_platforms(None) is None
        assert server._validate_platforms([]) is None

    def test_all_valid_returns_none(self):
        assert server._validate_platforms(["linkedin", "x", "threads"]) is None

    def test_invalid_platform_reported(self):
        msg = server._validate_platforms(["linkedin", "myspace"])
        assert msg is not None
        assert "myspace" in msg


class TestPostMediaUrls:
    def test_reads_the_hoisted_shape(self):
        assert server._post_media_urls({"mediaUrls": ["a.mp4"]}) == ["a.mp4"]

    def test_falls_back_to_nested_content(self):
        post = {"content": {"mediaUrls": ["b.mp4"]}}
        assert server._post_media_urls(post) == ["b.mp4"]

    def test_missing_and_junk_entries_dropped(self):
        assert server._post_media_urls({}) == []
        assert server._post_media_urls({"mediaUrls": ["a.mp4", None, "", 7]}) == ["a.mp4"]


class TestPublishBlockers:
    def test_text_only_tiktok_is_blocked(self):
        blocker = server._publish_blockers(
            {"platform": "tiktok", "text": "hello", "mediaUrls": []}
        )
        assert blocker["error"] == "media_required"

    def test_image_on_tiktok_is_blocked(self):
        blocker = server._publish_blockers(
            {"platform": "tiktok", "text": "hello", "mediaUrls": ["x.jpg"]}
        )
        assert blocker["error"] == "media_required"

    def test_video_on_tiktok_clears_the_media_check(self):
        # ...but is still blocked on the audience setting, which TikTok
        # requires the account owner to choose and which MCP cannot supply.
        post = {"platform": "tiktok", "text": "hello", "mediaUrls": ["x.mp4"]}
        assert server._publish_blockers(post)["error"] == "tiktok_privacy_required"

    def test_tiktok_with_video_and_privacy_passes(self):
        post = {
            "platform": "tiktok",
            "text": "hello",
            "mediaUrls": ["x.mp4"],
            "accountId": "acc-1",
            "platformMetadata": {"acc-1": {"privacyLevel": "SELF_ONLY"}},
        }
        assert server._publish_blockers(post) is None

    def test_video_on_a_platform_without_settings_passes(self):
        post = {"platform": "instagram", "text": "hello", "mediaUrls": ["x.mp4"]}
        assert server._publish_blockers(post) is None

    def test_text_only_linkedin_passes(self):
        assert server._publish_blockers(
            {"platform": "linkedin", "text": "hello", "mediaUrls": []}
        ) is None

    def test_empty_text_blocks_before_media(self):
        blocker = server._publish_blockers(
            {"platform": "tiktok", "text": "  ", "mediaUrls": []}
        )
        assert blocker["error"] == "text_required"


class TestPostAccountId:
    def test_extracts_non_empty_string(self):
        assert server._post_account_id({"accountId": "acc-1"}) == "acc-1"

    def test_missing_empty_or_non_string_is_none(self):
        assert server._post_account_id({}) is None
        assert server._post_account_id({"accountId": ""}) is None
        assert server._post_account_id({"accountId": 123}) is None
