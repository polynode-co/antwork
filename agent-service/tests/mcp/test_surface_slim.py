"""One copy of each fact per result, and a tool list that costs what it says.

A review of the results found the same data sent twice in several results
(`posts` and `results` on a campaign, `id` beside `postId`, a published post's
metrics as raw counters and as measured cells, `summary: None` kept "for one
release"), and server instructions that repeated the tool descriptions at
~4.3k tokens. Each test pins one of those so it does not grow back.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

from app.mcp import server

WID = "ws-1"
X_ACCOUNT = {
    "id": "acc-x",
    "workspaceId": WID,
    "platform": "x",
    "accountName": "@antwork",
    "isActive": True,
    "tokenHealthStatus": "healthy",
}


def _tools() -> dict:
    return {t.name: t for t in server.mcp._tool_manager.list_tools()}


def _passthrough(payload, *_a, **_k):
    return payload


# --- annotations -------------------------------------------------------------


def test_set_default_workspace_is_an_idempotent_preference_not_destructive():
    annotations = _tools()["set_default_workspace"].annotations
    assert annotations.destructive_hint is False
    assert annotations.read_only_hint is False
    assert annotations.idempotent_hint is True


def test_other_tools_keep_their_three_explicit_hints():
    for name, tool in _tools().items():
        a = tool.annotations
        assert isinstance(a.read_only_hint, bool), name
        assert isinstance(a.destructive_hint, bool), name
        assert isinstance(a.open_world_hint, bool), name


# --- context cost ------------------------------------------------------------


def test_the_instructions_stay_a_cross_tool_summary():
    # ~4.3k tokens before the audit; chars / 4 is the estimate used there.
    assert len(server.mcp.instructions or "") // 4 <= 1500


def test_the_instructions_state_facts_not_app_era_ui():
    text = (server.mcp.instructions or "").lower()
    for phrase in ("text-only", "show the user a ui", "read this", "important"):
        assert phrase not in text, phrase


def test_no_description_mentions_app_era_rendering():
    for name, tool in _tools().items():
        lower = (tool.description or "").lower()
        assert "renders nothing" not in lower, name
        assert "text-only" not in lower, name


def test_chatgpt_media_wording_lives_on_the_file_parameter_only():
    assert "ChatGPT" not in (server.mcp.instructions or "")
    desc = _tools()["add_media"].description or ""
    assert "ChatGPT" in desc[desc.index("Args:"):]
    assert "ChatGPT" not in desc[: desc.index("Args:")]


# --- create_post -------------------------------------------------------------


def _create_post(**kwargs):
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", return_value="post-1"),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
        patch("app.firestore.social_accounts.get_social_account", side_effect={"acc-x": X_ACCOUNT}.get),
        patch.object(server.analytics, "capture_async"),
    ):
        return asyncio.run(server.create_post(account_id="acc-x", **kwargs))


# --- get_post / update_post ----------------------------------------------------


PUBLISHED = {
    "id": "p1", "workspaceId": WID, "status": "published", "platform": "x", "text": "hi",
    "accountId": "acc-x", "metrics": {"likes": 1}, "platformMetrics": {"x": {"likes": 1}},
    "metricsUpdatedAt": "2026-10-16T00:00:00Z", "platformMetadata": {},
}


def _get_post(post, cells):
    async def _wid(_w):
        return WID

    with (
        patch.object(server, "get_post_by_id", side_effect=lambda _p: dict(post)),
        patch.object(server, "resolve_workspace_id", side_effect=_wid),
        patch.object(server.nextjs_client, "post_metrics", return_value=cells),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
    ):
        return asyncio.run(server.get_post(post_id="p1"))


# --- get_performance -----------------------------------------------------------


# --- get_post_context carries the workspace settings -----------------------------


def test_video_platforms_get_the_file_before_the_captions():
    # A TikTok draft that is a caption alone can never publish. The
    # instructions say the file comes first, and that TikTok's settings are the user's to pick
    # (asked in the chat since 2026-10-23; since 2026-11-09 from the draft's
    # `settingsRequired.tiktokChoices`, not a failing send).
    text = server.mcp.instructions or ""
    assert "start from the user's file" in text
    # And one draft still saves without it: an AI that waits for the file
    # before a first post may never draft at all.
    assert "one draft still saves" in text
    assert "a series of them with nothing attached cannot go out" in text
    assert "`settingsRequired.tiktokChoices`" in text and "never the assistant's" in text
