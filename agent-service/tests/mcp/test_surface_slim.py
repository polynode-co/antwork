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
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
        patch("app.firestore.social_accounts.get_social_account", side_effect={"acc-x": X_ACCOUNT}.get),
        patch.object(server.analytics, "capture_async"),
    ):
        return asyncio.run(server.create_post(account_id="acc-x", **kwargs))


def test_a_draft_names_its_id_once():
    result = _create_post(text="hi")
    assert result["postId"] == "post-1"
    assert "id" not in result


def test_a_text_draft_on_a_text_platform_skips_the_media_table():
    assert "platformMediaRules" not in _create_post(text="hi")


def test_the_media_table_comes_with_media():
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", return_value="post-2"),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch("app.firestore.social_accounts.get_social_account", side_effect={"acc-x": X_ACCOUNT}.get),
        patch.object(server.analytics, "capture_async"),
    ):
        drafted = asyncio.run(
            server._draft_one_post(
                WID, text="hi", account_id="acc-x", hashtags=None, goal=None,
                parsed_schedule=None, scheduled_for=None, campaign_id=None,
                user_tags=None, media_urls=["https://cdn/a.png"],
            )
        )
    assert drafted["platformMediaRules"]["platform"] == "x"


def test_variants_list_their_own_fields_not_account_wide_ones():
    result = _create_post(text="Version A", variants=["Version B"])
    assert result["voiceReminder"]
    for variant in result["variants"]:
        assert "voiceReminder" not in variant
        assert "platformMediaRules" not in variant
        assert "id" not in variant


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


def test_a_published_post_carries_its_metrics_once():
    cells = {"metrics": {"likes": {"state": "measured", "value": 1}}, "fetchedAt": "t"}
    result = _get_post(PUBLISHED, cells)
    assert result["metricCells"]["likes"]["value"] == 1
    for gone in ("platformMetrics", "metrics", "metricsUpdatedAt"):
        assert gone not in result, gone


def test_the_raw_counters_stay_when_the_cells_cannot_be_read():
    result = _get_post(PUBLISHED, {})
    assert result["metrics"] == {"likes": 1}
    assert "platformMetrics" not in result


def test_a_draft_carries_no_metrics():
    result = _get_post({**PUBLISHED, "status": "draft"}, {})
    for gone in ("platformMetrics", "metrics", "metricsUpdatedAt", "metricCells"):
        assert gone not in result, gone


def test_update_post_names_its_id_once():
    async def _wid(_w):
        return WID

    draft = {**PUBLISHED, "status": "draft"}
    with (
        patch.object(server, "get_post_by_id", side_effect=lambda _p: dict(draft)),
        patch.object(server, "resolve_workspace_id", side_effect=_wid),
        patch.object(server, "update_post", return_value=True),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
    ):
        result = asyncio.run(server.update_post_tool(post_id="p1", text="edited"))
    assert result["postId"] == "p1"
    for gone in ("id", "platformMetrics", "metrics"):
        assert gone not in result, gone


# --- get_performance -----------------------------------------------------------


def test_get_performance_has_no_summary_placeholder():
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server.nextjs_client, "get_performance", return_value={"rows": []}),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
        patch.object(server, "_with_first_draft_hint", side_effect=_passthrough),
    ):
        result = asyncio.run(server.get_performance())
    assert "summary" not in result


# --- get_post_context carries the workspace settings -----------------------------


def test_post_context_workspace_block_has_the_scheduling_settings():
    workspace = {
        "name": "Antwork", "website": "https://antwork.io", "logoUrl": "", "brandVersion": 3,
        "settings": {"defaultPostingSchedule": {"timezone": "Europe/Madrid", "preferredTimes": ["09:00", "18:00"]}},
    }
    block = server._workspace_block(WID, workspace)
    assert block == {
        "id": WID, "name": "Antwork", "website": "https://antwork.io", "logoUrl": "",
        "brandVersion": 3, "timezone": "Europe/Madrid", "preferredTimes": ["09:00", "18:00"],
        "tagOutboundLinks": False,
    }


def test_post_context_workspace_block_tolerates_no_settings():
    block = server._workspace_block(WID, {"name": "New"})
    assert block["timezone"] is None and block["preferredTimes"] == []


def test_video_platforms_get_the_file_before_the_captions():
    # A TikTok draft that is a caption alone can never publish. The
    # instructions say the file comes first, and that TikTok's settings are the user's to pick
    # (asked in the chat since 2026-10-23, from `tiktok_choices_needed`).
    text = server.mcp.instructions or ""
    assert "the video or image comes first" in text
    assert "never draft a series of them with nothing attached" in text
    assert "`tiktok_choices_needed`" in text and "never yours" in text
