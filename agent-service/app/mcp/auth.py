"""OAuth token verification for MCP endpoints.

Access tokens are JWTs signed by the OAuth authorization server.
Verification is done locally (no Firestore lookup needed for access tokens).
"""

from __future__ import annotations

import logging
from typing import Any

from app.oauth.jwt_utils import verify_access_token

logger = logging.getLogger(__name__)


def verify_oauth_token(token: str) -> dict[str, Any] | None:
    """Verify an OAuth Bearer token and return user metadata.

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

    scope_str = payload.get("scope", "")
    scopes = scope_str.split() if scope_str else []

    client_id = payload.get("client_id")

    return {
        "userId": user_id,
        "scopes": scopes,
        "clientId": client_id,
    }
