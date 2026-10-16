"""Pinterest boards over MCP.

A pin cannot exist outside a board. Until this, MCP had no way to name one, so
every Pinterest draft a model wrote leaned on the publisher's first-board
fallback — broken until #1341 — and a user with several boards never chose.

Pinned here: the board reaches Firestore in the shape the publisher reads
(`platformMetadata[accountId].boardId`); an unknown board is refused with the
real list so the model retries in one hop; a board is refused on a
non-Pinterest account; a draft without a board tells the model what to do,
and says so loudly when the account has none; and none of this costs the draft
when Pinterest cannot be asked.
"""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from app.mcp import nextjs_client, pinterest_boards, server

WID = "ws-1"

ACCOUNTS = {
    "acc-pin": {
        "id": "acc-pin",
        "workspaceId": WID,
        "platform": "pinterest",
        "accountName": "Example Face Co",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
    "acc-li": {
        "id": "acc-li",
        "workspaceId": WID,
        "platform": "linkedin",
        "accountName": "Iker on LinkedIn",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
}

TWO_BOARDS = {"boards": [{"id": "b1", "name": "Recipes"}, {"id": "b2", "name": "Travel"}]}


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


def _boards(response):
    return patch.object(nextjs_client, "list_pinterest_boards", return_value=response)


def _create(**kwargs):
    return asyncio.run(server.create_post(text="A pin about recipes.", **kwargs))


class TestCreatePost:
    def test_board_is_stored_where_the_publisher_reads_it(self, drafts):
        with _boards(TWO_BOARDS):
            result = _create(account_id="acc-pin", pinterest_board_id="b2")
        assert result["success"] is True
        assert drafts[0]["platform_metadata"] == {"acc-pin": {"boardId": "b2"}}
        assert result["pinterestBoardId"] == "b2"
        assert "pinterestBoard" not in result

    def test_unknown_board_is_refused_with_the_real_list(self, drafts):
        with _boards(TWO_BOARDS):
            result = _create(account_id="acc-pin", pinterest_board_id="nope")
        assert result["error"] == "unknown_pinterest_board"
        assert [b["id"] for b in result["boards"]] == ["b1", "b2"]
        assert drafts == []

    def test_board_on_a_non_pinterest_account_is_refused(self, drafts):
        result = _create(account_id="acc-li", pinterest_board_id="b1")
        assert "Pinterest" in result["error"]
        assert drafts == []

    def test_no_board_with_several_tells_the_model_to_ask(self, drafts):
        with _boards(TWO_BOARDS):
            result = _create(account_id="acc-pin")
        notice = result["pinterestBoard"]
        assert notice["boardChosen"] is False
        assert len(notice["boards"]) == 2
        assert "Ask the user" in notice["message"]
        assert drafts[0]["platform_metadata"] is None

    def test_account_with_no_boards_is_flagged_as_unpublishable(self, drafts):
        with _boards({"boards": []}):
            result = _create(account_id="acc-pin")
        notice = result["pinterestBoard"]
        assert notice["cannotPublish"] is True
        assert "NO boards" in notice["message"]

    def test_pinterest_being_unreachable_does_not_cost_the_draft(self, drafts):
        refusal = nextjs_client.InternalRefusal(
            {"error": "pinterest_boards_unavailable", "message": "token", "reconnect": True}
        )
        with patch.object(nextjs_client, "list_pinterest_boards", side_effect=refusal):
            result = _create(account_id="acc-pin", pinterest_board_id="b9")
        # The id cannot be checked, so it is kept; the publisher is the backstop.
        assert result["success"] is True
        assert drafts[0]["platform_metadata"] == {"acc-pin": {"boardId": "b9"}}

    def test_non_pinterest_draft_makes_no_board_lookup(self, drafts):
        with patch.object(nextjs_client, "list_pinterest_boards") as lookup:
            result = _create(account_id="acc-li")
        assert result["success"] is True
        lookup.assert_not_called()
        assert "pinterestBoard" not in result


class TestCreateCampaign:
    def test_variant_board_reaches_its_own_post(self, drafts):
        with _boards(TWO_BOARDS):
            result = asyncio.run(
                server.create_campaign(
                    variants=[
                        {"account_id": "acc-pin", "text": "Pin copy.", "pinterest_board_id": "b1"},
                        {"account_id": "acc-li", "text": "LinkedIn copy."},
                    ]
                )
            )
        assert result["success"] is True
        by_account = {d["account_id"]: d for d in drafts}
        assert by_account["acc-pin"]["platform_metadata"] == {"acc-pin": {"boardId": "b1"}}
        assert by_account["acc-li"]["platform_metadata"] is None

    def test_bad_variant_board_fails_alone(self, drafts):
        with _boards(TWO_BOARDS):
            result = asyncio.run(
                server.create_campaign(
                    variants=[
                        {"account_id": "acc-pin", "text": "Pin copy.", "pinterest_board_id": "zz"},
                        {"account_id": "acc-li", "text": "LinkedIn copy."},
                    ]
                )
            )
        rejected = [p for p in result["results"] if p.get("status") == "rejected"]
        assert len(rejected) == 1 and rejected[0]["accountId"] == "acc-pin"
        assert rejected[0]["boards"]
        assert [d["account_id"] for d in drafts] == ["acc-li"]


class TestGetPostContext:
    def _run(self, **kwargs):
        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_workspace", return_value={"name": "Example"}),
            patch.object(server, "_context_posts_for_accounts", side_effect=lambda *_a: {}),
            patch.object(
                server,
                "_resolve_account_for_platform",
                side_effect=lambda _w, p, _a: {**ACCOUNTS["acc-pin" if p == "pinterest" else "acc-li"]},
            ),
            patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        ):
            return asyncio.run(server.get_post_context(**kwargs))

    def test_pinterest_account_carries_its_boards(self):
        with _boards(TWO_BOARDS):
            result = self._run(platform="pinterest")
        assert [b["id"] for b in result["account"]["boards"]] == ["b1", "b2"]
        assert "boardInstruction" in result["account"]

    def test_other_platforms_carry_no_boards(self):
        with patch.object(nextjs_client, "list_pinterest_boards") as lookup:
            result = self._run(platform="linkedin")
        assert "boards" not in result["account"]
        lookup.assert_not_called()

    def test_multi_account_context_adds_boards_only_to_pinterest(self):
        with _boards({"boards": []}):
            result = self._run(account_ids=["acc-pin", "acc-li"])
        by_id = {a["accountId"]: a for a in result["accounts"]}
        assert by_id["acc-pin"]["boards"] == []
        assert "NO boards" in by_id["acc-pin"]["boardInstruction"]
        assert "boards" not in by_id["acc-li"]


class TestUpdatePost:
    POST = {
        "id": "p1",
        "workspaceId": WID,
        "accountId": "acc-pin",
        "platform": "pinterest",
        "status": "draft",
        "platformMetadata": {"acc-pin": {"pinTitle": "Keep me"}},
    }

    def _run(self, **kwargs):
        writes: list[dict] = []
        with (
            patch.object(server, "get_post_by_id", return_value=dict(self.POST)),
            patch.object(server, "resolve_workspace_id", new=AsyncMock(return_value=WID)),
            patch.object(server, "update_post", side_effect=lambda **kw: writes.append(kw)),
            patch.object(server, "get_user_id", return_value="user-1"),
            patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
            patch.object(server, "_publish_blockers", return_value=None),
            patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        ):
            result = asyncio.run(server.update_post_tool(post_id="p1", **kwargs))
        return result, writes

    def test_board_is_merged_not_replaced(self):
        with _boards(TWO_BOARDS):
            result, writes = self._run(pinterest_board_id="b1")
        assert result["success"] is True
        # A field-level patch: the pin title stored beside it is untouched.
        assert writes[0]["platform_metadata_patch"] == {"acc-pin": {"boardId": "b1"}}
        assert "pinterest_board_id" in result["updatedFields"]

    def test_unknown_board_is_refused_before_any_write(self):
        with _boards(TWO_BOARDS):
            result, writes = self._run(pinterest_board_id="zz")
        assert result["error"] == "unknown_pinterest_board"
        assert result["postId"] == "p1"
        assert writes == []

    def test_board_on_a_post_rebound_to_linkedin_is_refused(self):
        result, writes = self._run(account_id="acc-li", pinterest_board_id="b1")
        assert "Pinterest" in result["error"]
        assert writes == []


class TestInstructionText:
    def test_single_board_needs_no_question(self):
        assert "No need to ask" in pinterest_boards.board_instruction([{"id": "b", "name": "Only"}])

    def test_server_instructions_mention_the_board_parameter(self):
        assert "pinterest_board_id" in server.mcp.instructions

    def test_no_boards_names_the_ways_to_create_one(self):
        text = pinterest_boards.board_instruction([])
        assert "newBoardName" in text
        assert "settingsUrl" in text


class TestCreateBoard:
    """`create_board` relays Pinterest's refusal and never raises."""

    def test_returns_the_board_pinterest_made(self):
        made = {"board": {"id": "b9", "name": "Bread", "description": ""}}
        with patch.object(nextjs_client, "create_pinterest_board", return_value=made) as call:
            result = asyncio.run(pinterest_boards.create_board(WID, "acc-pin", "Bread"))
        call.assert_called_once_with(WID, "acc-pin", "Bread")
        assert result == {"board": {"id": "b9", "name": "Bread"}}

    def test_reconnect_is_carried_through(self):
        refusal = nextjs_client.InternalRefusal(
            {"error": "pinterest_board_create_failed", "message": "reconnect", "reconnect": True}
        )
        with patch.object(nextjs_client, "create_pinterest_board", side_effect=refusal):
            result = asyncio.run(pinterest_boards.create_board(WID, "acc-pin", "Bread"))
        assert result == {
            "error": "pinterest_board_create_failed",
            "message": "reconnect",
            "reconnect": True,
        }

    def test_a_broken_internal_call_is_an_error_payload(self):
        with patch.object(nextjs_client, "create_pinterest_board", side_effect=RuntimeError("boom")):
            result = asyncio.run(pinterest_boards.create_board(WID, "acc-pin", "Bread"))
        assert result["error"] == "pinterest_board_create_failed"
