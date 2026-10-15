"""Per-platform post settings over MCP, at parity with the web composer.

The composer writes `platformMetadata[accountId]` (Instagram publish type,
Pinterest pin title, YouTube privacy/title/category/kids, TikTok audience and
disclosures). Until this, MCP could set only a Pinterest board, so a post
drafted from an AI could not be finished without opening antwork.io.

Pinned here: settings land where the publisher reads them; unknown keys and
wrong platforms are refused, not dropped; an update merges and a null clears;
the model can never set TikTok settings, only the card can, and only to an
option TikTok offered; and a reschedule passes the same gate schedule_post runs.
"""

from __future__ import annotations

import asyncio
import re
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

from app.mcp import nextjs_client, platform_options, server

WID = "ws-1"

ACCOUNTS = {
    "acc-yt": {"id": "acc-yt", "workspaceId": WID, "platform": "youtube", "isActive": True},
    "acc-ig": {"id": "acc-ig", "workspaceId": WID, "platform": "instagram", "isActive": True},
    "acc-li": {"id": "acc-li", "workspaceId": WID, "platform": "linkedin", "isActive": True},
    "acc-fb": {"id": "acc-fb", "workspaceId": WID, "platform": "facebook", "isActive": True},
    "acc-pin": {"id": "acc-pin", "workspaceId": WID, "platform": "pinterest", "isActive": True},
    "acc-tt": {"id": "acc-tt", "workspaceId": WID, "platform": "tiktok", "isActive": True},
    "acc-yt-used": {
        "id": "acc-yt-used",
        "workspaceId": WID,
        "platform": "youtube",
        "isActive": True,
        "postDefaults": {"privacyStatus": "unlisted", "categoryId": "28", "madeForKids": False},
    },
    "acc-pin-used": {
        "id": "acc-pin-used",
        "workspaceId": WID,
        "platform": "pinterest",
        "isActive": True,
        "postDefaults": {"boardId": "board-1"},
    },
    # A TikTok doc carrying postDefaults must still prefill nothing.
    "acc-tt-used": {
        "id": "acc-tt-used",
        "workspaceId": WID,
        "platform": "tiktok",
        "isActive": True,
        "postDefaults": {"privacyLevel": "PUBLIC_TO_EVERYONE"},
    },
}

CREATOR = {
    "privacyLevelOptions": ["PUBLIC_TO_EVERYONE", "SELF_ONLY"],
    "commentDisabled": False,
    "duetDisabled": False,
    "stitchDisabled": True,
}


@pytest.fixture(autouse=True)
def _write_scope():
    from app.mcp import context

    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


@pytest.fixture
def drafts():
    written: list[dict] = []

    def _create_draft_post(**kwargs):
        written.append(kwargs)
        return f"post-{len(written)}"

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", side_effect=_create_draft_post),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async"),
    ):
        yield written


def _create(**kwargs):
    return asyncio.run(server.create_post(text="A video about bread.", **kwargs))


class TestCreatePost:
    def test_youtube_settings_are_stored_where_the_publisher_reads_them(self, drafts):
        result = _create(
            account_id="acc-yt",
            platform_options={"privacyStatus": "unlisted", "title": " Bread ", "madeForKids": False},
        )
        assert result["success"] is True
        assert drafts[0]["platform_metadata"] == {
            "acc-yt": {"privacyStatus": "unlisted", "title": "Bread", "madeForKids": False}
        }
        assert result["platformOptions"]["values"]["title"] == "Bread"
        assert "derivedTitle" not in result

    def test_unknown_key_is_refused_not_dropped(self, drafts):
        result = _create(account_id="acc-yt", platform_options={"thumbnail": "x"})
        assert "Unknown youtube setting" in result["error"]
        assert drafts == []

    def test_bad_enum_is_refused(self, drafts):
        result = _create(account_id="acc-ig", platform_options={"publishType": "reel"})
        assert "publishType must be one of" in result["error"]

    def test_facebook_story_is_stored_where_the_publisher_reads_it(self, drafts):
        result = _create(account_id="acc-fb", platform_options={"publishType": "story"})
        assert result["success"] is True
        assert drafts[0]["platform_metadata"] == {"acc-fb": {"publishType": "story"}}

    def test_facebook_card_offers_feed_or_story(self):
        fields = platform_options.fields_for("facebook")
        assert [f["key"] for f in fields] == ["publishType"]
        assert [o["value"] for o in fields[0]["options"]] == ["timeline", "story"]

    def test_title_over_limit_is_refused(self, drafts):
        result = _create(account_id="acc-yt", platform_options={"title": "x" * 101})
        assert "limit is 100" in result["error"]

    def test_platform_without_settings_is_refused(self, drafts):
        result = _create(account_id="acc-li", platform_options={"title": "x"})
        assert "no settings" in result["error"]

    def test_model_cannot_set_tiktok_settings(self, drafts):
        result = _create(account_id="acc-tt", platform_options={"privacyLevel": "SELF_ONLY"})
        assert result["error"] == "tiktok_settings_need_the_creator"
        assert drafts == []

    def test_empty_options_change_nothing(self, drafts):
        _create(account_id="acc-yt", platform_options={})
        assert drafts[0]["platform_metadata"] is None


