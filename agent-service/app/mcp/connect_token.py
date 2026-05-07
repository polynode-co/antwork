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

Two intents today:
- `"social-connect"` — short flow, OAuth bounce expected within ~5 min.
- `"media-upload"` — user opens a drop-zone page and drags a file in.

Tokens for one intent are not valid for the other (the verifier checks).
A leaked social-connect token can't be used to upload arbitrary media, and
vice-versa. Rationale for HMAC over JWT: a JWT library is overkill for one
claim shape and one signing algorithm — and a smaller surface is fewer
parser bugs.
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
SOCIAL_CONNECT_TTL = 300

# Media upload involves the user opening their browser, finding a file,
# possibly across devices. Give them more headroom than the OAuth bounce.
MEDIA_UPLOAD_TTL = 900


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


def mint_media_upload_token(user_id: str, workspace_id: str, ttl_seconds: int = MEDIA_UPLOAD_TTL) -> str:
    """Sign a short-lived `media-upload` claim.

    The token authenticates the caller of `/api/mcp/upload-media` so the
    user can drop a file on the upload page without a Firebase session.
    """
    return _mint(user_id, workspace_id, "media-upload", ttl_seconds)


def _b64url_decode(s: str) -> bytes:
    pad = (4 - (len(s) % 4)) % 4
    return base64.urlsafe_b64decode(s + ("=" * pad))


def verify_mcp_connect_token(token: str | None, expected_intent: str) -> dict | None:
    """Verify an HMAC-signed connect/upload token.

    Returns the claims dict ({"uid", "wid", "intent", "exp"}) when the
    signature, expiry, and intent all check out — otherwise None.
    Mirrors `verifyMcpConnectToken` in `src/lib/mcp-connect-token.ts` so
    a token minted on this side validates identically on either origin.
    """
    if not token or not MCP_CONNECT_SECRET:
        return None
    if "." not in token:
        return None
    payload_b64, sig_b64 = token.rsplit(".", 1)
    if not payload_b64 or not sig_b64:
        return None

    expected_sig = hmac.new(
        MCP_CONNECT_SECRET.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    try:
        provided_sig = _b64url_decode(sig_b64)
    except Exception:
        return None
    if not hmac.compare_digest(expected_sig, provided_sig):
        return None

    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    uid = payload.get("uid")
    wid = payload.get("wid")
    exp = payload.get("exp")
    if not isinstance(uid, str) or not isinstance(wid, str) or not isinstance(exp, int):
        return None
    if exp < int(time.time()):
        return None
    intent = payload.get("intent") if isinstance(payload.get("intent"), str) else "social-connect"
    if intent != expected_intent:
        return None
    return {"uid": uid, "wid": wid, "intent": intent, "exp": exp}
