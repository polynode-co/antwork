"""`subscriptions/listen` must keep its SSE stream open, not 500.

The middleware pre-reads the request body so it can name the RPC method, then
replays it to the MCP handler. It used to follow the replay with a synthetic
`http.disconnect`, which is fine for every request/response method — the
handler never polls `receive` again — but wrong for `subscriptions/listen`
(SEP-2575), whose response IS a long-lived notification stream and which polls
`receive` to notice the client leaving.

The handler saw the disconnect on its first poll, cancelled the stream before
writing the acknowledgement, and emitted no response at all. uvicorn turns that
5xx-burst alert on a service that was serving every tool call fine.
"""

import json
from contextlib import asynccontextmanager

import anyio

from app.main import MCPRoutingMiddleware

_META = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
}


def _scope(method: str, accept: bytes) -> dict:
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
            (b"accept", accept),
            (b"mcp-protocol-version", b"2026-07-28"),
            (b"mcp-method", method.encode()),
        ],
    }


async def _drive(method: str, params: dict, accept: bytes, token_data: dict) -> dict:
    """Run the middleware's authenticated path against a live session manager."""
    body = json.dumps(
        {"jsonrpc": "2.0", "id": 1, "method": method, "params": {**params, "_meta": _META}}
    ).encode()

    delivered = False
    client_gone = anyio.Event()

    async def receive():
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}
        # A real client that is still connected: `receive` blocks rather than
        # reporting a disconnect. This is the condition the bug violated.
        await client_gone.wait()
        return {"type": "http.disconnect"}

    out = {"started": False, "status": None, "body": b""}

    async def send(message):
        if message["type"] == "http.response.start":
            out["started"] = True
            out["status"] = message["status"]
        elif message["type"] == "http.response.body":
            out["body"] += message.get("body", b"") or b""

    middleware = MCPRoutingMiddleware(app=None)
    with anyio.move_on_after(5):
        await middleware._handle_authenticated(
            _scope(method, accept), receive, send, token_data
        )
    client_gone.set()
    return out


# No `clientId`: keeps the analytics thread and PostHog capture out of the path
# under test, which is the replay, not the reporting.
_TOKEN_DATA = {"userId": "test-user", "scopes": [], "clientId": None}


@asynccontextmanager
async def _running_session_manager():
    """Prd's transport settings, run inside the caller's task.

    Started here rather than in a fixture: the session manager owns an anyio
    task group, and `asyncio_mode = "auto"` runs an async fixture's teardown in
    a different task than the test body, which trips anyio's cancel-scope
    check.
    """
    from mcp.server.transport_security import TransportSecuritySettings

    from app.mcp.server import mcp as mcp_server

    mcp_server.streamable_http_app(
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    async with mcp_server.session_manager.run():
        yield mcp_server


class TestSubscriptionsListen:
    async def test_listen_gets_an_acknowledgement_not_a_500(self):
        async with _running_session_manager():
            out = await _drive(
                "subscriptions/listen",
                {"notifications": {"toolsListChanged": True}},
                b"application/json, text/event-stream",
                _TOKEN_DATA,
            )
        # The regression: `started` was False, so uvicorn raised
        # "ASGI callable returned without starting response" -> 500.
        assert out["started"], "no response started; this is the 500"
        assert out["status"] == 200
        assert b"notifications/subscriptions/acknowledged" in out["body"]

    async def test_ordinary_request_response_method_still_works(self):
        # Delegating to the real `receive` must not regress the common path.
        async with _running_session_manager():
            out = await _drive(
                "tools/list", {}, b"application/json, text/event-stream", _TOKEN_DATA
            )
        assert out["started"]
        assert out["status"] == 200
        assert b'"tools"' in out["body"]
