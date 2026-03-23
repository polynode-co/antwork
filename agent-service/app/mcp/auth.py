"""API key authentication for MCP endpoints.

API keys are stored in Firestore:
  api_keys/{key_hash} → {workspaceId, userId, scopes[], createdAt, label}

Keys are SHA-256 hashed before storage so plaintext keys are never persisted.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import datetime, timezone
from typing import Any

from google.cloud.firestore_v1 import SERVER_TIMESTAMP

from app.firestore.client import get_db

logger = logging.getLogger(__name__)

COLLECTION = "api_keys"


def _hash_key(api_key: str) -> str:
    return hashlib.sha256(api_key.encode()).hexdigest()


def create_api_key(
    workspace_id: str,
    user_id: str,
    label: str = "",
    scopes: list[str] | None = None,
) -> str:
    """Generate a new API key, store its hash in Firestore, return the plaintext key.

    The plaintext key is returned exactly once — it cannot be retrieved later.
    """
    raw_key = f"antwork_{secrets.token_urlsafe(32)}"
    key_hash = _hash_key(raw_key)

    get_db().collection(COLLECTION).document(key_hash).set({
        "workspaceId": workspace_id,
        "userId": user_id,
        "scopes": scopes or ["read", "write"],
        "label": label,
        "createdAt": SERVER_TIMESTAMP,
    })

    return raw_key


def verify_api_key(api_key: str) -> dict[str, Any] | None:
    """Verify an API key and return its metadata, or None if invalid."""
    if not api_key:
        return None

    key_hash = _hash_key(api_key)
    doc = get_db().collection(COLLECTION).document(key_hash).get()

    if not doc.exists:
        return None

    data = doc.to_dict() or {}
    return {
        "workspaceId": data["workspaceId"],
        "userId": data["userId"],
        "scopes": data.get("scopes", []),
    }


def revoke_api_key(api_key: str) -> bool:
    """Delete an API key. Returns True if it existed."""
    key_hash = _hash_key(api_key)
    doc_ref = get_db().collection(COLLECTION).document(key_hash)
    doc = doc_ref.get()
    if not doc.exists:
        return False
    doc_ref.delete()
    return True
