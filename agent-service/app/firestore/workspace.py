"""Workspace Firestore operations."""

from __future__ import annotations

from typing import Any

from cachetools import TTLCache

from .client import get_db

_cache: TTLCache[str, dict[str, Any] | None] = TTLCache(maxsize=200, ttl=300)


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
        "searchConfig": data.get("searchConfig"),
    }
    _cache[cache_key] = result
    return result


def get_workspace_settings(workspace_id: str) -> dict[str, Any]:
    """Retrieve workspace settings for the agent."""
    workspace = get_workspace(workspace_id)
    if not workspace:
        return {"error": "Workspace not found."}

    settings = workspace.get("settings") or {}
    search_config = workspace.get("searchConfig") or {}

    return {
        "name": workspace.get("name", ""),
        "defaultPostingSchedule": settings.get("defaultPostingSchedule"),
        "enabledPlatforms": settings.get("socialMediaConnections", {}),
        "selectedSocialAccounts": settings.get("selectedSocialAccounts", {}),
        "hasSearchConfig": search_config.get("status") == "active",
    }


def get_workspace_post_stats(workspace_id: str) -> dict[str, Any]:
    """Aggregate post statistics for a workspace."""
    db = get_db()
    docs = db.collection("posts").where("workspaceId", "==", workspace_id).stream()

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
