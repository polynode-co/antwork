"""OAuth token verification + scope enforcement for MCP endpoints.

Access tokens are JWTs signed by the OAuth authorization server, valid an
hour. The signature is checked locally; the grant the token names is checked
live (`storage.grant_is_live`, cached a few seconds), so a revoked grant's
token is refused on its next request.

Scope model (advertised in /.well-known/oauth-authorization-server):
- read: read-only tools (list/get/search)
- write: tools that mutate Antwork-internal state (create/update drafts, brand)
- publish: tools that mutate external social platforms (publish, schedule, retry)
- media: tools that read/write the media library (upload, delete, generate)

`write` is a superset of `read`; `publish` and `media` are independent and
must be granted explicitly. Tools enforce their required scope at call time
via `require_scope()`, so a token with only `read` cannot publish/delete/upload.
"""

from __future__ import annotations

import logging
from typing import Any

from mcp import MCPError

from app.mcp.context import get_user_scopes
from app.oauth.jwt_utils import verify_access_token
from app.oauth.storage import grant_is_live

logger = logging.getLogger(__name__)

# Scope hierarchy: a token granted the key implies the values.
_SCOPE_IMPLIES: dict[str, frozenset[str]] = {
    "write": frozenset({"read"}),
    "publish": frozenset({"read"}),
    "media": frozenset({"read"}),
}


def has_scope(required: str) -> bool:
    """Check whether the current request's token grants `required`.

    A token grants a scope either directly or via implication
    (`write` implies `read`, etc.).
    """
    granted = get_user_scopes()
    if required in granted:
        return True
    for held in granted:
        if required in _SCOPE_IMPLIES.get(held, frozenset()):
            return True
    return False


def require_scope(required: str) -> None:
    """Raise an MCP error if the current request is missing `required` scope.

    Tools call this at the top of their body. The error surfaces to the LLM
    so it can prompt the user to reconnect with the right scopes.
    """
    if has_scope(required):
        return
    granted = sorted(get_user_scopes()) or ["(none)"]
    # mcp 2.0 renamed McpError to MCPError and flattened its constructor: it now
    # takes code and message directly instead of wrapping an ErrorData, which it
    # builds internally and still exposes as `.error`.
    raise MCPError(
        code=-32002,  # JSON-RPC: invalid_params (closest in spec)
        message=(
            f"Missing required scope '{required}'. "
            f"Granted: {', '.join(granted)}. "
            "Reconnect Antwork in your AI client and approve the requested scope."
        ),
    )


def verify_oauth_token(token: str) -> dict[str, Any] | None:
    """Verify an OAuth Bearer token and return user metadata.

    Reads Firestore on a cache miss, so async callers run it in a thread.

    Returns:
        {"userId": ..., "scopes": [...]} or None if invalid.
    """
    if not token:
        return None

    payload = verify_access_token(token)
    if not payload:
        return None

    user_id = payload.get("sub")
    if not user_id:
        logger.warning("JWT missing 'sub' claim")
        return None

    # A token minted before tokens named their grant has no `rt`; those lived
    # five minutes (`verify_access_token` refuses a longer one without it).
    grant = payload.get("rt")
    if grant and not grant_is_live(grant):
        return None

    scope_str = payload.get("scope", "")
    scopes = scope_str.split() if scope_str else []

    client_id = payload.get("client_id")

    return {
        "userId": user_id,
        "scopes": scopes,
        "clientId": client_id,
    }
