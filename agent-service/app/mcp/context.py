"""Request-scoped context for MCP tools.

The auth middleware sets user_id per request via contextvars.
Workspace is resolved per tool call — auto-selected if user has one workspace,
or explicitly passed by the agent (by ID or name).
"""

from __future__ import annotations

import asyncio
from contextvars import ContextVar
from typing import Any

from app.firestore.client import get_db

_user_id: ContextVar[str] = ContextVar("mcp_user_id")
_scopes: ContextVar[frozenset[str]] = ContextVar("mcp_scopes", default=frozenset())
_workspaces_cache: ContextVar[list[dict[str, Any]] | None] = ContextVar("mcp_workspaces", default=None)


def set_user_context(user_id: str, scopes: list[str] | None = None) -> None:
    _user_id.set(user_id)
    _scopes.set(frozenset(scopes or []))
    _workspaces_cache.set(None)


def get_user_id() -> str:
    return _user_id.get()


def get_user_scopes() -> frozenset[str]:
    return _scopes.get()


def _fetch_user_workspaces(user_id: str) -> list[dict[str, Any]]:
    """Fetch all active workspaces the user belongs to.

    Includes workspaces where isActive is True or not set (None).
    Excludes only explicitly deactivated workspaces (isActive=False + deletedAt set).
    """
    from google.cloud.firestore_v1.base_query import FieldFilter

    db = get_db()
    docs = (
        db.collection("workspaces")
        .where(filter=FieldFilter("members", "array_contains", user_id))
        .stream()
    )
    result = []
    for doc in docs:
        data = doc.to_dict() or {}
        # Skip soft-deleted workspaces (isActive=False AND deletedAt is set)
        if data.get("isActive") is False and data.get("deletedAt") is not None:
            continue
        result.append({
            "id": doc.id,
            "name": data.get("name", ""),
            "ownerId": data.get("ownerId", ""),
        })
    return result


async def get_user_workspaces() -> list[dict[str, Any]]:
    """Get all workspaces for the current user (cached per request)."""
    cached = _workspaces_cache.get()
    if cached is not None:
        return cached
    workspaces = await asyncio.to_thread(_fetch_user_workspaces, get_user_id())
    _workspaces_cache.set(workspaces)
    return workspaces


async def resolve_workspace_id(workspace_id: str | None = None) -> str | None:
    """Resolve workspace ID — accepts ID or name, auto-selects if single workspace.

    Returns the workspace ID if resolved, or None if the user needs to specify one.
    Also validates that the user is a member of the workspace.
    """
    workspaces = await get_user_workspaces()

    if workspace_id:
        # Try exact ID match first
        if any(w["id"] == workspace_id for w in workspaces):
            return workspace_id
        # Try case-insensitive name match
        for w in workspaces:
            if w["name"].lower() == workspace_id.lower():
                return w["id"]
        # Try partial name match (contains)
        matches = [w for w in workspaces if workspace_id.lower() in w["name"].lower()]
        if len(matches) == 1:
            return matches[0]["id"]
        return None  # No match or ambiguous

    # Auto-select if single workspace
    if len(workspaces) == 1:
        return workspaces[0]["id"]

    return None  # Multiple workspaces, user must specify
