"""Request-scoped context for MCP tools.

The auth middleware sets user_id per request via contextvars.
Each user effectively has one workspace (single-tenant per user); workspace
selection happens implicitly inside MCP tools — never exposed to the LLM.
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


async def resolve_workspace_id() -> str | None:
    """Resolve the active workspace for the current user.

    Each user is single-tenant; if they have multiple workspace docs (legacy data),
    the first is used. Returns None only if the user has no workspaces at all.
    """
    workspaces = await get_user_workspaces()
    if not workspaces:
        return None
    return workspaces[0]["id"]
