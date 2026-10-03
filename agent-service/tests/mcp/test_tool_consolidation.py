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
}

APP_ONLY = {"report_ui_error", "get_post_settings", "set_tiktok_post_options"}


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
    assert {"list_posts", "get_engagement_history", "update_workspace", "get_workspace_settings"} <= set(_tools())


@pytest.mark.parametrize("name", sorted(APP_ONLY))
def test_iframe_only_tools_are_hidden_from_the_model(name):
    meta = _tools()[name].meta or {}
    assert meta.get("ui", {}).get("visibility") == ["app"]
    assert meta.get("openai/visibility") == "private"


def test_model_facing_tools_are_not_hidden():
    for name, tool in _tools().items():
        if name in APP_ONLY:
            continue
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

    def fake_posts(wid, limit, status=None):
        calls.append(limit)
        return [p for p in POSTS if status is None or p["status"] == status]

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_workspace_posts", side_effect=fake_posts),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
    ):
        result = await server.list_posts(**kwargs)
    return result, calls


class TestListPostsFilters:
    async def test_unfiltered_reads_only_the_limit(self):
        result, calls = await _list(limit=10)
        assert calls == [10]
        assert result["totalCount"] == 3
        assert "query" not in result

    async def test_query_is_case_insensitive_and_echoed(self):
        result, calls = await _list(query="SCHEDULER")
        assert calls == [200]
        assert [p["id"] for p in result["posts"]] == ["p1", "p3"]
        assert result["query"] == "SCHEDULER"

    async def test_platform_campaign_and_dates_combine(self):
        result, _ = await _list(platform="x", campaign_id="c1")
        assert [p["id"] for p in result["posts"]] == ["p2"]

        result, _ = await _list(date_from="2026-10-01", date_to="2026-10-10")
        assert [p["id"] for p in result["posts"]] == ["p1"]

    async def test_limit_caps_filtered_results(self):
        result, _ = await _list(query="o", limit=1)
        assert result["totalCount"] == 1


class TestEngagementHistoryPostId:
    async def test_post_id_routes_to_the_per_post_series(self):
        with patch.object(server, "_post_engagement_history", return_value={"postId": "p1"}) as per_post:
            result = await server.get_engagement_history(post_id="p1", days=14)
        per_post.assert_awaited_once_with("p1", 14, None)
        assert result == {"postId": "p1"}

    async def test_workspace_series_defaults_to_30_days(self):
        seen = {}

        def fake_daily(wid, days):
            seen["days"] = days
            return {"series": [], "platforms": []}

        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_workspace_daily_metrics", side_effect=fake_daily),
            patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        ):
            await server.get_engagement_history()
        assert seen["days"] == 30


class TestUpdateWorkspace:
    async def _call(self, **kwargs):
        writes = []
        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "_update_workspace", side_effect=lambda wid, u: writes.append(u)),
        ):
            result = await server.update_workspace_tool(**kwargs)
        return result, writes

    async def test_identity_and_settings_in_one_write(self):
        result, writes = await self._call(name=" Antwork ", timezone="Europe/Madrid", preferred_times=["09:00"])
        assert result["success"] is True
        assert writes == [{
            "name": "Antwork",
            "settings.defaultPostingSchedule.timezone": "Europe/Madrid",
            "settings.defaultPostingSchedule.preferredTimes": ["09:00"],
        }]

    async def test_refusals_write_nothing(self):
        for kwargs in ({}, {"name": "   "}, {"name": "x" * 51}, {"preferred_times": ["9am"]}):
            result, writes = await self._call(**kwargs)
            assert "error" in result, kwargs
            assert writes == []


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
    file_schema = _tools()["attach_chatgpt_file"].parameters["properties"]["file"]
    assert file_schema["type"] == "object"
    assert set(file_schema["properties"]) == {"download_url", "file_id", "mime_type", "file_name"}
    assert sorted(file_schema["required"]) == ["download_url", "file_id"]


def test_inlining_does_not_change_argument_validation():
    tool = _tools()["attach_chatgpt_file"]
    parsed = tool.fn_metadata.arg_model.model_validate(
        {"file": {"download_url": "https://x/y", "file_id": "f1", "size": 3}}
    )
    assert parsed.file.download_url == "https://x/y"