class TestPinterestNewBoard:
    """update_post `platform_options.newBoardName`: the composer's "Create board".

    The board is made by the Next.js app (same helper as the web dialog) and the
    post is bound to it as `boardId`, as the dialog binds the composer's post.
    The post card's "New board" entry sends the same call. Only update_post
    takes it: it is the tool declared as reaching the platform (openWorldHint),
    and create_post saves a draft without touching Pinterest.
    """

    BOARD = {"board": {"id": "b-new", "name": "Bread", "description": ""}}

    POST = {
        "id": "p1", "workspaceId": WID, "accountId": "acc-pin", "platform": "pinterest",
        "status": "draft", "text": "Bread", "platformMetadata": {"acc-pin": {"boardId": "b-old"}},
    }

    def _run(self, post=None, create=None, **kwargs):
        writes: list[dict] = []
        create = create or patch.object(
            nextjs_client, "create_pinterest_board", return_value=self.BOARD
        )
        with (
            create as made,
            patch.object(server, "get_post_by_id", return_value=dict(post or self.POST)),
            patch.object(server, "resolve_workspace_id", new=AsyncMock(return_value=WID)),
            patch.object(server, "update_post", side_effect=lambda **kw: writes.append(kw)),
            patch.object(server, "get_user_id", return_value="user-1"),
            patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
            patch.object(server, "_publish_blockers", return_value=None),
            patch.object(server.pinterest_boards, "validate_board_choice", new=AsyncMock(return_value=None)),
        ):
            result = asyncio.run(server.update_post_tool(post_id="p1", **kwargs))
        return result, writes, made

    def test_normalize_hands_the_name_back_beside_the_patch(self):
        assert platform_options.normalize(
            "pinterest", {"newBoardName": "  Bread ", "pinTitle": "Loaf"}, allow_actions=True
        ) == {"patch": {"pinTitle": "Loaf"}, "newBoardName": "Bread"}

    def test_update_post_makes_the_board_and_pins_the_post_to_it(self):
        result, writes, made = self._run(platform_options={"newBoardName": " Bread "})
        made.assert_called_once_with(WID, "acc-pin", "Bread")
        assert result["success"] is True
        assert writes[0]["platform_metadata_patch"] == {"acc-pin": {"boardId": "b-new"}}
        assert result["pinterestBoardCreated"] == {"id": "b-new", "name": "Bread"}
        assert "pinterest_board_id" in result["updatedFields"]

    def test_create_post_does_not_take_it(self, drafts):
        with patch.object(nextjs_client, "create_pinterest_board") as made:
            result = _create(account_id="acc-pin", platform_options={"newBoardName": "Bread"})
        assert "update_post" in result["error"]
        made.assert_not_called()
        assert drafts == []

    def test_empty_name_is_refused(self):
        result, writes, made = self._run(platform_options={"newBoardName": "  "})
        assert "name of the board" in result["error"]
        made.assert_not_called()
        assert writes == []

    def test_only_pinterest_takes_it(self):
        post = {**self.POST, "accountId": "acc-ig", "platform": "instagram", "platformMetadata": {}}
        result, writes, made = self._run(post=post, platform_options={"newBoardName": "Bread"})
        assert "Unknown instagram setting" in result["error"]
        made.assert_not_called()

    def test_board_id_and_new_board_together_are_refused(self):
        result, writes, made = self._run(
            pinterest_board_id="b-1", platform_options={"newBoardName": "Bread"}
        )
        assert "Pass one of them" in result["error"]
        made.assert_not_called()
        assert writes == []

    def test_a_bad_setting_creates_no_board(self):
        result, writes, made = self._run(
            platform_options={"newBoardName": "Bread", "pinTitle": "x" * 101}
        )
        assert "limit is 100" in result["error"]
        made.assert_not_called()

    def test_pinterest_refusal_is_relayed_and_nothing_is_written(self):
        refusal = nextjs_client.InternalRefusal(
            {
                "error": "pinterest_board_create_failed",
                "message": "Pinterest did not create the board: You already have a board with this name.",
                "reconnect": False,
            }
        )
        result, writes, _ = self._run(
            create=patch.object(nextjs_client, "create_pinterest_board", side_effect=refusal),
            platform_options={"newBoardName": "Bread"},
        )
        assert result["error"] == "pinterest_board_create_failed"
        assert "already have a board" in result["message"]
        assert writes == []

    def test_card_has_no_stored_field_for_it(self):
        assert "newBoardName" not in [f["key"] for f in platform_options.fields_for("pinterest")]

    def test_only_the_open_world_tool_reaches_pinterest(self):
        by_name = {t.name: t for t in asyncio.run(server.mcp.list_tools())}
        assert by_name["update_post"].annotations.open_world_hint is True
        assert by_name["create_post"].annotations.open_world_hint is False


