"""The MCP apps that ship, and the `editUrl` the post card links to.

Only three apps remain (post-preview, calendar, media-gallery): a list of posts
or a set of connect links reads better as the model's own text than as a table
or a panel. The post card shows its text read-only and links to the web
composer for text changes, so every post result carries that link.
"""

from __future__ import annotations

import pytest

from app.mcp import server

TEXT_ONLY = ("list_posts", "create_campaign", "get_connection_urls", "disconnect_social_account")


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


def test_only_the_three_apps_are_registered_as_resources():
    uris = {str(r.uri) for r in server.mcp._resource_manager.list_resources()}
    apps = {u for u in uris if u.startswith("ui://antwork/")}
    assert apps == {
        "ui://antwork/calendar.html",
        "ui://antwork/post-preview.html",
        "ui://antwork/media-gallery.html",
    }


def test_no_tool_description_promises_a_deleted_app():
    for tool in _tools().values():
        text = (tool.description or "").lower()
        assert "posts-table" not in text and "posts table" not in text, tool.name
        assert "connections panel" not in text and "connections-panel" not in text, tool.name


def test_edit_url_points_at_the_composer(monkeypatch):
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://dev.antwork.io/")
    assert server._post_edit_url("ws1", "p1") == "https://dev.antwork.io/workspace/ws1/compose?postId=p1"
    assert server._post_edit_url(None, "p1") is None
    assert server._post_edit_url("ws1", "") is None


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
