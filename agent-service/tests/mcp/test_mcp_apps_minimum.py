"""The MCP apps that ship, and the `editUrl` the post card links to.

Only post-preview remains: a list of posts, media, calendar days or connect
links reads better as the model's own text than as a table or a panel. The post
card shows its text read-only and links to the web composer for text changes,
so every post result carries that link; the calendar and the media library
answer with a link to their page instead.
"""

from __future__ import annotations

import pytest

from app.mcp import server

TEXT_ONLY = (
    "list_posts",
    "create_campaign",
    "get_connection_urls",
    "disconnect_social_account",
    "get_calendar",
    "list_media",
)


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


@pytest.mark.parametrize("name", TEXT_ONLY)
def test_tools_chat_answers_better_render_no_iframe(name):
    meta = _tools()[name].meta or {}
    assert "ui" not in meta


def test_post_tools_still_render_the_card():
    tools = _tools()
    for name in ("create_post", "get_post", "update_post"):
        assert tools[name].meta["ui"]["resourceUri"] == "ui://antwork/post-preview.html"


def test_only_the_post_preview_is_registered_as_a_resource():
    uris = {str(r.uri) for r in server.mcp._resource_manager.list_resources()}
    apps = {u for u in uris if u.startswith("ui://antwork/")}
    assert apps == {"ui://antwork/post-preview.html"}


def test_no_tool_description_promises_a_deleted_app():
    for tool in _tools().values():
        text = (tool.description or "").lower()
        assert "posts-table" not in text and "posts table" not in text, tool.name
        assert "connections panel" not in text and "connections-panel" not in text, tool.name
        assert "interactive calendar" not in text and "gallery" not in text, tool.name


def test_edit_url_points_at_the_composer(monkeypatch):
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://dev.antwork.io/")
    assert server._post_edit_url("ws1", "p1") == "https://dev.antwork.io/workspace/ws1/compose?postId=p1"
    assert server._post_edit_url(None, "p1") is None
    assert server._post_edit_url("ws1", "") is None


def test_workspace_page_url(monkeypatch):
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://dev.antwork.io/")
    assert server._workspace_page_url("ws1", "calendar") == "https://dev.antwork.io/workspace/ws1/calendar"


async def test_get_calendar_links_to_the_calendar_page(monkeypatch):
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io")
    monkeypatch.setattr(server, "_resolve_wid", _async("ws1"))
    monkeypatch.setattr(server, "get_workspace_posts", lambda *_a, **_k: [])

    async def _passthrough(payload, *_a, **_k):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", _passthrough)
    result = await server.get_calendar()
    assert result["calendarUrl"] == "https://antwork.io/workspace/ws1/calendar"


async def test_list_media_links_to_the_library_page(monkeypatch):
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io")
    monkeypatch.setattr(server, "_resolve_wid", _async("ws1"))
    monkeypatch.setattr(server, "get_workspace_media", lambda *_a, **_k: ([], None))
    result = await server.list_media()
    assert result["libraryUrl"] == "https://antwork.io/workspace/ws1/media"


async def test_get_post_carries_edit_url(monkeypatch):
    post = {"id": "p1", "workspaceId": "ws1", "status": "draft", "platform": "linkedin", "text": "hi"}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, _inline=True: dict(post))
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "host_supports_ui", lambda: True)
    monkeypatch.setattr(server, "host_supports_ui_actions", lambda: True)
    monkeypatch.setattr(server, "_stamp_connections", lambda r, *a, **k: _async(r)())
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io")

    result = await server.get_post(post_id="p1")

    assert result["editUrl"] == "https://antwork.io/workspace/ws1/compose?postId=p1"


async def test_update_post_fresh_read_carries_edit_url(monkeypatch):
    post = {"id": "p1", "workspaceId": "ws1", "status": "draft", "platform": "x", "text": "hi"}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, inline_previews=True: dict(post))
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "update_post", lambda **kw: True)
    monkeypatch.setattr(server, "host_supports_ui", lambda: True)
    monkeypatch.setattr(server, "_stamp_connections", lambda r, *a, **k: _async(r)())
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io")

    result = await server.update_post_tool(post_id="p1", text="edited")

    assert result["editUrl"] == "https://antwork.io/workspace/ws1/compose?postId=p1"
    assert result["display"] == "revision"


def test_variant_entries_keep_the_edit_url():
    entry = server._variant_entry({"id": "p2", "text": "b", "editUrl": "https://antwork.io/x", "noise": 1})
    assert entry["editUrl"] == "https://antwork.io/x"
    assert "noise" not in entry
