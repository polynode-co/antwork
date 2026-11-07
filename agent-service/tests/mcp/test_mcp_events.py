"""MCP Events for ChatGPT (`app/mcp/events.py`): `events/*` answered by the
middleware through Next.js, and `events: {}` added to the server's
capabilities, only while `MCP_EVENTS_ENABLED=1`.

Next.js is mocked: the subscription logic itself is tested in
`test/unit/routine-triggers.test.ts`.
"""

import json
from contextlib import asynccontextmanager

import anyio
import pytest

from app.analytics import mcp_sdk
from app.main import MCPRoutingMiddleware
from app.mcp import events as mcp_events
from app.mcp import nextjs_client

_META = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
}
_TOKEN_DATA = {"userId": "user-1", "scopes": [], "clientId": None}


@pytest.fixture(autouse=True)
def _no_firestore_for_analytics(monkeypatch):
    monkeypatch.setattr(mcp_sdk, "_is_internal", lambda uid: False)


def _scope(method: str, protocol: bytes = b"2026-07-28") -> dict:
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
            (b"mcp-protocol-version", protocol),
            (b"mcp-method", method.encode()),
        ],
    }


async def _drive(method: str, params: dict, protocol: bytes = b"2026-07-28") -> dict:
    body = json.dumps(
        {"jsonrpc": "2.0", "id": 7, "method": method, "params": {**params, "_meta": _META}}
    ).encode()
    delivered = False

    async def receive():
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    out = {"status": None, "body": b"", "headers": []}

    async def send(message):
        if message["type"] == "http.response.start":
            out["status"] = message["status"]
            out["headers"] = message.get("headers", [])
        elif message["type"] == "http.response.body":
            out["body"] += message.get("body", b"") or b""

    with anyio.move_on_after(5):
        await MCPRoutingMiddleware(app=None)._handle_authenticated(
            _scope(method, protocol), receive, send, _TOKEN_DATA
        )
    return out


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
        yield mcp_server


class TestEventsMethods:
    async def test_subscribe_is_answered_from_nextjs_for_the_oauth_user(self, monkeypatch):
        monkeypatch.setenv("MCP_EVENTS_ENABLED", "1")
        calls = []

        def fake(user_id, op, params):
            calls.append((user_id, op, params))
            return {"result": {"id": "sub_1", "refreshBefore": "2026-12-01T00:00:00Z", "cursor": None, "truncated": False}}

        monkeypatch.setattr(nextjs_client, "mcp_events", fake)
        params = {
            "name": "routine.due",
            "arguments": {"routine_id": "r1"},
            "delivery": {"mode": "webhook", "url": "https://x.example/cb", "secret": "whsec_x"},
        }
        out = await _drive("events/subscribe", params)
        assert out["status"] == 200
        payload = json.loads(out["body"])
        assert payload == {
            "jsonrpc": "2.0",
            "id": 7,
            "result": {"id": "sub_1", "refreshBefore": "2026-12-01T00:00:00Z", "cursor": None, "truncated": False},
        }
        user_id, op, sent = calls[0]
        assert (user_id, op) == ("user-1", "subscribe")
        assert sent["arguments"] == {"routine_id": "r1"}

    async def test_a_refusal_is_a_jsonrpc_error(self, monkeypatch):
        monkeypatch.setenv("MCP_EVENTS_ENABLED", "1")
        monkeypatch.setattr(
            nextjs_client,
            "mcp_events",
            lambda u, op, p: {"rpcError": {"code": -32015, "message": "The callback did not echo the verification challenge."}},
        )
        out = await _drive("events/subscribe", {"name": "routine.due"})
        payload = json.loads(out["body"])
        assert out["status"] == 200
        assert payload["error"]["code"] == -32015

    async def test_off_by_default_so_the_sdk_answers_as_before(self, monkeypatch):
        monkeypatch.delenv("MCP_EVENTS_ENABLED", raising=False)

        def boom(*_a):
            raise AssertionError("Next.js must not be called while the flag is off")

        monkeypatch.setattr(nextjs_client, "mcp_events", boom)
        async with _running_session_manager():
            out = await _drive("events/list", {})
        payload = json.loads(out["body"])
        assert payload["error"]["code"] == -32601


class TestCapability:
    def test_with_events_capability_adds_it_once_and_leaves_other_bodies_alone(self):
        body = json.dumps({"jsonrpc": "2.0", "id": 1, "result": {"capabilities": {"tools": {}}}}).encode()
        out = json.loads(mcp_events.with_events_capability(body))
        assert out["result"]["capabilities"] == {"tools": {}, "events": {}}
        assert mcp_events.with_events_capability(b"not json") == b"not json"
        err = json.dumps({"jsonrpc": "2.0", "id": 1, "error": {"code": 1}}).encode()
        assert mcp_events.with_events_capability(err) == err

    async def test_server_discover_advertises_events_when_enabled(self, monkeypatch):
        monkeypatch.setenv("MCP_EVENTS_ENABLED", "1")
        async with _running_session_manager():
            out = await _drive("server/discover", {})
        payload = json.loads(out["body"])
        assert payload["result"]["capabilities"]["events"] == {}
        length = dict(out["headers"]).get(b"content-length")
        assert length is None or int(length) == len(out["body"])

    async def test_server_discover_has_no_events_when_disabled(self, monkeypatch):
        monkeypatch.delenv("MCP_EVENTS_ENABLED", raising=False)
        async with _running_session_manager():
            out = await _drive("server/discover", {})
        payload = json.loads(out["body"])
        assert "events" not in payload["result"]["capabilities"]
