"""Per-platform post settings over MCP, at parity with the web composer.

The composer writes `platformMetadata[accountId]` (Instagram publish type,
Pinterest pin title, YouTube privacy/title/category/kids, TikTok audience and
disclosures). Until this, MCP could set only a Pinterest board, so a post
drafted from an AI could not be finished without opening antwork.io.

Pinned here: settings land where the publisher reads them; unknown keys and
wrong platforms are refused, not dropped; an update merges and a null clears;
the model can never set TikTok settings (the user does, in the composer at
`settingsUrl`); and a reschedule passes the same gate schedule_post runs.
"""

from __future__ import annotations

import asyncio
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
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async"),
    ):
        yield written


def _create(**kwargs):
    return asyncio.run(server.create_post(text="A video about bread.", **kwargs))


class TestCreatePost:


    def test_facebook_card_offers_feed_story_or_reel(self):
        # A Facebook Reel is its own publish type, with a cover (#3217).
        fields = platform_options.fields_for("facebook")
        assert [f["key"] for f in fields] == ["publishType", "coverUrl", "firstComment"]
        assert [o["value"] for o in fields[0]["options"]] == ["timeline", "story", "reel"]


class TestPinterestNewBoard:
    """update_post `platform_options.newBoardName`: the composer's "Create board".

    The board is made by the Next.js app (same helper as the web dialog) and the
    post is bound to it as `boardId`, as the dialog binds the composer's post.
    The post card's "New board" entry sends the same call. Only update_post
    takes it; create_post saves a draft without touching Pinterest (it is
    open-world for other reasons: `user_tags` looks up LinkedIn Pages and
    Instagram handles).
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


    def test_card_has_no_stored_field_for_it(self):
        assert "newBoardName" not in [f["key"] for f in platform_options.fields_for("pinterest")]

    def test_tools_that_reach_a_platform_say_so(self):
        # create_post (and its `posts`, once create_campaign) reaches an external
        # system, so it must not declare openWorldHint false.
        by_name = {t.name: t for t in asyncio.run(server.mcp.list_tools())}
        for name in ("update_post", "create_post"):
            assert by_name[name].annotations.open_world_hint is True, name


