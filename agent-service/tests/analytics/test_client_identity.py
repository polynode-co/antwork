"""Client identity off the request, for the stateless 2026-07-28 protocol.

The stateless revision has no `initialize`; the client stamps its name into
every request's `_meta`, and the middleware only read `initialize`. So current Claude and ChatGPT tool calls reported `mcp_client_info_name: "Unknown"` and connected people showed no app at all.

The other guarantee pinned here is what this must NOT do: the name it reads is
for analytics and never reaches the UI-routing cache, because that decides what
a live conversation is told and is a separate, held change.
"""

from __future__ import annotations

import json
from contextlib import asynccontextmanager

import anyio
import pytest

from app import main
from app.analytics import mcp_sdk
from app.analytics.client_identity import (
    CLIENT_INFO_META_KEY,
    PROTOCOL_VERSION_META_KEY,
    request_client_name,
    request_protocol_version,
)

_MODERN_META = {
    PROTOCOL_VERSION_META_KEY: "2026-07-28",
    CLIENT_INFO_META_KEY: {"name": "claude-ai", "version": "1.0"},
    "io.modelcontextprotocol/clientCapabilities": {},
}


class TestRequestClientName:
    def test_reads_the_stateless_meta_stamp(self):
        body = {"method": "tools/call", "params": {"name": "whoami", "_meta": _MODERN_META}}
        assert request_client_name(body) == "claude-ai"

    def test_reads_the_legacy_initialize_shape(self):
        body = {"method": "initialize", "params": {"clientInfo": {"name": "claude-code"}}}
        assert request_client_name(body) == "claude-code"

    def test_absent_is_none_not_unknown(self):
        """"Unknown" is the event's label for absence; the helper must not invent it."""
        assert request_client_name({"method": "tools/call", "params": {"name": "x"}}) is None
        assert request_client_name(None) is None
        assert request_client_name([{"method": "tools/call"}]) is None

    def test_malformed_meta_is_ignored(self):
        body = {"params": {"_meta": {CLIENT_INFO_META_KEY: "claude-ai"}}}
        assert request_client_name(body) is None
        body = {"params": {"_meta": {CLIENT_INFO_META_KEY: {"name": 42}}}}
        assert request_client_name(body) is None

    def test_is_bounded(self):
        body = {"params": {"_meta": {CLIENT_INFO_META_KEY: {"name": "x" * 5000}}}}
        assert len(request_client_name(body)) == 100


class TestRequestProtocolVersion:
    def test_meta_first(self):
        body = {"params": {"_meta": _MODERN_META}}
        assert request_protocol_version(body, "2025-11-25") == "2026-07-28"

    def test_initialize_params(self):
        body = {"method": "initialize", "params": {"protocolVersion": "2025-11-25"}}
        assert request_protocol_version(body) == "2025-11-25"

    def test_header_last(self):
        assert request_protocol_version({"params": {}}, "2025-06-18") == "2025-06-18"
        assert request_protocol_version({"params": {}}, None) is None


# --- through the middleware -------------------------------------------------


def _scope(method: str) -> dict:
    return {
        "type": "http",
        "method": "POST",
        "path": "/mcp",
        "raw_path": b"/mcp",
        "root_path": "",
        "http_version": "1.1",
        "scheme": "https",
        "query_string": b"",
        "server": ("api.antwork.io", 443),
        "client": ("203.0.113.1", 1234),
        "headers": [
            (b"host", b"api.antwork.io"),
            (b"content-type", b"application/json"),
            (b"accept", b"application/json, text/event-stream"),
            (b"mcp-protocol-version", b"2026-07-28"),
            (b"mcp-method", method.encode()),
        ],
    }


async def _drive(method: str, params: dict, *, meta: bool = True) -> None:
    body = json.dumps(
        {"jsonrpc": "2.0", "id": 1, "method": method, "params": {**params, **({"_meta": _MODERN_META} if meta else {})}}
    ).encode()
    delivered = False

    async def receive():
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        return None

    token_data = {"userId": "uid-1", "scopes": [], "clientId": "mcp_abc"}
    with anyio.move_on_after(5):
        await main.MCPRoutingMiddleware(app=None)._handle_authenticated(
            _scope(method), receive, send, token_data
        )


