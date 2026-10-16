"""Unit tests for MCP request context: the client-name contextvar and the
workspace-resolution ladder."""

from __future__ import annotations

from app.mcp import context


def test_no_ui_host_detection_is_left():
    # Nothing a tool returns depends on the host any more: no MCP apps.
    assert not hasattr(context, "host_supports_ui")
    assert not hasattr(context, "host_supports_ui_actions")


class TestClientNameContextvar:
    def test_set_get_roundtrip(self):
        context.set_client_name("Foo")
        assert context.get_client_name() == "Foo"

    def test_none(self):
        context.set_client_name(None)
        assert context.get_client_name() is None


def _async_return(value):
    async def _f(*_a, **_k):
        return value

    return _f


class TestResolveWorkspaceId:
    async def test_explicit_id_exact_match(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        # Default already set → skips the auto-promotion Firestore write.
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return("w1"))
        assert await context.resolve_workspace_id("w1") == "w1"

    async def test_case_insensitive_name_match(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return("w1"))
        assert await context.resolve_workspace_id("alpha") == "w1"

    async def test_unique_partial_name_match(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha Corp"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return("w1"))
        assert await context.resolve_workspace_id("alph") == "w1"

    async def test_no_match_returns_none(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        assert await context.resolve_workspace_id("nonexistent") is None

    async def test_single_workspace_auto_selects(self, monkeypatch):
        monkeypatch.setattr(context, "get_user_workspaces", _async_return([{"id": "only", "name": "Solo"}]))
        assert await context.resolve_workspace_id(None) == "only"

    async def test_multi_no_id_uses_persisted_default(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return("w2"))
        assert await context.resolve_workspace_id(None) == "w2"

    async def test_multi_no_id_no_default_is_ambiguous(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return(None))
        assert await context.resolve_workspace_id(None) is None
