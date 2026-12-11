"""`/mcp` on a self-hosted connection: forward the request, return the answer unchanged.

`MCPRoutingMiddleware` hands a request here once its access token has verified
and named a connection (`selfhosted:<id>`) instead of a user. Nothing of this
service's own MCP server runs for it: no tools, no workspace, no Firestore
beyond the connection's own document.

What is kept: per connection, a count of calls and errors
(`self_hosted_relay_*`) with the JSON-RPC method and the HTTP status. What is
not: the body of any request or answer, a tool's name or arguments.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Callable

from starlette.responses import JSONResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

from app import analytics
from app.analytics import events
from app.mcp.rate_limit import SlidingWindowLimiter
from app.relay import connections, instance, switch

logger = logging.getLogger(__name__)

# Per connection: far above an AI working through a task (a call every second
# or two), low enough that one connection cannot turn us into a load generator
# against an instance. Per instance of this service, in memory.
_PER_CONNECTION = SlidingWindowLimiter(limit=120, window_seconds=60)

# The same ceiling `/mcp` has for this service's own tools (`main.py`).
MAX_REQUEST_BODY_BYTES = 30 * 1024 * 1024

# JSON-RPC "server error" range: the relay's own refusals, not the instance's.
_RELAY_ERROR_CODE = -32000


async def _read_body(receive: Receive, limit: int) -> bytes | None:
    """The request body, or None once it runs past `limit`."""
    chunks: list[bytes] = []
    size = 0
    while True:
        message = await receive()
        if message["type"] == "http.request":
            chunk = message.get("body", b"")
            size += len(chunk)
            if size > limit:
                return None
            chunks.append(chunk)
            if not message.get("more_body", False):
                break
        elif message["type"] == "http.disconnect":
            break
    return b"".join(chunks)


def _describe(body: bytes) -> tuple[str, object]:
    """The JSON-RPC method to count and the id to answer a refusal to.

    A batch counts as `batch` and its refusal goes out without an id; an
    unreadable body as `unknown`. The rest of the body is never looked at.
    """
    try:
        parsed = json.loads(body) if body else None
    except ValueError:
        # error-reporting: log-only — the client's bytes; the instance answers them.
        return "unknown", None
    if isinstance(parsed, list):
        return "batch", None
    if isinstance(parsed, dict):
        method = parsed.get("method")
        return (method if isinstance(method, str) and len(method) <= 64 else "unknown"), parsed.get("id")
    return "unknown", None


def _refusal(error: instance.InstanceError, request_id: object, status_code: int = 502) -> Response:
    """The relay's own failure, in the shape an AI client shows its user.

    A request with an id gets a JSON-RPC error (HTTP 200), whose message the
    client puts in front of the model and the person; anything else an HTTP
    error with the same text.
    """
    payload = {"reason": error.reason, "docs_url": instance.DOCS_URL}
    if request_id is not None:
        return JSONResponse({
            "jsonrpc": "2.0",
            "id": request_id,
            "error": {"code": _RELAY_ERROR_CODE, "message": error.message(), "data": payload},
        })
    return JSONResponse(
        {"error": error.reason, "error_description": error.message(), **payload},
        status_code=status_code,
    )


def _count_error(subject: str, reason: str, method: str) -> None:
    analytics.capture(
        distinct_id=subject,
        event=events.SELF_HOSTED_RELAY_ERROR,
        properties={"stage": "relay", "reason": reason, "method": method},
    )


# A refusal only needs the request's method and id, which sit in a small body.
_ENDED_BODY_BYTES = 1024 * 1024


async def refuse_ended(scope: Scope, receive: Receive, send: Send, subject: str) -> None:
    """Answer a request on a connection the relay no longer serves (`switch.py`).

    Nothing is forwarded. The stored key is deleted on the first such request,
    and every request gets the same answer: what changed and what to do, as a
    JSON-RPC error the AI app shows, or an HTTP 410 when there is no id to
    answer to.
    """
    connection_id = connections.connection_id_of(subject)
    if connection_id and await asyncio.to_thread(connections.end_connection, connection_id):
        analytics.capture(
            distinct_id=subject,
            event=events.SELF_HOSTED_RELAY_DISCONNECTED,
            properties={"via": "relay_off"},
        )
    body = await _read_body(receive, _ENDED_BODY_BYTES)
    method, request_id = _describe(body) if body is not None else ("unknown", None)
    _count_error(subject, "relay_off", method)
    await _refusal(instance.InstanceError("relay_off"), request_id, status_code=410)(scope, receive, send)


async def handle(
    scope: Scope,
    receive: Receive,
    send: Send,
    subject: str,
    unauthorized: Callable[[], ASGIApp],
) -> None:
    """Relay one authenticated `POST /mcp` to the connection's instance."""
    if not switch.enabled():
        await refuse_ended(scope, receive, send, subject)
        return
    connection_id = connections.connection_id_of(subject)
    connection = (
        await asyncio.to_thread(connections.get_connection, connection_id) if connection_id else None
    )
    if connection is None:
        # Disconnected, its grant revoked, or a key no secret opens any more.
        # Unauthorized, so the client goes back through consent.
        await unauthorized()(scope, receive, send)
        return

    wait = _PER_CONNECTION.retry_after(connection.id)
    if wait:
        _count_error(subject, "rate_limited", "unknown")
        await JSONResponse(
            {"error": "rate_limited", "error_description": "Too many requests on this connection. Try again shortly."},
            status_code=429,
            headers={"Retry-After": str(max(1, int(wait) + 1))},
        )(scope, receive, send)
        return

    body = await _read_body(receive, MAX_REQUEST_BODY_BYTES)
    if body is None:
        await JSONResponse(
            {"error": "request_too_large", "error_description": "The request is larger than the relay carries."},
            status_code=413,
        )(scope, receive, send)
        return
    method, request_id = _describe(body)

    headers = {
        name.decode("latin-1").lower(): value.decode("latin-1")
        for name, value in scope.get("headers", [])
    }
    try:
        answer = await instance.forward(connection.endpoint, connection.api_key, body, headers)
    except instance.InstanceError as exc:
        # error-reporting: log-only — the person's instance did not answer; counted.
        logger.info("[relay] %s for connection %s", exc.reason, connection.id)
        _count_error(subject, exc.reason, method)
        await _refusal(exc, request_id)(scope, receive, send)
        return

    if answer.status_code in (401, 403):
        # The instance no longer takes this key: it was revoked or deleted
        # there. Our copy is useless, so it goes now rather than on every call;
        # the next request gets a 401 and the client asks the person to
        # reconnect.
        await asyncio.to_thread(connections.delete_connection, connection.id)
        _count_error(subject, "key_revoked", method)
        analytics.capture(
            distinct_id=subject,
            event=events.SELF_HOSTED_RELAY_DISCONNECTED,
            properties={"via": "key_revoked"},
        )
        error = instance.InstanceError("key_revoked", host=instance.instance_host(connection.endpoint))
        await _refusal(error, request_id)(scope, receive, send)
        return

    analytics.capture(
        distinct_id=subject,
        event=events.SELF_HOSTED_RELAY_CALL,
        properties={"method": method, "status": answer.status_code},
    )
    await Response(
        content=answer.content,
        status_code=answer.status_code,
        headers=answer.headers,
    )(scope, receive, send)