@asynccontextmanager
async def _running_session_manager():
    from mcp.server.transport_security import TransportSecuritySettings

    from app.mcp.server import mcp as mcp_server

    mcp_server.streamable_http_app(
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    async with mcp_server.session_manager.run():
        yield


@pytest.fixture
def captured(monkeypatch):
    events: list[tuple[str, dict, dict | None]] = []

    async def fake_capture(distinct_id, event, properties=None, set_properties=None, **_):
        events.append((event, properties or {}, set_properties))

    async def fake_exception(*_a, **_k):
        return None

    # `$mcp_tool_call` comes from the PostHog SDK's own client, not ours.
    def fake_sdk_capture(event, distinct_id=None, properties=None, **_):
        props = properties or {}
        events.append((event, props, props.get("$set")))

    monkeypatch.setattr(mcp_sdk._client, "capture", fake_sdk_capture)
    monkeypatch.setattr(mcp_sdk._client, "disabled", False)
    monkeypatch.setattr(mcp_sdk._client, "flush", lambda *a, **k: None)
    # `is_internal` reads Firestore, which this suite does not run against.
    monkeypatch.setattr(
        mcp_sdk, "_standard_properties", lambda uid, props: {**(props or {}), "is_internal": False}
    )

    persisted: list[tuple[str, str]] = []
    monkeypatch.setattr(main.analytics, "capture_async", fake_capture)
    monkeypatch.setattr(main.analytics, "capture_exception_async", fake_exception)
    monkeypatch.setattr(main, "update_client_last_active", lambda *a, **k: None)
    # The OAuth registration says "Claude"; there is no stored handshake name,
    # which is the prd state of every stateless connection.
    monkeypatch.setattr(main, "get_client", lambda cid: {"client_name": "Claude"})
    monkeypatch.setattr(main, "set_client_info_name", lambda cid, name: persisted.append((cid, name)))
    surfaces: list[tuple[str, str]] = []
    monkeypatch.setattr(main, "set_client_surface", lambda cid, s: surfaces.append((cid, s)))
    main._CLIENT_SURFACE_WRITTEN.clear()
    main._CLIENT_SURFACE_READ.clear()
    main._CLIENT_NAME_CACHE.clear()
    main._OAUTH_CLIENT_NAME_CACHE.clear()
    main._SESSION_STARTED_SEEN.clear()
    yield {"events": events, "persisted": persisted, "surfaces": surfaces}
    main._CLIENT_SURFACE_WRITTEN.clear()
    main._CLIENT_SURFACE_READ.clear()
    main._CLIENT_NAME_CACHE.clear()
    main._OAUTH_CLIENT_NAME_CACHE.clear()
    main._SESSION_STARTED_SEEN.clear()


class TestThroughTheMiddleware:
    async def test_discover_opens_a_session_with_the_app_named(self, captured):
        async with _running_session_manager():
            await _drive("server/discover", {})
        sessions = [p for e, p, _ in captured["events"] if e == "mcp_session_started"]
        assert len(sessions) == 1
        assert sessions[0]["mcp_client_info_name"] == "claude-ai"
        assert sessions[0]["client_surface"] == "claude_web"
        assert sessions[0]["protocol_version"] == "2026-07-28"
        # The web app learns the app too, so it can tell Claude Code from claude.ai.
        assert [s for _, s in captured["surfaces"]] == ["claude_web"]
        assert sessions[0]["rpc_method"] == "server/discover"

    async def test_tool_call_reports_the_app_from_meta(self, captured):
        async with _running_session_manager():
            await _drive("tools/call", {"name": "not_a_real_tool", "arguments": {}})
        calls = [(p, s) for e, p, s in captured["events"] if e == "$mcp_tool_call"]
        assert len(calls) == 1
        props, person = calls[0]
        assert props["mcp_client_info_name"] == "claude-ai"
        assert props["client_surface"] == "claude_web"
        assert props["client_name_source"] == "request_meta"
        assert props["protocol_version"] == "2026-07-28"
        assert props["client_name"] == "Claude"  # registration, unchanged
        assert person["mcp_last_client_surface"] == "claude_web"

    async def test_meta_name_routes_the_ui_and_is_persisted_once(self, captured, monkeypatch):
        """prd 2026-10-15: claude.ai on 2026-07-28 never sends `initialize`, so
        routing on the handshake alone treated it as a host with no UI."""
        routed: list[str | None] = []
        monkeypatch.setattr(main, "set_client_name", routed.append)
        async with _running_session_manager():
            await _drive("server/discover", {})
            await _drive("tools/call", {"name": "not_a_real_tool", "arguments": {}})
        assert routed == ["claude-ai", "claude-ai"]
        assert main._CLIENT_NAME_CACHE["mcp_abc"] == "claude-ai"
        assert captured["persisted"] == [("mcp_abc", "claude-ai")]

    async def test_unnamed_call_routes_on_the_persisted_name(self, captured, monkeypatch):
        routed: list[str | None] = []
        monkeypatch.setattr(main, "set_client_name", routed.append)
        monkeypatch.setattr(
            main, "get_client", lambda cid: {"client_name": "Claude", "mcp_client_info_name": "claude-ai"}
        )
        async with _running_session_manager():
            await _drive("tools/call", {"name": "not_a_real_tool", "arguments": {}}, meta=False)
        assert routed == ["claude-ai"]
        assert captured["persisted"] == []

    async def test_unnamed_call_inherits_the_name_an_earlier_call_carried(self, captured):
        """prd 2026-10-15: claude.ai's iframe calls arrive with no `_meta` at all."""
        async with _running_session_manager():
            await _drive("tools/call", {"name": "not_a_real_tool", "arguments": {}})
            await _drive("tools/call", {"name": "not_a_real_tool", "arguments": {}}, meta=False)
        calls = [(p, s) for e, p, s in captured["events"] if e == "$mcp_tool_call"]
        props, person = calls[1]
        assert props["mcp_client_info_name"] == "claude-ai"
        assert props["client_surface"] == "claude_web"
        assert props["client_name_source"] == "handshake"
        assert person["mcp_last_client_surface"] == "claude_web"

    async def test_unnamed_call_reads_the_stored_surface_on_a_fresh_pod(self, captured, monkeypatch):
        monkeypatch.setattr(main, "get_client", lambda cid: {"client_name": "Claude", "last_client_surface": "claude_code"})
        async with _running_session_manager():
            await _drive("tools/call", {"name": "not_a_real_tool", "arguments": {}}, meta=False)
        props = [p for e, p, _ in captured["events"] if e == "$mcp_tool_call"][0]
        assert props["client_surface"] == "claude_code"
        assert props["client_name_source"] == "last_surface"

    async def test_unnamed_call_with_no_history_stays_unidentified(self, captured, caplog):
        caplog.set_level("INFO", logger="app.main")
        async with _running_session_manager():
            await _drive("tools/call", {"name": "not_a_real_tool", "arguments": {}}, meta=False)
        props = [p for e, p, _ in captured["events"] if e == "$mcp_tool_call"][0]
        assert props["client_surface"] == "unknown"
        assert props["client_name_source"] is None
        assert "tool call from unidentified client" in caplog.text
