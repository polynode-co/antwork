"""`subscriptions/listen` must be declined outright, not streamed.

SEP-2575 defines an OPTIONAL listening channel whose response is a long-lived
stream of server-initiated notifications. This server is stateless and emits
none — no tool, resource or prompt list changes at runtime — so the stream
carries zero bytes for its whole life. The GET /mcp form of the same channel
has always been refused for exactly this reason.

Two earlier shapes were both wrong:

  - Synthetic `http.disconnect` after the body replay cancelled the stream
    before its acknowledgement was written, and the ASGI server turned the empty
    response into a 500.
  - #954 fixed that by letting the stream live, but a stream nothing ever
    writes to sits until Cloud Run's 300s request timeout and then reconnects:
    it holds an instance open the whole time, and every such request reads as
    a timeout in `run.googleapis.com/request_latencies`.

So: refuse with JSON-RPC -32601 over HTTP 200. The client learns the method is
unsupported and stops asking, and nothing is lost because there was never
anything to deliver. #954's `receive` delegation stays — it is what keeps real
disconnects reaching every other method.
"""

import json
from contextlib import asynccontextmanager

import anyio
import pytest

from app.analytics import mcp_sdk
from app.main import MCPRoutingMiddleware


@pytest.fixture(autouse=True)
def _no_firestore_for_analytics(monkeypatch):
    # Every request now resolves `is_internal` for PostHog before the call,
    # which reads Firestore; this suite does not run against it.
    monkeypatch.setattr(mcp_sdk, "_standard_properties", lambda uid, props: dict(props or {}))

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
    async def test_listen_is_declined_without_opening_a_stream(self):
        # No session manager: the refusal must happen in the middleware, before
        # the request ever reaches the MCP handler. If this test starts needing
        # one, the short-circuit has been lost.
        out = await _drive(
            "subscriptions/listen",
            {"notifications": {"toolsListChanged": True}},
            b"application/json, text/event-stream",
            _TOKEN_DATA,
        )
        assert out["started"], "no response started; this is the old 500"
        # A JSON-RPC error is still a successful HTTP exchange. A 4xx/5xx here
        # would make clients retry the transport itself.
        assert out["status"] == 200

        payload = json.loads(out["body"])
        assert payload["id"] == 1
        assert payload["error"]["code"] == -32601
        # The acknowledgement is what an open stream would have written.
        assert b"notifications/subscriptions/acknowledged" not in out["body"]

    async def test_listen_as_a_notification_gets_202_and_no_body(self):
        # JSON-RPC forbids replying to a request with no id.
        body = json.dumps(
            {"jsonrpc": "2.0", "method": "subscriptions/listen", "params": {"_meta": _META}}
        ).encode()

        delivered = False

        async def receive():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": body, "more_body": False}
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
                _scope("subscriptions/listen", b"application/json"),
                receive,
                send,
                _TOKEN_DATA,
            )

        assert out["started"]
        assert out["status"] == 202
        assert out["body"] == b""

    async def test_ordinary_request_response_method_still_works(self):
        # #954's `receive` delegation must survive the short-circuit above.
        async with _running_session_manager():
            out = await _drive(
                "tools/list", {}, b"application/json, text/event-stream", _TOKEN_DATA
            )
        assert out["started"]
        assert out["status"] == 200
        assert b'"tools"' in out["body"]
