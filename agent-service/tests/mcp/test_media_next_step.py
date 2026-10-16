"""A media-only platform: ask for the image first, then say how to add it.

On 2026-10-09 a new user drafted several Instagram posts across requests
from Claude and never attached anything. `mediaRequired` reached the model each
time, but it read as a tool recipe for the model, and nothing told it to hand
the user the one action that unblocks the draft. That action is now the post's
`mediaUrl`: the draft in the Antwork composer with the media picker open, on
every client.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.mcp import platform_rules as rules
from app.mcp import server

WID = "ws-1"
MEDIA_URL = "https://antwork.io/workspace/ws-1/compose?postId=post-1&focus=media"
ACCOUNTS = {
    "acc-ig": {
        "id": "acc-ig",
        "workspaceId": WID,
        "platform": "instagram",
        "accountName": "Ig",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
    "acc-li": {
        "id": "acc-li",
        "workspaceId": WID,
        "platform": "linkedin",
        "accountName": "Li",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
}


class TestMediaNextStep:
    def test_points_at_the_media_url(self):
        step = rules.media_next_step("instagram", MEDIA_URL)
        assert MEDIA_URL in step
        assert "Instagram needs an image or video" in step
        assert "card" not in step.lower() and "Add media" not in step

    def test_names_the_field_when_there_is_no_url(self):
        assert "`mediaUrl`" in rules.media_next_step("instagram", None)

    def test_names_add_media_without_host_specific_routing(self):
        # Which source fits which client (a ChatGPT attachment, a sandbox
        # file) is said once, in add_media's parameter descriptions, not in
        # every refusal and every draft notice.
        step = rules.media_next_step("instagram", MEDIA_URL)
        assert "add_media" in step and "attach_to_post_ids" in step
        assert "ChatGPT" not in step and "curl" not in step
        assert "ChatGPT" not in rules._FIX_HINT

    def test_video_only_platforms_ask_for_a_video(self):
        assert "TikTok needs a video" in rules.media_next_step("tiktok", MEDIA_URL)

    def test_says_not_to_draft_again(self):
        assert "Do not draft another version" in rules.media_next_step("instagram", MEDIA_URL)

    @pytest.mark.parametrize("platform", ["linkedin", "x", "facebook", "threads"])
    def test_silent_where_media_is_optional(self, platform):
        assert rules.media_next_step(platform, MEDIA_URL) is None
        assert rules.media_first_notice(platform) is None


class TestMediaFirstNotice:
    def test_asks_before_drafting(self):
        notice = rules.media_first_notice("instagram")
        assert notice["requires"] == "media"
        assert "Before drafting, ask the user" in notice["message"]
        assert "`mediaUrl`" in notice["howToAdd"]
        assert "add_media" in notice["howToAdd"]


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io")
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", side_effect=lambda **_k: "post-1"),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async", side_effect=lambda *a, **k: None),
    ):
        yield


class TestCreatePostCarriesIt:
    def test_instagram_draft_without_media_links_the_media_picker(self, env):
        result = asyncio.run(server.create_post(account_id="acc-ig", text="Hello"))
        notice = result["mediaRequired"]
        assert notice["mediaUrl"] == MEDIA_URL
        assert MEDIA_URL in notice["nextStep"]

    def test_linkedin_draft_has_no_media_notice(self, env):
        result = asyncio.run(server.create_post(account_id="acc-li", text="Hello"))
        assert "mediaRequired" not in result
