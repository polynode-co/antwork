"""Social accounts Firestore operations."""

from __future__ import annotations

from typing import Any

from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db
from .posts import _timestamp_to_iso


def get_workspace_social_accounts(workspace_id: str) -> list[dict[str, Any]]:
    """Retrieve active social accounts for a workspace."""
    from concurrent.futures import ThreadPoolExecutor

    from app.storage.firebase_storage import ensure_firebase_token, to_inline_data_url

    db = get_db()
    docs = (
        db.collection("social_accounts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("isActive", "==", True))
        .stream()
    )

    # Build the base entries first (no network calls), then fan out the
    # avatar inlining in parallel — `to_inline_data_url` does two GCS HTTP
    # round-trips per blob (reload + download); doing them serially for
    # 4-8 connected accounts adds 1.5–3 s to every list_social_accounts
    # call. The helper has its own TTL cache, so subsequent calls hit it
    # without reaching the thread pool at all.
    raw_entries: list[tuple[dict[str, Any], str]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        raw_avatar = data.get("profileImageUrl", "")
        entry: dict[str, Any] = {
            "id": doc.id,
            "platform": data.get("platform", ""),
            "accountName": data.get("accountName", ""),
            "accountHandle": data.get("accountHandle", ""),
            "accountType": data.get("accountType", "personal"),
            "profileImageUrl": ensure_firebase_token(raw_avatar),
            "tokenHealthStatus": data.get("tokenHealthStatus", "healthy"),
            "connectedAt": _timestamp_to_iso(data.get("connectedAt")),
        }
        raw_entries.append((entry, raw_avatar))

    if raw_entries:
        with ThreadPoolExecutor(max_workers=min(8, len(raw_entries))) as pool:
            inline_results = list(pool.map(lambda u: to_inline_data_url(u), [u for _, u in raw_entries]))
        for (entry, _), inline in zip(raw_entries, inline_results):
            if inline:
                entry["profileImageDataUrl"] = inline

    return [entry for entry, _ in raw_entries]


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


def get_social_account(account_id: str) -> dict[str, Any] | None:
    """Retrieve the full social account document by ID."""
    doc = get_db().collection("social_accounts").document(account_id).get()
    if not doc.exists:
        return None
    data = doc.to_dict() or {}
    data["id"] = doc.id
    return data


def update_social_account(account_id: str, data: dict[str, Any]) -> None:
    """Partial update on a social account document."""
    get_db().collection("social_accounts").document(account_id).update(data)


def safe_update_social_account(account_id: str, data: dict[str, Any]) -> bool:
    """Update social account, returning False (instead of raising) if doc is not found."""
    try:
        update_social_account(account_id, data)
        return True
    except Exception as exc:
        from google.api_core.exceptions import NotFound
        if isinstance(exc, NotFound):
            return False
        raise
