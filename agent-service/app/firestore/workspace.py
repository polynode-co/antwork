"""Workspace Firestore operations."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from cachetools import TTLCache
from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db

_cache: TTLCache[str, dict[str, Any] | None] = TTLCache(maxsize=200, ttl=300)


def create_workspace(user_id: str, name: str, description: str | None = None) -> str:
    """Create a new workspace and return its document ID."""
    db = get_db()
    now = datetime.now(tz=timezone.utc)
    data: dict[str, Any] = {
        "name": name,
        "ownerId": user_id,
        "members": [user_id],
        "isActive": True,
        "memberDetails": [
            {
                "userId": user_id,
                "role": "owner",
                "addedAt": now,
                "addedBy": user_id,
            }
        ],
        "createdAt": now,
        "updatedAt": now,
        "settings": {
            "allowMemberInvites": True,
            "socialMediaConnections": {
                "x": False,
                "linkedin": False,
                "facebook": False,
                "threads": False,
            },
        },
    }
    if description:
        data["description"] = description

    _, doc_ref = db.collection("workspaces").add(data)
    _cache.pop(f"workspace:{doc_ref.id}", None)
    return doc_ref.id


def update_workspace(workspace_id: str, updates: dict[str, Any]) -> None:
    """Update workspace fields. *updates* should be a flat dict of field paths."""
    db = get_db()
    updates["updatedAt"] = datetime.now(tz=timezone.utc)
    db.collection("workspaces").document(workspace_id).update(updates)
    _cache.pop(f"workspace:{workspace_id}", None)


def get_workspace(workspace_id: str) -> dict[str, Any] | None:
    """Retrieve workspace document."""
    cache_key = f"workspace:{workspace_id}"
    if cache_key in _cache:
        return _cache[cache_key]

    doc = get_db().collection("workspaces").document(workspace_id).get()
    if not doc.exists:
        _cache[cache_key] = None
        return None

    data = doc.to_dict() or {}
    result = {
        "id": doc.id,
        "name": data.get("name", ""),
        "settings": data.get("settings"),
    }
    _cache[cache_key] = result
    return result


def get_workspace_settings(workspace_id: str) -> dict[str, Any]:
    """Retrieve workspace settings for the agent."""
    workspace = get_workspace(workspace_id)
    if not workspace:
        return {"error": "Workspace not found."}

    settings = workspace.get("settings") or {}

    # Resolve selectedSocialAccounts IDs to human-readable info
    connections = settings.get("socialMediaConnections", {})
    selected_raw = settings.get("selectedSocialAccounts", {})
    connected_platforms = [
        platform for platform, enabled in connections.items() if enabled
    ]

    # Resolve account doc IDs to names via social_accounts collection
    selected_accounts: dict[str, list[dict[str, str]]] = {}
    all_account_ids = [
        aid for ids in selected_raw.values() for aid in (ids if isinstance(ids, list) else [])
    ]
    if all_account_ids:
        from .social_accounts import get_social_accounts_by_ids

        accounts_map = get_social_accounts_by_ids(all_account_ids)
        for platform, ids in selected_raw.items():
            if not isinstance(ids, list):
                continue
            resolved = []
            for aid in ids:
                acc = accounts_map.get(aid)
                if acc:
                    resolved.append({
                        "platform": acc.get("platform", platform),
                        "accountName": acc.get("accountName", ""),
                        "accountHandle": acc.get("accountHandle", ""),
                    })
            if resolved:
                selected_accounts[platform] = resolved

    return {
        "name": workspace.get("name", ""),
        "defaultPostingSchedule": settings.get("defaultPostingSchedule"),
        "connectedPlatforms": connected_platforms,
        "selectedAccounts": selected_accounts,
    }


def get_workspace_post_stats(workspace_id: str) -> dict[str, Any]:
    """Aggregate post statistics for a workspace."""
    db = get_db()
    docs = db.collection("posts").where(filter=FieldFilter("workspaceId", "==", workspace_id)).stream()

    total = 0
    by_status: dict[str, int] = {}
    by_platform: dict[str, int] = {}

    for doc in docs:
        data = doc.to_dict() or {}
        total += 1

        status = data.get("status", "unknown")
        by_status[status] = by_status.get(status, 0) + 1

        for platform in data.get("platforms", []):
            by_platform[platform] = by_platform.get(platform, 0) + 1

    return {
        "totalCount": total,
        "byStatus": by_status,
        "byPlatform": by_platform,
    }
