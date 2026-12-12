"""The tool list after the 2026-10 cut.

Eleven tools went to four. Each removal folded a capability into a tool that
already answered the same question, so these tests pin that the capability
survived the move, and that the removed names stay gone: a tool that comes
back is a second description in every session's tool list, which is the whole
cost the cut was paying down.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from app.mcp import server

WID = "ws-1"

REMOVED = {
    "duplicate_post",
    "get_post_history",
    "get_media",
    "refresh_post_metrics",
    "get_optimal_posting_times",
    "search_posts",
    "update_workspace_identity",
    "update_workspace_settings",
    # The MCP-App post card's own tools, removed with it (2026-10-16).
    "get_post_settings",
    "set_tiktok_post_options",
    "report_ui_error",
    "upload_media_inline",
    # Folded into `add_media` (2026-10-16).
    "upload_media",
    "attach_chatgpt_file",
    "request_upload_url",
    "register_uploaded_media",
    # Folded 2026-10-16: whoami -> list_workspaces, get_workspace_settings ->
    # get_post_context / update_workspace, get_calendar -> list_posts,
    # the campaign twins and retry_failed_post -> schedule_post / publish_post.
    "whoami",
    "get_workspace_settings",
    "get_calendar",
    "schedule_campaign",
    "publish_campaign",
    "retry_failed_post",
    # Disconnecting can change the Stripe bill; it lives in the web app only
    # (2026-10-17).
    "disconnect_social_account",
}


def _tools() -> dict:
    return {t.name: t for t in server.mcp._tool_manager.list_tools()}


@pytest.fixture(autouse=True)
def _scopes():
    from app.mcp import context

    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


def test_removed_tools_stay_removed():
    assert REMOVED.isdisjoint(_tools())


def test_merged_tools_exist():
    assert {
        "list_posts", "get_performance", "update_workspace", "add_media",
        "list_workspaces", "get_post_context", "schedule_post", "publish_post",
    } <= set(_tools())
    assert "get_engagement_history" not in _tools()
    assert len(_tools()) == 24  # update_profile (account profiles, #261), 2026-12-12


def test_model_facing_tools_are_not_hidden():
    for name, tool in _tools().items():
        visibility = ((tool.meta or {}).get("ui") or {}).get("visibility")
        assert visibility in (None, ["model", "app"]), name


POSTS = [
    {"id": "p1", "text": "Launching the new scheduler", "platform": "linkedin",
     "campaignId": "c1", "scheduledFor": "2026-10-05T09:00:00Z", "status": "scheduled"},
    {"id": "p2", "text": "Office move recap", "platform": "x",
     "campaignId": "c1", "scheduledFor": "2026-10-20T09:00:00Z", "status": "draft"},
    {"id": "p3", "text": "Scheduler tips", "platform": "x",
     "campaignId": None, "scheduledFor": "2026-09-01T09:00:00Z", "status": "published"},
]


async def _list(**kwargs):
    calls = []

    def fake_posts(wid, limit, status=None, campaign_id=None):
        calls.append((limit, campaign_id) if campaign_id else limit)
        return [
            p for p in POSTS
            if (status is None or p["status"] == status)
            and (campaign_id is None or p["campaignId"] == campaign_id)
        ]

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_workspace_posts", side_effect=fake_posts),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
    ):
        result = await server.list_posts(**kwargs)
    return result, calls


class TestListPostsGroupByDay:
    """`get_calendar` folded in as `group_by_day=True` (2026-10-16)."""


    async def test_a_bad_date_is_a_readable_refusal(self):
        result, _ = await _list(group_by_day=True, date_from="next tuesday")
        assert "error" in result


class TestPerformancePostId:
    async def test_post_id_routes_to_the_per_post_series(self):
        with patch.object(server, "_post_engagement_history", return_value={"postId": "p1"}) as per_post:
            result = await server.get_performance(post_id="p1", days=14)
        per_post.assert_awaited_once_with("p1", 14, None)
        assert result == {"postId": "p1"}


def _typed(schema: dict) -> bool:
    """A property is typed if it says `type`, or every `anyOf` branch does."""
    if "type" in schema:
        return True
    branches = schema.get("anyOf")
    return bool(branches) and all(_typed(b) for b in branches)


@pytest.mark.parametrize("name", sorted(_tools()))
def test_every_parameter_declares_a_type(name):
    # Anthropic's connector directory flags any property without one; a
    # Pydantic model parameter arrives as a bare `$ref` unless it is inlined.
    params = _tools()[name].parameters
    assert "$defs" not in params, name
    for prop, schema in (params.get("properties") or {}).items():
        assert _typed(schema), f"{name}.{prop}"


def test_chatgpt_file_schema_keeps_the_apps_sdk_shape():
    file_schema = _tools()["add_media"].parameters["properties"]["file"]
    assert file_schema["type"] == "object"
    assert set(file_schema["properties"]) == {"download_url", "file_id", "mime_type", "file_name"}
    assert sorted(file_schema["required"]) == ["download_url", "file_id"]


def test_inlining_does_not_change_argument_validation():
    tool = _tools()["add_media"]
    parsed = tool.fn_metadata.arg_model.model_validate(
        {"file": {"download_url": "https://x/y", "file_id": "f1", "size": 3}}
    )
    assert parsed.file.download_url == "https://x/y"