class TestRememberedSettings:
    """A new draft starts from the account's last published post's settings."""

    def test_youtube_draft_starts_from_the_last_post(self, drafts):
        result = _create(account_id="acc-yt-used")
        assert drafts[0]["platform_metadata"] == {
            "acc-yt-used": {"privacyStatus": "unlisted", "categoryId": "28", "madeForKids": False}
        }
        assert result["prefilledSettings"]["values"]["categoryId"] == "28"

    def test_an_explicit_choice_beats_the_remembered_one(self, drafts):
        _create(account_id="acc-yt-used", platform_options={"privacyStatus": "public"})
        assert drafts[0]["platform_metadata"]["acc-yt-used"]["privacyStatus"] == "public"
        assert drafts[0]["platform_metadata"]["acc-yt-used"]["categoryId"] == "28"

    def test_remembered_board_is_used_when_it_still_exists(self, drafts):
        with (
            patch.object(server.pinterest_boards, "validate_board_choice", new=AsyncMock(return_value=None)),
            patch.object(server.pinterest_boards, "draft_board_notice", new=AsyncMock(return_value=None)),
        ):
            result = _create(account_id="acc-pin-used")
        assert drafts[0]["platform_metadata"] == {"acc-pin-used": {"boardId": "board-1"}}
        assert result["pinterestBoardId"] == "board-1"

    def test_a_deleted_board_is_not_remembered(self, drafts):
        with (
            patch.object(
                server.pinterest_boards, "validate_board_choice",
                new=AsyncMock(return_value={"error": "unknown board"}),
            ),
            patch.object(server.pinterest_boards, "draft_board_notice", new=AsyncMock(return_value=None)),
        ):
            result = _create(account_id="acc-pin-used")
        assert drafts[0]["platform_metadata"] is None
        assert "prefilledSettings" not in result

    def test_tiktok_never_prefills(self, drafts):
        result = _create(account_id="acc-tt-used")
        assert drafts[0]["platform_metadata"] is None
        assert "prefilledSettings" not in result


class TestUpdatePost:
    POST = {
        "id": "p1",
        "workspaceId": WID,
        "accountId": "acc-yt",
        "platform": "youtube",
        "status": "draft",
        "text": "A video about bread.",
        "platformMetadata": {"acc-yt": {"privacyStatus": "private", "title": "Old"}},
    }

    def _update(self, post=None, **kwargs):
        writes: list[dict] = []
        with (
            patch.object(server, "get_post_by_id", return_value=dict(post or self.POST)),
            patch.object(server, "resolve_workspace_id", new=AsyncMock(return_value=WID)),
            patch.object(server, "update_post", side_effect=lambda **kw: writes.append(kw)),
            patch.object(server, "get_user_id", return_value="user-1"),
            patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
            patch.object(server, "_publish_blockers", return_value=None),
            patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
            patch.object(nextjs_client, "schedule_post", return_value={"success": True}) as sched,
        ):
            result = asyncio.run(server.update_post_tool(post_id="p1", **kwargs))
        return result, writes, sched

    def test_patch_merges_and_null_clears(self):
        result, writes, _ = self._update(platform_options={"categoryId": "28", "title": None})
        assert writes[0]["platform_metadata_patch"] == {
            "acc-yt": {"categoryId": "28", "title": None}
        }
        assert "platform_options" in result["updatedFields"]

    def test_model_cannot_set_tiktok_settings(self):
        post = {**self.POST, "accountId": "acc-tt", "platform": "tiktok", "platformMetadata": {}}
        result, writes, _ = self._update(post=post, platform_options={"privacyLevel": "SELF_ONLY"})
        assert result["error"] == "tiktok_settings_need_the_creator"
        assert writes == []

    def test_reschedule_over_the_limit_is_refused_before_any_write(self):
        post = {**self.POST, "accountId": "acc-x", "platform": "x", "platformMetadata": {}}
        result, writes, sched = self._update(
            post=post, text="y" * 400, scheduled_for="2099-01-01T10:00:00+00:00"
        )
        assert result["error"] == "over_character_limit"
        assert writes == []
        sched.assert_not_called()

    def test_reschedule_within_rules_goes_through(self):
        result, writes, sched = self._update(scheduled_for="2099-01-01T10:00:00+00:00")
        assert result["success"] is True
        sched.assert_called_once()


