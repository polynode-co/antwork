"""Short-lived HMAC tokens that authenticate MCP-initiated browser flows.

The MCP server runs in a different security domain than Next.js — it
authenticates callers with an OAuth bearer, while the Next.js routes were
built around Firebase session/ID-token auth. Bridging the two without
weakening either side: the MCP server signs a token bound to the
authenticated user/workspace + the operation `intent`, and Next.js verifies
the signature before honoring the (uid, wid) claims it carries.

Token format: `<payload-b64url>.<sig-b64url>`
- payload: compact JSON `{"uid": str, "wid": str, "intent": str, "exp": unix_seconds}`
- sig: HMAC-SHA256(payload-b64url) using `MCP_CONNECT_SECRET`

One intent today:
- `"social-connect"` — short flow, OAuth bounce expected within ~5 min.

The verifier checks the intent, so a leaked token for one intent can't be
used for another. Rationale for HMAC over JWT: a JWT library is overkill
for one claim shape and one signing algorithm — and a smaller surface is
fewer parser bugs.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

from app.config import MCP_CONNECT_SECRET

# 15 minutes. The link sits in the chat while the user reads, switches tabs,
# or goes to make their Instagram a Professional account first; 5 minutes
# left them coming back to a dead link. Still under the 30-minute signed
# connect state, and an expired link now restarts the connect after sign-in
# (`connectAuthFailureResponse`), so short is no longer the only safeguard.
SOCIAL_CONNECT_TTL = 900


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _mint(user_id: str, workspace_id: str, intent: str, ttl_seconds: int) -> str:
    if not MCP_CONNECT_SECRET:
        raise RuntimeError(
            "MCP_CONNECT_SECRET is not configured; cannot mint MCP-flow tokens."
        )
    payload = {
        "uid": user_id,
        "wid": workspace_id,
        "intent": intent,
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


def mint_connect_token(user_id: str, workspace_id: str, ttl_seconds: int = SOCIAL_CONNECT_TTL) -> str:
    """Sign a short-lived `social-connect` claim.

    Verifiers honor the (uid, wid) when the OAuth bounce returns.
    """
    return _mint(user_id, workspace_id, "social-connect", ttl_seconds)


