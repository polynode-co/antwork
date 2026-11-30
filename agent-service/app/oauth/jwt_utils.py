"""JWT creation and verification for OAuth access tokens."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import time
from typing import Any

logger = logging.getLogger(__name__)

# One hour, the common default. Clients that hold a connection open refuse
# shorter ones (Muse's connector test: "the access token expires too soon").
#
# The lifetime does not bound revocation. Every token names its grant (`rt`,
# the hash of the refresh token issued with it), and each request checks that
# the grant can still refresh (`storage.grant_is_live`, cached a few seconds),
# so a disconnect, a /revoke or a deleted account stops the token at once.
ACCESS_TOKEN_TTL = 3600

# Tokens minted before `rt` existed lived five minutes and carry no grant to
# check. One without `rt` that claims a longer life was not minted by us.
_LEGACY_ACCESS_TOKEN_TTL = 300

def _get_secret() -> str:
    secret = os.environ.get("OAUTH_JWT_SECRET", "")
    if not secret:
        raise RuntimeError("OAUTH_JWT_SECRET environment variable is required")
    return secret


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _b64url_decode(s: str) -> bytes:
    padding = 4 - len(s) % 4
    if padding != 4:
        s += "=" * padding
    return base64.urlsafe_b64decode(s)


def _sign(payload: str, secret: str) -> str:
    return _b64url_encode(
        hmac.new(secret.encode(), payload.encode(), hashlib.sha256).digest()
    )


def create_access_token(
    user_id: str,
    scope: str,
    client_id: str,
    grant: str,
) -> str:
    """Create a signed JWT access token.

    `grant` is the hash of the refresh token issued with it (its document id),
    which is what a request checks is still live.
    """
    secret = _get_secret()
    issuer = os.environ.get("OAUTH_ISSUER", "https://api.antwork.io")

    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user_id,
        "scope": scope,
        "client_id": client_id,
        "rt": grant,
        "iss": issuer,
        "iat": now,
        "exp": now + ACCESS_TOKEN_TTL,
    }

    header_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode())
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode())
    signing_input = f"{header_b64}.{payload_b64}"
    signature = _sign(signing_input, secret)

    return f"{signing_input}.{signature}"


def verify_access_token(token: str) -> dict[str, Any] | None:
    """Verify a JWT access token. Returns payload or None."""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None

        header_b64, payload_b64, signature = parts
        secret = _get_secret()

        # Verify signature
        signing_input = f"{header_b64}.{payload_b64}"
        expected_sig = _sign(signing_input, secret)
        if not hmac.compare_digest(signature, expected_sig):
            logger.warning("JWT signature mismatch")
            return None

        # Decode payload
        payload = json.loads(_b64url_decode(payload_b64))

        # Check expiry
        if payload.get("exp", 0) < time.time():
            logger.debug("JWT expired")
            return None

        if not payload.get("rt") and (
            payload.get("exp", 0) - payload.get("iat", 0) > _LEGACY_ACCESS_TOKEN_TTL
        ):
            logger.warning("JWT without a grant claims a long life")
            return None

        return payload
    except Exception as e:
        # error-reporting: log-only — the token is attacker-controlled input.
        # A bad signature is the check working, and returning None 401s.
        logger.warning("JWT verification failed: %s", e)
        return None