class TestTikTokCardTools:
    POST = {
        "id": "p1",
        "workspaceId": WID,
        "accountId": "acc-tt",
        "platform": "tiktok",
        "status": "draft",
        "platformMetadata": {},
    }

    def _set(self, **kwargs):
        writes: list[dict] = []
        with (
            patch.object(server, "get_post_by_id", return_value=dict(self.POST)),
            patch.object(server, "resolve_workspace_id", new=AsyncMock(return_value=WID)),
            patch.object(server, "update_post", side_effect=lambda **kw: writes.append(kw)),
            patch.object(server, "get_user_id", return_value="user-1"),
            patch.object(server, "_publish_blockers", return_value=None),
            patch.object(nextjs_client, "tiktok_creator_info", return_value=CREATOR),
        ):
            result = asyncio.run(server.set_tiktok_post_options(post_id="p1", **kwargs))
        return result, writes

    def test_refused_without_the_bridge_marker(self):
        result, writes = self._set(privacy_level="SELF_ONLY")
        assert result["error"] == "tiktok_settings_need_the_creator"
        assert writes == []

    def test_option_tiktok_did_not_offer_is_refused(self):
        result, writes = self._set(privacy_level="MUTUAL_FOLLOW_FRIENDS", from_ui_bridge=True)
        assert "options TikTok offers" in result["error"]
        assert writes == []

    def test_branded_content_cannot_be_private(self):
        result, _ = self._set(privacy_level="SELF_ONLY", branded_content=True, from_ui_bridge=True)
        assert "can't be private" in result["error"]

    def test_choice_is_stored_and_unset_flags_are_cleared(self):
        result, writes = self._set(
            privacy_level="PUBLIC_TO_EVERYONE", allow_comments=True, allow_duet=False,
            ai_generated=True, from_ui_bridge=True,
        )
        assert result["success"] is True
        assert writes[0]["platform_metadata_patch"] == {
            "acc-tt": {
                "privacyLevel": "PUBLIC_TO_EVERYONE",
                "allowComments": True,
                "allowDuet": False,
                "brandedContent": None,
                "brandOrganic": None,
                "aiGenerated": True,
            }
        }

    def test_an_interaction_the_creator_switched_off_is_refused(self):
        result, writes = self._set(
            privacy_level="PUBLIC_TO_EVERYONE", allow_stitch=True, from_ui_bridge=True
        )
        assert result["error"] == "This TikTok account has Stitch turned off."
        assert writes == []

    def test_duet_and_stitch_are_stored_like_the_composer_writes_them(self):
        result, writes = self._set(
            privacy_level="PUBLIC_TO_EVERYONE", allow_duet=True, allow_stitch=False,
            from_ui_bridge=True,
        )
        assert result["success"] is True
        stored = writes[0]["platform_metadata_patch"]["acc-tt"]
        assert stored["allowDuet"] is True
        assert stored["allowStitch"] is False

    def test_card_tool_accepts_duet_and_stitch(self):
        import inspect

        params = inspect.signature(server.set_tiktok_post_options).parameters
        assert "allow_duet" in params and "allow_stitch" in params

    def test_settings_lookup_needs_the_bridge_marker(self):
        result = asyncio.run(server.get_post_settings(post_id="p1"))
        assert "iframe-internal" in result["error"]


def test_youtube_categories_match_the_composer():
    source = (
        Path(__file__).resolve().parents[3] / "src" / "lib" / "platforms" / "youtube" / "categories.ts"
    )
    if not source.exists():
        pytest.skip("app source not present (agent-only checkout)")
    ts_ids = re.findall(r"id: '(\d+)'", source.read_text())
    assert [c["value"] for c in platform_options.YOUTUBE_CATEGORIES] == ts_ids


def test_remembered_settings_match_the_publish_route():
    """`post_defaults.py` reads what `post-defaults.ts` writes: same keys."""
    from app.mcp import post_defaults

    source = Path(__file__).resolve().parents[3] / "src" / "lib" / "platforms" / "post-defaults.ts"
    if not source.exists():
        pytest.skip("app source not present (agent-only checkout)")
    block = re.search(r"STICKY_POST_SETTINGS[^=]*=\s*\{(.*?)\n\}", source.read_text(), re.S)
    assert block
    ts = {
        platform: tuple(re.findall(r"'(\w+)'", keys))
        for platform, keys in re.findall(r"(\w+): \[([^\]]*)\]", block.group(1))
    }
    assert ts == post_defaults.STICKY_POST_SETTINGS
