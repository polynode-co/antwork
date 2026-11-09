"""MCP Events: ChatGPT subscribes to events on this server and runs a task per event.

OpenAI's spec: https://developers.openai.com/plugins/build/mcp-events. The
`mcp` SDK (2.3) has no events support, so this answers the three methods at
the transport, in `MCPRoutingMiddleware`, the same way `subscriptions/listen`
is answered there, and adds `events: {}` to the capabilities the SDK returns
from `initialize` and `server/discover`.

Everything that holds state lives in Next.js (`src/lib/routines/mcp-events.ts`):
subscriptions, the sealed secrets, the callback verification and delivery.
This module only routes.

On by default; `MCP_EVENTS_ENABLED=0` turns it off in an environment (the SDK
then answers `events/*` -32601 and `initialize` carries no `events`).
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
from typing import Any

from app.mcp import nextjs_client

logger = logging.getLogger(__name__)

EVENTS_METHODS = {
    "events/list": "list",
    "events/subscribe": "subscribe",
    "events/unsubscribe": "unsubscribe",
}

# Methods whose results carry the server's capabilities.
CAPABILITY_METHODS = {"initialize", "server/discover"}


def events_enabled() -> bool:
    return os.getenv("MCP_EVENTS_ENABLED", "1").strip() != "0"


def is_events_method(method: Any) -> bool:
    return isinstance(method, str) and method in EVENTS_METHODS


async def answer(request_id: Any, method: str, params: Any, user_id: str) -> dict[str, Any]:
    """The JSON-RPC response for one `events/*` request."""
    op = EVENTS_METHODS[method]
    try:
        data = await asyncio.to_thread(
            nextjs_client.mcp_events, user_id, op, params if isinstance(params, dict) else {}
        )
    except Exception:
        # Reported (`$exception`): the internal route failing is ours to fix.
        logger.exception("[mcp events] %s failed", method)
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "error": {"code": -32603, "message": "Antwork could not handle the events request. Try again."},
        }
    rpc_error = data.get("rpcError") if isinstance(data, dict) else None
    if isinstance(rpc_error, dict):
        return {"jsonrpc": "2.0", "id": request_id, "error": rpc_error}
    return {"jsonrpc": "2.0", "id": request_id, "result": (data or {}).get("result", {})}


def with_events_capability(body: bytes) -> bytes:
    """Add `capabilities.events = {}` to an `initialize` / `server/discover` result.

    Anything that is not a single JSON-RPC result with a capabilities object is
    returned unchanged, byte for byte.
    """
    try:
        doc = json.loads(body)
    except (ValueError, UnicodeDecodeError):
        # error-reporting: log-only — not JSON (an SSE frame, an error page): left alone.
        return body
    result = doc.get("result") if isinstance(doc, dict) else None
    caps = result.get("capabilities") if isinstance(result, dict) else None
    if not isinstance(caps, dict) or "events" in caps:
        return body
    caps["events"] = {}
    return json.dumps(doc, separators=(",", ":")).encode()
