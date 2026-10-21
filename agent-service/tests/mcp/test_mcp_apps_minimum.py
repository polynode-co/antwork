"""No MCP apps: every tool answers in text and links into the web app.

The post card was the last MCP-App iframe and was removed on 2026-10-16. What
replaced it is a set of links on every post result: `editUrl` (the post in the
web composer), `mediaUrl` (same page, media picker open) and `settingsUrl`
(same page, platform settings open). The calendar and media library answer
with `calendarUrl` / `libraryUrl`.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.mcp import server

REMOVED_TOOLS = ("get_post_settings", "set_tiktok_post_options", "report_ui_error", "upload_media_inline")
BASE = "https://antwork.io/workspace/ws1/compose?postId=p1"


def _tools() -> dict:
    return {t.name: t for t in server.mcp._tool_manager.list_tools()}


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture(autouse=True)
def _scopes():
    from app.mcp import context

    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


@pytest.fixture
def public_url(monkeypatch):
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io/")


def test_no_tool_carries_ui_meta():
    for tool in _tools().values():
        meta = tool.meta or {}
        assert "ui" not in meta, tool.name
        # ChatGPT's spellings of the same thing. `openai/fileParams` on
        # add_media is a file argument, not a UI, and stays.
        for key in ("openai/outputTemplate", "openai/visibility", "openai/widgetDomain", "openai/widgetCSP"):
            assert key not in meta, (tool.name, key)


def test_no_resources_are_registered():
    assert list(server.mcp._resource_manager.list_resources()) == []
    assert list(server.mcp._resource_manager.list_templates()) == []


@pytest.mark.parametrize("name", REMOVED_TOOLS)
def test_app_only_tools_are_gone(name):
    assert name not in _tools()
    assert not hasattr(server, name)


def test_no_tool_text_mentions_the_card():
    texts = [server.mcp.instructions or ""] + [t.description or "" for t in _tools().values()]
    for text in texts:
        lower = text.lower()
        for phrase in ("post card", "iframe", "add media", "hostsupportsui", "upload_media_inline"):
            assert phrase not in lower, phrase


def test_edit_url_and_focus(public_url):
    assert server._post_edit_url("ws1", "p1") == BASE
    assert server._post_edit_url("ws1", "p1", "media") == BASE + "&focus=media"
    assert server._post_edit_url("ws1", "p1", "settings") == BASE + "&focus=settings"
    assert server._post_edit_url("ws1", "p1", "schedule") == BASE + "&focus=schedule"
    # An unknown panel links to the composer rather than to a broken param.
    assert server._post_edit_url("ws1", "p1", "nope") == BASE
    assert server._post_edit_url(None, "p1") is None
    assert server._post_edit_url("ws1", "") is None


def test_post_links(public_url):
    assert server._post_links("ws1", "p1") == {
        "editUrl": BASE,
        "mediaUrl": BASE + "&focus=media",
        "settingsUrl": BASE + "&focus=settings",
    }
    assert server._post_links("ws1", None) == {}


def test_draft_links_are_the_two_next_steps(public_url):
    # Buttons a host can offer after a draft. Each lands on the composer with
    # the choice made; the user's click there is what sends.
    assert server._draft_links("ws1", "p1") == {
        "publishUrl": BASE + "&focus=publish",
        "scheduleUrl": BASE + "&focus=schedule",
    }
    assert server._draft_links("ws1", None) == {}


def test_instructions_offer_the_next_step_as_a_choice():
    text = server.mcp.instructions or ""
    assert "offer the user its next step as a choice" in text
    assert "`publishUrl` and `scheduleUrl`" in text


def test_workspace_page_url(public_url):
    assert server._workspace_page_url("ws1", "calendar") == "https://antwork.io/workspace/ws1/calendar"


def _assert_links(result):
    assert result["editUrl"] == BASE
    assert result["mediaUrl"] == BASE + "&focus=media"
    assert result["settingsUrl"] == BASE + "&focus=settings"


async def test_the_calendar_view_links_to_the_calendar_page(monkeypatch, public_url):
    monkeypatch.setattr(server, "_resolve_wid", _async("ws1"))
    monkeypatch.setattr(server, "get_workspace_posts", lambda *_a, **_k: [])
    monkeypatch.setattr(server, "_stamp_connections", lambda r, *a, **k: _async(r)())
    result = await server.list_posts(group_by_day=True)
    assert result["calendarUrl"] == "https://antwork.io/workspace/ws1/calendar"


async def test_list_media_links_to_the_library_page(monkeypatch, public_url):
    monkeypatch.setattr(server, "_resolve_wid", _async("ws1"))
    monkeypatch.setattr(server, "get_workspace_media", lambda *_a, **_k: ([], None))
    monkeypatch.setattr(server, "_stamp_connections", lambda r, *a, **k: _async(r)())
    result = await server.list_media()
    assert result["libraryUrl"] == "https://antwork.io/workspace/ws1/media"


async def test_get_post_carries_the_links(monkeypatch, public_url):
    post = {"id": "p1", "workspaceId": "ws1", "status": "draft", "platform": "linkedin", "text": "hi"}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(post))
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "_stamp_connections", lambda r, *a, **k: _async(r)())

    result = await server.get_post(post_id="p1")

    _assert_links(result)
    assert "hostSupportsUi" not in result and "hostSupportsUiActions" not in result


async def test_update_post_returns_a_normal_result_with_links(monkeypatch, public_url):
    post = {"id": "p1", "workspaceId": "ws1", "status": "draft", "platform": "x", "text": "hi"}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(post))
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "update_post", lambda **kw: True)
    monkeypatch.setattr(server, "_stamp_connections", lambda r, *a, **k: _async(r)())

    result = await server.update_post_tool(post_id="p1", text="edited")

    _assert_links(result)
    assert "display" not in result
    assert result["success"] is True


def test_variant_entries_keep_the_links():
    entry = server._variant_entry(
        {"id": "p2", "text": "b", "editUrl": "e", "mediaUrl": "m", "settingsUrl": "s", "noise": 1}
    )
    assert (entry["editUrl"], entry["mediaUrl"], entry["settingsUrl"]) == ("e", "m", "s")
    assert "noise" not in entry


ACCOUNTS = {
    "acc-ig": {"id": "acc-ig", "workspaceId": "ws1", "platform": "instagram", "accountName": "IG", "isActive": True},
    "acc-tt": {"id": "acc-tt", "workspaceId": "ws1", "platform": "tiktok", "accountName": "TT", "isActive": True},
    "acc-li": {"id": "acc-li", "workspaceId": "ws1", "platform": "linkedin", "accountName": "LI", "isActive": True},
}


@pytest.fixture
def drafting(public_url):
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: "ws1"),
        patch.object(server, "create_draft_post", side_effect=lambda **_k: "p1"),
        patch.object(server, "get_user_id", return_value="u1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.post_defaults, "defaults_for", return_value={}),
        patch.object(server.analytics, "capture_async"),
    ):
        yield


def test_create_post_carries_the_links(drafting):
    result = asyncio.run(server.create_post(text="hello", account_id="acc-li"))
    _assert_links(result)


def test_create_post_variants_each_carry_links(drafting):
    result = asyncio.run(server.create_post(text="A", account_id="acc-li", variants=["B"]))
    assert len(result["variants"]) == 2
    for entry in result["variants"]:
        assert entry["mediaUrl"].endswith("&focus=media")
        assert entry["settingsUrl"].endswith("&focus=settings")
        assert "focus" not in entry["editUrl"]


def test_instagram_without_media_points_at_media_url(drafting):
    result = asyncio.run(server.create_post(text="caption", account_id="acc-ig"))
    notice = result["mediaRequired"]
    assert notice["mediaUrl"] == BASE + "&focus=media"
    assert BASE + "&focus=media" in notice["nextStep"]
    assert "card" not in notice["nextStep"].lower()


def test_tiktok_without_audience_points_at_settings_url(drafting):
    result = asyncio.run(server.create_post(text="caption", account_id="acc-tt"))
    notice = result["settingsRequired"]
    assert notice["settingsUrl"] == BASE + "&focus=settings"
    assert "`settingsUrl`" in notice["howToFix"]


def test_tiktok_publish_refusal_points_at_settings_url(public_url):
    post = {
        "id": "p1",
        "workspaceId": "ws1",
        "platform": "tiktok",
        "accountId": "acc-tt",
        "text": "x",
        "content": {"mediaUrls": ["https://x/v.mp4"]},
    }
    with patch.object(server, "get_media_durations_by_url", return_value={}):
        blocker = server._publish_blockers(post)
    assert blocker["error"] == "tiktok_privacy_required"
    assert blocker["settingsUrl"] == BASE + "&focus=settings"
    assert "card" not in blocker["howToFix"].lower()


def test_media_required_refusal_points_at_media_url(public_url):
    post = {"id": "p1", "workspaceId": "ws1", "platform": "instagram", "text": "x"}
    blocker = server._publish_blockers(post)
    assert blocker["error"] == "media_required"
    assert blocker["mediaUrl"] == BASE + "&focus=media"
