"""Read the outcome of a `tools/call` off the MCP response body.

Until this existed, `mcp_tool_invoked` was emitted the moment the MCP handler
returned, with no idea whether the call had worked. So nothing in the data could distinguish "connected and never asked for anything"
from "asked and got an error every time". Those need opposite fixes (onboarding
vs. a bug), so the difference has to be in the event.

A tool call can fail three ways, and all three are the same thing to the user
— they asked for something and did not get it:

* ``transport`` — the HTTP response itself failed (5xx, a timeout upstream).
* ``protocol`` — a JSON-RPC ``error`` object: unknown tool, malformed params.
  The tool never ran.
* ``tool`` — a normal JSON-RPC ``result`` carrying ``isError: true``. The tool
  ran and reported failure. This is the MCP spec's way of returning an error to
  the *model* rather than the transport, so it looks like success at every
  layer below this one.

Kept pure and separate from `main.py` so the shapes can be tested against
recorded payloads without standing up an ASGI stack.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Iterator

# Error messages land in a PostHog property and in an issue title. Long ones are
# usually a stack trace or a serialized payload, which makes grouping worse, not
# better — the first line is the part that identifies the failure.
_MAX_MESSAGE_CHARS = 300


@dataclass(frozen=True)
class ToolOutcome:
    """What happened to one `tools/call`."""

    ok: bool
    kind: str | None = None      # "transport" | "protocol" | "tool"
    code: str | None = None
    message: str | None = None


OK = ToolOutcome(ok=True)


class MCPToolError(Exception):
    """A tool ran and reported failure — MCP's `isError: true`."""


class MCPProtocolError(Exception):
    """The MCP layer rejected the call before the tool ran."""


class MCPTransportError(Exception):
    """The HTTP response carrying the call failed."""


_EXCEPTION_TYPES: dict[str, type[Exception]] = {
    "tool": MCPToolError,
    "protocol": MCPProtocolError,
    "transport": MCPTransportError,
}


def fingerprint(outcome: ToolOutcome, tool_name: str) -> str:
    """Stable grouping key for one (tool, failure kind, code).

    Error tracking groups exceptions into issues, and an issue is the unit
    Self-driving investigates. Group too coarsely and every MCP failure becomes
    one unactionable issue titled "MCP tool error"; group too finely — by user,
    workspace id, or a message with an id in it — and the same bug files a fresh
    issue on every call, which is how an inbox becomes noise.

    Deliberately excludes the message: two `create_post` validation failures are
    one bug even when they name different fields.
    """
    return f"mcp_tool:{tool_name}:{outcome.kind or 'unknown'}:{outcome.code or 'unknown'}"


def exception_for(outcome: ToolOutcome, tool_name: str) -> Exception:
    """Build the exception that represents this failure.

    The type is the failure kind and the message leads with the tool name, so
    an issue reads as "which tool broke, and how" without opening it.
    """
    exc_type = _EXCEPTION_TYPES.get(outcome.kind or "", MCPToolError)
    detail = outcome.message or "no detail"
    return exc_type(f"{tool_name}: {detail}")


def _clip(value: object) -> str:
    text = str(value or "").strip()
    # Collapse to the first line: multi-line messages are almost always a trace
    # appended to the actual error.
    first = text.splitlines()[0] if text else ""
    if len(first) > _MAX_MESSAGE_CHARS:
        return first[:_MAX_MESSAGE_CHARS] + "…"
    return first


def _iter_payloads(body: bytes, content_type: str) -> Iterator[str]:
    """Yield each JSON document in the response.

    StreamableHTTP answers a POST either as `application/json` or as an SSE
    stream, depending on the client's `Accept` header — Claude.ai negotiates
    SSE, Claude Code does not. Both carry the same JSON-RPC envelope, so the
    caller must not have to care which one it got.
    """
    text = body.decode("utf-8", errors="replace")
    if "text/event-stream" in content_type.lower():
        for line in text.splitlines():
            stripped = line.strip()
            if stripped.startswith("data:"):
                yield stripped[len("data:"):].strip()
    else:
        yield text


def _result_text(result: dict) -> str:
    """The human-readable half of a `CallToolResult`."""
    content = result.get("content")
    if not isinstance(content, list):
        return ""
    parts = [
        block.get("text", "")
        for block in content
        if isinstance(block, dict) and block.get("type") == "text"
    ]
    return " ".join(p for p in parts if p)


def read_tool_outcome(status: int, content_type: str, body: bytes) -> ToolOutcome:
    """Classify one `tools/call` response. Never raises.

    Returns ``OK`` when nothing parseable is found. An unreadable body means we
    could not tell, and inventing a failure would put a phantom issue in error
    tracking — which is worse than under-reporting, because a false issue costs
    review time and, once self-driving is on, a pull request.
    """
    if status >= 400:
        return ToolOutcome(ok=False, kind="transport", code=str(status), message=f"HTTP {status}")

    for raw in _iter_payloads(body, content_type):
        if not raw:
            continue
        try:
            payload = json.loads(raw)
        except Exception:
            continue
        if not isinstance(payload, dict):
            continue

        error = payload.get("error")
        if isinstance(error, dict):
            return ToolOutcome(
                ok=False,
                kind="protocol",
                code=str(error.get("code", "unknown")),
                message=_clip(error.get("message")),
            )

        result = payload.get("result")
        if isinstance(result, dict):
            if result.get("isError") is True:
                return ToolOutcome(
                    ok=False,
                    kind="tool",
                    code="is_error",
                    message=_clip(_result_text(result)) or "Tool reported an error",
                )
            return OK

    return OK
