"""Social accounts Firestore operations."""

from __future__ import annotations

from typing import Any

from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db
from .posts import _timestamp_to_iso


def get_workspace_social_accounts(workspace_id: str) -> list[dict[str, Any]]:
    """Retrieve active social accounts for a workspace."""
    db = get_db()
    docs = (
        db.collection("social_accounts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("isActive", "==", True))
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


def get_social_accounts_by_ids(account_ids: list[str]) -> dict[str, dict[str, Any]]:
    """Look up social accounts by document IDs. Returns {id: account_data}."""
    if not account_ids:
        return {}

    db = get_db()
    result: dict[str, dict[str, Any]] = {}
    for aid in account_ids:
        doc = db.collection("social_accounts").document(aid).get()
        if doc.exists:
            data = doc.to_dict() or {}
            result[aid] = {
                "platform": data.get("platform", ""),
                "accountName": data.get("accountName", ""),
                "accountHandle": data.get("accountHandle", ""),
            }
    return result
