"""Short-lived HMAC tokens that authenticate MCP-initiated social-connect flows.

The MCP server runs in a different security domain than Next.js — it
authenticates callers with an OAuth bearer, while the Next.js social-connect
routes were built around Firebase session/ID-token auth. Bridging the two
without weakening either side: the MCP server signs a token bound to the
authenticated user/workspace, embeds it in the connect URL, and Next.js
verifies the signature before honoring the (uid, wid) claims it carries.

Token format: `<payload-b64url>.<sig-b64url>`
- payload: compact JSON `{"uid": str, "wid": str, "exp": unix_seconds}`
- sig: HMAC-SHA256(payload-b64url) using `MCP_CONNECT_SECRET`

Rationale for HMAC over JWT: a JWT library is overkill for one claim shape
and one signing algorithm — and a smaller surface is fewer parser bugs.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

from app.config import MCP_CONNECT_SECRET

# 5 minutes is enough for a user to click Connect, click through OAuth, and
# bounce back. Short enough that a leaked URL doesn't grant lasting access.
DEFAULT_TTL_SECONDS = 300


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def mint_connect_token(user_id: str, workspace_id: str, ttl_seconds: int = DEFAULT_TTL_SECONDS) -> str:
    """Sign a `(user_id, workspace_id)` claim with a short expiry.

    Raises RuntimeError if the secret is unconfigured — callers should treat
    that as a deployment misconfiguration and surface it rather than silently
    returning unsigned URLs.
    """
    if not MCP_CONNECT_SECRET:
        raise RuntimeError(
            "MCP_CONNECT_SECRET is not configured; cannot mint social-connect tokens."
        )

    payload = {
        "uid": user_id,
        "wid": workspace_id,
        "exp": int(time.time()) + ttl_seconds,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(
        MCP_CONNECT_SECRET.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    sig_b64 = _b64url_encode(sig)
    return f"{payload_b64}.{sig_b64}"
