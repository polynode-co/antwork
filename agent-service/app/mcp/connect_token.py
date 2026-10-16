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

Intents:
- `"social-connect"` — short flow, OAuth bounce expected within ~5 min.
  Verified by Next.js.
- `"media-upload"` — `PUT /uploads/{token}` on this service
  (`app/uploads/tickets.py`), which verifies it here with `verify_claims`.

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
from typing import Any

from app.config import MCP_CONNECT_SECRET

# 5 minutes is enough for a user to click Connect, click through OAuth, and
# bounce back. Short enough that a leaked URL doesn't grant lasting access.
SOCIAL_CONNECT_TTL = 300


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _sign(payload_b64: str) -> str:
    sig = hmac.new(
        MCP_CONNECT_SECRET.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return _b64url_encode(sig)


def _mint(
    user_id: str,
    workspace_id: str,
    intent: str,
    ttl_seconds: int,
    extra: dict[str, Any] | None = None,
) -> str:
    if not MCP_CONNECT_SECRET:
        raise RuntimeError(
            "MCP_CONNECT_SECRET is not configured; cannot mint MCP-flow tokens."
        )
    payload = {
        **(extra or {}),
        "uid": user_id,
        "wid": workspace_id,
        "intent": intent,
        "exp": int(time.time()) + ttl_seconds,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    return f"{payload_b64}.{_sign(payload_b64)}"


class InvalidToken(Exception):
    """Not a token we signed for this intent: malformed, tampered or misdirected."""


class ExpiredToken(Exception):
    """A token we signed, past its `exp`."""


def verify_claims(token: str, intent: str, *, now: float | None = None) -> dict[str, Any]:
    """The claims of a token signed here for *intent*.

    Raises `InvalidToken` for anything we did not sign for this intent and
    `ExpiredToken` for one we did that has run out, so a caller can answer
    "bad link" and "old link" differently. The signature is compared in
    constant time and checked before the payload is parsed.
    """
    if not MCP_CONNECT_SECRET:
        raise InvalidToken("MCP_CONNECT_SECRET is not configured")
    payload_b64, sep, sig_b64 = (token or "").partition(".")
    if not sep or not payload_b64 or not sig_b64:
        raise InvalidToken("malformed")
    try:
        expected = _sign(payload_b64)
    except UnicodeEncodeError as exc:
        raise InvalidToken("malformed") from exc
    if not hmac.compare_digest(expected, sig_b64):
        raise InvalidToken("bad signature")
    try:
        padded = payload_b64 + "=" * (-len(payload_b64) % 4)
        claims = json.loads(base64.urlsafe_b64decode(padded))
    except (ValueError, TypeError) as exc:
        raise InvalidToken("unreadable payload") from exc
    if not isinstance(claims, dict) or claims.get("intent") != intent:
        raise InvalidToken("wrong intent")
    exp = claims.get("exp")
    if not isinstance(exp, int):
        raise InvalidToken("no expiry")
    if (time.time() if now is None else now) >= exp:
        raise ExpiredToken("expired")
    return claims


def mint_connect_token(user_id: str, workspace_id: str, ttl_seconds: int = SOCIAL_CONNECT_TTL) -> str:
    """Sign a short-lived `social-connect` claim.

    Verifiers honor the (uid, wid) when the OAuth bounce returns.
    """
    return _mint(user_id, workspace_id, "social-connect", ttl_seconds)


