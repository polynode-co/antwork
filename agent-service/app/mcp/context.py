"""Request-scoped context for MCP tools.

The auth middleware sets user_id per request via contextvars.
Workspace is resolved per tool call — auto-selected if user has one workspace,
or explicitly passed by the agent (by ID or name).
"""

from __future__ import annotations

import asyncio
import logging
from contextvars import ContextVar
from typing import Any

from app.firestore.client import get_db
from app.mcp import nextjs_client

logger = logging.getLogger(__name__)

_user_id: ContextVar[str] = ContextVar("mcp_user_id")
_scopes: ContextVar[frozenset[str]] = ContextVar("mcp_scopes", default=frozenset())
_workspaces_cache: ContextVar[list[dict[str, Any]] | None] = ContextVar("mcp_workspaces", default=None)
_client_name: ContextVar[str | None] = ContextVar("mcp_client_name", default=None)
# Social accounts already fetched during this request, keyed by workspace id.
# Written by whichever handler loaded them; `_stamp_connections` only ever
# reuses them, so a tool that already loaded them pays no second read.
_social_accounts_cache: ContextVar[dict[str, list[dict[str, Any]]] | None] = ContextVar(
    "mcp_social_accounts", default=None
)
# Accounts waiting on payment, keyed by workspace id. Loaded at most once per
# request: `list_social_accounts` and the stamp on its result both want them.
_pending_payment_cache: ContextVar[dict[str, list[dict[str, Any]]] | None] = ContextVar(
    "mcp_pending_payment_accounts", default=None
)


def set_user_context(user_id: str, scopes: list[str] | None = None) -> None:
    _user_id.set(user_id)
    _scopes.set(frozenset(scopes or []))
    _workspaces_cache.set(None)
    _social_accounts_cache.set(None)
    _pending_payment_cache.set(None)


# The client's self-reported name (`clientInfo.name` on the MCP handshake, or
# `_meta` on the stateless protocol). Tool logs report it. It used to decide
# whether a host rendered MCP-App iframes; there are none any more, so nothing
# a tool returns depends on it.


def set_client_name(name: str | None) -> None:
    """Stash the client's self-reported name (from MCP `initialize`).

    Called by the request middleware once per request. None means "unknown".
    """
    _client_name.set(name)


def get_client_name() -> str | None:
    return _client_name.get()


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
            "logoUrl": data.get("logoUrl", "") or "",
            "website": data.get("website", "") or "",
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


async def get_user_default_workspace_id() -> str | None:
    """Read the persisted `defaultWorkspaceId` from the user doc.

    Returns the stored workspace ID, or None when the user hasn't set
    one (or their user doc doesn't exist). Read-through; per-request
    callers that need to short-circuit ambiguity should call this once
    rather than re-reading on every tool invocation.
    """
    def _read() -> str | None:
        doc = get_db().collection("users").document(get_user_id()).get()
        if not doc.exists:
            return None
        data = doc.to_dict() or {}
        val = data.get("defaultWorkspaceId")
        return val if isinstance(val, str) and val else None

    return await asyncio.to_thread(_read)


async def get_default_workspace_switched_at() -> int | None:
    """Return `defaultWorkspaceSwitchedAt` as epoch-seconds, or None.

    Bumped every time the user's default workspace changes (via the
    `set_default_workspace` tool or `resolve_workspace_id`'s
    auto-promotion). The default is account-wide, so a switch in one
    session moves it for every other. Workspace-scoped tools surface this
    so the LLM can detect a switch between turns and invalidate prior
    workspace-scoped data.
    """
    def _read() -> int | None:
        doc = get_db().collection("users").document(get_user_id()).get()
        if not doc.exists:
            return None
        ts = (doc.to_dict() or {}).get("defaultWorkspaceSwitchedAt")
        if ts is None:
            return None
        try:
            return int(ts.timestamp())
        except Exception:
            # error-reporting: log-only — a missing or malformed switch
            # timestamp only costs the freshness hint on the next tool result.
            return None

    return await asyncio.to_thread(_read)


def _persist_default_workspace_sync(user_id: str, workspace_id: str) -> None:
    """Best-effort auto-promotion of *workspace_id* to the account's default.

    Written by the app (`setDefaultWorkspace`, `only_if_unset`), so a default
    the user chose in the meantime is never overridden. Failure is non-fatal:
    the tool call still succeeds; only the "stick" effect for the next
    conversation is lost, and `resolve_workspace_id` tries again then.
    """
    from app.mcp import nextjs_client

    try:
        nextjs_client.set_default_workspace(user_id, workspace_id, only_if_unset=True)
    except Exception:
        # error-reporting: log-only — the tool call this runs alongside has
        # already succeeded; losing the write only costs the "stick" effect.
        logger.warning(
            "failed to persist defaultWorkspaceId for user %s", user_id, exc_info=False
        )


def _name_key(name: str) -> str:
    """A workspace name for matching: case-folded, letters and digits only."""
    return "".join(ch for ch in name.casefold() if ch.isalnum())


def _routine_workspace_sync(routine_id: str) -> str | None:
    snap = get_db().collection("routines").document(routine_id).get()
    workspace_id = (snap.to_dict() or {}).get("workspaceId") if snap.exists else None
    return workspace_id if isinstance(workspace_id, str) and workspace_id else None


