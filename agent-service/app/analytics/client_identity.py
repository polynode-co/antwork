"""Who is calling, read off each MCP request, for analytics only.

The 2025-11-25 protocol names the client once, in `initialize`
(`params.clientInfo.name`). The 2026-07-28 revision is stateless: there is no
`initialize`, the client opens with `server/discover` and stamps its identity
into every request's `params._meta`. Our middleware only ever read the first
shape, so tool calls over `server/discover` reported `mcp_client_info_name: "Unknown"`
and a connected person could show no app at all.

Analytics ONLY. These values must not reach `_CLIENT_NAME_CACHE`,
`set_client_info_name` or `set_client_name`: those hold the raw handshake name
the tool logs report, and mixing the two is how one connection fragmented into
several client names.
"""

from __future__ import annotations

from typing import Any

# The keys the official SDK stamps (`mcp.client.session`), spelled out here so
# a reader does not need the SDK's private constants.
CLIENT_INFO_META_KEY = "io.modelcontextprotocol/clientInfo"
PROTOCOL_VERSION_META_KEY = "io.modelcontextprotocol/protocolVersion"

# Client-supplied and unvalidated, and it lands on every event: bounded so a
# hostile client cannot bloat them.
_MAX_LEN = 100


def _bounded(value: Any) -> str | None:
    if isinstance(value, str) and value.strip():
        return value.strip()[:_MAX_LEN]
    return None


def _params(parsed_body: Any) -> dict:
    if not isinstance(parsed_body, dict):
        return {}
    params = parsed_body.get("params")
    return params if isinstance(params, dict) else {}


def _meta(parsed_body: Any) -> dict:
    meta = _params(parsed_body).get("_meta")
    return meta if isinstance(meta, dict) else {}


def request_client_name(parsed_body: Any) -> str | None:
    """`clientInfo.name` from this request: `_meta` first, then `initialize`."""
    info = _meta(parsed_body).get(CLIENT_INFO_META_KEY)
    if isinstance(info, dict) and (name := _bounded(info.get("name"))):
        return name
    info = _params(parsed_body).get("clientInfo")
    if isinstance(info, dict):
        return _bounded(info.get("name"))
    return None


def request_protocol_version(parsed_body: Any, header_value: str | None = None) -> str | None:
    """The MCP revision this request speaks: `_meta`, `initialize`, then the header."""
    return (
        _bounded(_meta(parsed_body).get(PROTOCOL_VERSION_META_KEY))
        or _bounded(_params(parsed_body).get("protocolVersion"))
        or _bounded(header_value)
    )
