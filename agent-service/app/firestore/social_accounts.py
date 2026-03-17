"""Social accounts Firestore operations."""

from __future__ import annotations

from typing import Any

from .client import get_db
from .posts import _timestamp_to_iso


def get_workspace_social_accounts(workspace_id: str) -> list[dict[str, Any]]:
    """Retrieve active social accounts for a workspace."""
    db = get_db()
    docs = (
        db.collection("social_accounts")
        .where("workspaceId", "==", workspace_id)
        .where("isActive", "==", True)
        .stream()
    )

    accounts = []
    for doc in docs:
        data = doc.to_dict() or {}
        accounts.append({
            "platform": data.get("platform", ""),
            "accountName": data.get("accountName", ""),
            "accountHandle": data.get("accountHandle", ""),
            "accountType": data.get("accountType", "personal"),
            "tokenHealthStatus": data.get("tokenHealthStatus", "healthy"),
            "connectedAt": _timestamp_to_iso(data.get("connectedAt")),
        })

    return accounts
