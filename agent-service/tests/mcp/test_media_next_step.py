"""A media-only platform: ask for the image first, then say how to add it here.

On 2026-10-09 a new user drafted several Instagram posts across requests
from Claude and never attached anything. `mediaRequired` reached the model each
time, but it read as a tool recipe for the model, and nothing told it to hand
the user the one action that unblocks the draft, which in the Claude apps is
the post card's Add media button.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.mcp import platform_rules as rules
from app.mcp import server

WID = "ws-1"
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

CLAUDE = {"ui": True, "ui_actions": True}
CHATGPT = {"ui": True, "ui_actions": False}
CLI = {"ui": False, "ui_actions": False}


class TestMediaNextStep:
    def test_claude_points_at_add_media_on_the_card(self):
        step = rules.media_next_step("instagram", **CLAUDE, card_shown=True)
        assert "Add media" in step and "card above" in step
        assert "Instagram needs an image or video" in step

    def test_claude_after_a_campaign_opens_the_card_first(self):
        # create_campaign renders the posts table, which has no Add media.
        step = rules.media_next_step("instagram", **CLAUDE, card_shown=False)
        assert "get_post(post_id)" in step and "Add media" in step
        assert "card above" not in step

    def test_chatgpt_never_points_at_the_inert_button(self):
        step = rules.media_next_step("instagram", **CHATGPT, card_shown=True)
        assert "attach_chatgpt_file" in step
        assert "Add media" not in step

    def test_shell_clients_get_the_signed_url_upload(self):
        step = rules.media_next_step("instagram", **CLI, card_shown=True)
        assert "request_upload_url" in step and "register_uploaded_media" in step

    def test_video_only_platforms_ask_for_a_video(self):
        assert "TikTok needs a video" in rules.media_next_step("tiktok", **CLAUDE, card_shown=True)

    def test_says_not_to_draft_again(self):
        assert "Do not draft another version" in rules.media_next_step("instagram", **CLAUDE, card_shown=True)

    def test_library_route_is_always_offered(self):
        for host in (CLAUDE, CHATGPT, CLI):
            assert "attach_media" in rules.media_next_step("pinterest", **host, card_shown=True)

    @pytest.mark.parametrize("platform", ["linkedin", "x", "facebook", "threads"])
    def test_silent_where_media_is_optional(self, platform):
        assert rules.media_next_step(platform, **CLAUDE, card_shown=True) is None
        assert rules.media_first_notice(platform, **CLAUDE) is None


class TestMediaFirstNotice:
    def test_asks_before_drafting(self):
        notice = rules.media_first_notice("instagram", **CLAUDE)
        assert notice["requires"] == "media"
        assert "Before drafting, ask the user" in notice["message"]
        assert "Add media" in notice["howToAdd"]

    def test_chatgpt_how_to_add(self):
        assert "attach_chatgpt_file" in rules.media_first_notice("instagram", **CHATGPT)["howToAdd"]


@pytest.fixture
def env():
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", side_effect=lambda **_k: "post-1"),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async", side_effect=lambda *a, **k: None),
        patch.object(server, "host_supports_ui", return_value=True),
        patch.object(server, "host_supports_ui_actions", return_value=True),
    ):
        yield


class TestCreatePostCarriesIt:
    def test_instagram_draft_without_media_says_click_add_media(self, env):
        result = asyncio.run(server.create_post(account_id="acc-ig", text="Hello"))
        step = result["mediaRequired"]["nextStep"]
        assert "Add media" in step and "card above" in step

    def test_linkedin_draft_has_no_media_notice(self, env):
        result = asyncio.run(server.create_post(account_id="acc-li", text="Hello"))
        assert "mediaRequired" not in result