async def routine_workspace_id(routine_id: str | None, workspaces: list[dict[str, Any]]) -> str | None:
    """The workspace a routine lives in, when it is one of the user's *workspaces*.

    A routine id is unique across the account, so a call that names one already
    says which workspace it is for. Resolving the default instead answered "No
    routine in this workspace" for a routine in the user's other workspace
    (prd, 2026-11-18, #3033). None for an unknown routine, another account's,
    or a failed read: the caller falls back to the default, and Next.js refuses
    the routine as before.
    """
    routine_id = (routine_id or "").strip()
    if not routine_id or "/" in routine_id:
        return None
    try:
        workspace_id = await asyncio.to_thread(_routine_workspace_sync, routine_id)
    except Exception as exc:
        # error-reporting: log-only — the default workspace still answers.
        logger.warning("[MCP routine workspace] read failed: %s", exc)
        return None
    return workspace_id if any(w["id"] == workspace_id for w in workspaces) else None


async def resolve_workspace_id(workspace_id: str | None = None, routine_id: str | None = None) -> str | None:
    """Resolve workspace ID — accepts ID or name, auto-selects if single workspace.

    Resolution order when *workspace_id* is None:
      1. The user's only workspace (auto-select).
      2. The workspace of the routine the call is for: *routine_id*, or the
         routine scope a tool entered (`nextjs_client.routine_scope`).
      3. The user's persisted `defaultWorkspaceId`, if it still names a
         workspace they belong to. Lets the agent stop passing
         workspace_id on every call once the user has picked one for the
         account via `set_default_workspace`.
      4. Otherwise None — the caller must surface ambiguity to the user.

    Returns the workspace ID if resolved, or None if the user needs to
    specify one. Also validates that the user is a member of the
    workspace.
    """
    workspaces = await get_user_workspaces()

    resolved: str | None = None

    if workspace_id:
        # Try exact ID match first
        if any(w["id"] == workspace_id for w in workspaces):
            resolved = workspace_id
        else:
            # Try case-insensitive name match
            for w in workspaces:
                if w["name"].lower() == workspace_id.lower():
                    resolved = w["id"]
                    break
            if not resolved:
                # The same name, spaced or punctuated differently: Cursor sent
                # "Example Build" for a workspace named "examplebuild"
                # (prd, 2026-11-17, #3009).
                key = _name_key(workspace_id)
                same = [w for w in workspaces if key and _name_key(w["name"]) == key]
                if len(same) == 1:
                    resolved = same[0]["id"]
            if not resolved:
                # Try partial name match (contains)
                key = _name_key(workspace_id)
                matches = [w for w in workspaces if key and key in _name_key(w["name"])]
                if len(matches) == 1:
                    resolved = matches[0]["id"]

        if not resolved:
            return None  # No match or ambiguous
    elif len(workspaces) == 1:
        # Single workspace — no need to persist a default; it's auto-selected
        # everywhere already.
        return workspaces[0]["id"]
    else:
        # Multi-workspace user with no explicit choice. A call for a routine
        # goes to the routine's workspace; anything else falls back to the
        # persisted default. Verify membership in case they were removed.
        scope = nextjs_client.routine_scope.get()
        routine_wid = await routine_workspace_id(routine_id or (scope or {}).get("routineId"), workspaces)
        if routine_wid:
            return routine_wid
        default_wid = await get_user_default_workspace_id()
        if default_wid and any(w["id"] == default_wid for w in workspaces):
            return default_wid
        return None  # Multiple workspaces, user must specify

    # Auto-promotion: when the model passes an explicit workspace_id and
    # the user has multiple workspaces but no default yet, persist this
    # one as the default so the NEXT tool call without workspace_id
    # resolves automatically. The model's first speculative call will
    # still fail with "you have multiple workspaces", but only once per
    # user lifetime — every follow-up call (this turn or future
    # conversations) inherits the choice.
    if len(workspaces) > 1:
        existing_default = await get_user_default_workspace_id()
        if not existing_default:
            await asyncio.to_thread(_persist_default_workspace_sync, get_user_id(), resolved)

    return resolved


def cache_social_accounts(workspace_id: str, accounts: list[dict[str, Any]]) -> None:
    """Record accounts a handler just loaded, for this request only."""
    current = _social_accounts_cache.get() or {}
    # Copy rather than mutate: the default is shared across contexts.
    _social_accounts_cache.set({**current, workspace_id: accounts})


def peek_social_accounts(workspace_id: str) -> list[dict[str, Any]] | None:
    """Accounts for `workspace_id` if this request already loaded them.

    Never fetches. Callers that want the data regardless must go through
    `get_workspace_social_accounts` themselves.
    """
    return (_social_accounts_cache.get() or {}).get(workspace_id)


def cache_pending_payment_accounts(workspace_id: str, accounts: list[dict[str, Any]]) -> None:
    """Record the workspace's pending-payment accounts, for this request only."""
    current = _pending_payment_cache.get() or {}
    _pending_payment_cache.set({**current, workspace_id: accounts})


def peek_pending_payment_accounts(workspace_id: str) -> list[dict[str, Any]] | None:
    """Pending-payment accounts if this request already loaded them. Never fetches."""
    return (_pending_payment_cache.get() or {}).get(workspace_id)
