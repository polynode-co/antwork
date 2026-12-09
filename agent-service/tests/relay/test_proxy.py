"""`/mcp` on a self-hosted connection, driven through `MCPRoutingMiddleware`.

The request goes to the instance with the stored key, the answer comes back
unchanged, nothing of this server's own MCP app runs, and only counts are kept.
"""

from __future__ import annotations

import json

import httpx
import pytest

from app.oauth.jwt_utils import create_access_token
from app.relay import connections, proxy

from .conftest import API_KEY, ENDPOINT

BODY = json.dumps({"jsonrpc": "2.0", "id": 42, "method": "tools/call",
                   "params": {"name": "create_post", "arguments": {"text": "private draft text"}}}).encode()


@pytest.fixture(autouse=True)
def live_grants(monkeypatch):
    import app.mcp.auth as auth

    monkeypatch.setattr(auth, "grant_is_live", lambda _grant: True)


@pytest.fixture(autouse=True)
def fresh_limiter(monkeypatch):
    from app.mcp.rate_limit import SlidingWindowLimiter

    monkeypatch.setattr(proxy, "_PER_CONNECTION", SlidingWindowLimiter(limit=3, window_seconds=60))


@pytest.fixture
def connection(db):
    return connections.create_connection(ENDPOINT, API_KEY, "1.0.4")


def _token(subject: str) -> str:
    return create_access_token(subject, "read write", "client-1", "grant-1")


async def _post(token: str, body: bytes = BODY) -> tuple[int, dict[str, str], bytes]:
    from app.main import MCPRoutingMiddleware

    async def own_mcp_app(scope, receive, send):  # pragma: no cover
        raise AssertionError("this server's own MCP app ran for a relayed request")

    middleware = MCPRoutingMiddleware(own_mcp_app)
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/mcp",
        "headers": [
            (b"authorization", f"Bearer {token}".encode()),
            (b"content-type", b"application/json"),
            (b"accept", b"application/json, text/event-stream"),
            (b"mcp-protocol-version", b"2025-06-18"),
            (b"cookie", b"secret=1"),
        ],
    }
    out: dict = {"body": b""}
    sent = False

    async def receive():
        nonlocal sent
        if sent:
            return {"type": "http.disconnect"}
        sent = True
        return {"type": "http.request", "body": body, "more_body": False}

    async def send(message):
        if message["type"] == "http.response.start":
            out["status"] = message["status"]
            out["headers"] = {k.decode().lower(): v.decode() for k, v in message["headers"]}
        elif message["type"] == "http.response.body":
            out["body"] += message.get("body", b"")

    await middleware(scope, receive, send)
    return out["status"], out["headers"], out["body"]


async def test_relays_the_request_and_returns_the_answer_unchanged(connection, remote, events):
    answer = b'{"jsonrpc":"2.0","id":42,"result":{"content":[{"type":"text","text":"done"}]}}'
    remote.handler = lambda request: httpx.Response(
        200, content=answer, headers={"content-type": "application/json", "x-internal": "1"}
    )
    status, headers, body = await _post(_token(connections.subject_for(connection)))

    assert status == 200
    assert body == answer
    assert headers["content-type"] == "application/json"
    assert "x-internal" not in headers

    request = remote.requests[-1]
    assert request.content == BODY
    assert request.headers["authorization"] == f"Bearer {API_KEY}"
    assert "cookie" not in request.headers
    assert request.headers["host"] == "antwork.example.org"

    assert events == [(connections.subject_for(connection), "self_hosted_relay_call", {"method": "tools/call", "status": 200})]
    assert "private draft text" not in str(events) and "done" not in str(events)


async def test_a_deleted_connection_gets_a_401_and_no_call(connection, remote, events):
    connections.delete_connection(connection)
    status, headers, _ = await _post(_token(connections.subject_for(connection)))
    assert status == 401
    assert "www-authenticate" in headers
    assert remote.requests == []


async def test_an_unreachable_instance_is_a_jsonrpc_error_with_the_docs(connection, remote, events):
    def down(request):
        raise httpx.ConnectError("refused", request=request)

    remote.handler = down
    status, _, body = await _post(_token(connections.subject_for(connection)))
    answer = json.loads(body)
    assert status == 200
    assert answer["id"] == 42
    assert answer["error"]["data"]["reason"] == "unreachable"
    assert "#connect-your-instance" in answer["error"]["message"]
    assert events[-1][1] == "self_hosted_relay_error"
    assert events[-1][2] == {"stage": "relay", "reason": "unreachable", "method": "tools/call"}


async def test_a_revoked_key_deletes_the_stored_copy(connection, remote, events, db):
    remote.handler = lambda request: httpx.Response(401)
    status, _, body = await _post(_token(connections.subject_for(connection)))
    assert status == 200
    assert json.loads(body)["error"]["data"]["reason"] == "key_revoked"
    assert db.docs(connections.COLLECTION) == {}
    assert {e[1] for e in events} == {"self_hosted_relay_error", "self_hosted_relay_disconnected"}

    status, _, _ = await _post(_token(connections.subject_for(connection)))
    assert status == 401


async def test_a_notification_failure_is_an_http_error(connection, remote, events):
    def down(request):
        raise httpx.ReadTimeout("slow", request=request)

    remote.handler = down
    body = json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}).encode()
    status, _, answer = await _post(_token(connections.subject_for(connection)), body)
    assert status == 502
    assert json.loads(answer)["error"] == "timeout"


async def test_each_connection_is_rate_limited(connection, remote, events):
    remote.handler = lambda request: httpx.Response(200, json={"jsonrpc": "2.0", "id": 42, "result": {}})
    token = _token(connections.subject_for(connection))
    for _ in range(3):
        assert (await _post(token))[0] == 200
    status, headers, _ = await _post(token)
    assert status == 429
    assert int(headers["retry-after"]) >= 1
    assert len(remote.requests) == 3


async def test_an_oversized_request_is_refused(connection, remote, events, monkeypatch):
    monkeypatch.setattr(proxy, "MAX_REQUEST_BODY_BYTES", 10)
    status, _, _ = await _post(_token(connections.subject_for(connection)))
    assert status == 413
    assert remote.requests == []


async def test_a_user_token_never_reaches_the_relay(db, remote, monkeypatch):
    """An ordinary Antwork user's request goes to this server's own MCP app."""
    from app.main import MCPRoutingMiddleware

    reached = []

    async def handle(*_a, **_kw):
        reached.append(True)

    monkeypatch.setattr(proxy, "handle", handle)

    async def own_handler(self, scope, receive, send, token_data):
        assert token_data["userId"] == "firebase-uid-1"
        await send({"type": "http.response.start", "status": 204, "headers": []})
        await send({"type": "http.response.body", "body": b""})

    monkeypatch.setattr(MCPRoutingMiddleware, "_handle_authenticated", own_handler)
    await _post(_token("firebase-uid-1"))
    assert reached == []
    assert remote.requests == []
