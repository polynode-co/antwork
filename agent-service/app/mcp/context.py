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

logger = logging.getLogger(__name__)

_user_id: ContextVar[str] = ContextVar("mcp_user_id")
_scopes: ContextVar[frozenset[str]] = ContextVar("mcp_scopes", default=frozenset())
_workspaces_cache: ContextVar[list[dict[str, Any]] | None] = ContextVar("mcp_workspaces", default=None)
_client_name: ContextVar[str | None] = ContextVar("mcp_client_name", default=None)
# Social accounts already fetched during this request, keyed by workspace id.
# Written by whichever handler loaded them; `_stamp_connections` only ever
# *peeks*, so shipping them to the iframes never costs an extra Firestore read.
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


# MCP host UI capability detection.
#
# Tools that ship `meta=_X_UI_META` references attach MCP-App iframes the host
# may or may not render. Claude.ai renders them; Claude Code, Claude Desktop,
# the `mcp` CLI, custom integrations, etc. do not. Returning text like
# "the post card is rendered above" to a non-UI host gaslights the user — no
# panel appears. Tools should call `host_supports_ui()` and adapt their
# `instruction` / `structuredContent` accordingly.
#
# Source of truth is the `clientInfo.name` on the MCP `initialize` handshake.
# The middleware captures it once per session and stashes it on a contextvar.
# Classification here is conservative: explicit allowlist of known UI hosts.
# Anything else (including missing context) is treated as no-UI so the
# fallback text path is always safe.

# Known UI-host names normalized to lowercase alphanumerics-only. Match by
# substring against the same normalization of `clientInfo.name`, so spelling
# drift across releases doesn't silently break iframe-internal tool gating.
# Observed in the wild: `claude.ai`, `claude-ai`, `anthropic-claude-web`,
# `Anthropic/ClaudeAI` — all normalize to contain "claudeai".
#
# ChatGPT is also UI-capable: every MCP-App resource ships Apps SDK widget
# metadata (`openai/widgetDomain` + `openai/widgetCSP`, see `_widget_meta` in
# server.py) alongside the claude.ai iframe metadata, so ChatGPT already
# renders these tools' widgets today — it was just misclassified as no-UI
# here, which meant tool responses fell back to CLI-oriented text instead of
# the UI-appropriate copy. `clientInfo.name` values observed: `openai-mcp`,
# `ChatGPT`, `openai/chatgpt-connectors` → all normalize to contain "openai"
# or "chatgpt".
_UI_CAPABLE_NORMALIZED_SUBSTRINGS = (
    # The one every Anthropic app actually sends.
    # None of the spellings this list was built from
    # — `claude.ai`, `claude-ai`, `Anthropic/ClaudeAI` — has EVER appeared.
    #
    # So "claudeai" matched nothing and every Claude user was classified
    # no-UI: told the post card had not rendered when it had, and routed to
    # the signed-URL flow, which needs a shell they do not have. The picker
    # worked the whole time — it tags its own calls `from_ui_bridge=True` and
    # so bypasses this check — but nothing ever told the model it existed.
    # Two real inline uploads came through that bridge from client "Claude"
    # (2026-08-18, 2026-08-26), which is what proves the iframe renders and
    # its postMessage channel reaches us.
    "claude",
    "claudeweb",  # anthropic-claude-web (historical) → "anthropicclaudeweb"
    "openai",     # openai-mcp, openai/chatgpt-connectors, etc.
    "chatgpt",    # ChatGPT, chatgpt-desktop, etc.
)

# Checked BEFORE the allowlist, because "claude" is now a prefix of a client
# that must not match it. `Claude Code (antwork)` normalizes to
# `claudecodeantwork`; it is a terminal with a shell and no iframe, so the
# signed-URL flow is both available and the better path there. Substring
# matching cannot express "claude but not claude code" on its own.
_NOT_UI_NORMALIZED_SUBSTRINGS = (
    "claudecode",  # Claude Code, claude-code, Claude Code (antwork)
)

# Hosts whose rendered iframe can also CALL BACK into the server — see
# `host_supports_ui_actions()`. Strictly a subset of the list above: it is the
# set of hosts that speak the MCP Apps postMessage protocol our bridge
# implements.
#
# ChatGPT was left out until 2026-10-10 on the belief that it rendered widgets
# through the Apps SDK alone and never answered `ui/initialize`. OpenAI now
# implements the MCP Apps bridge (developers.openai.com/apps-sdk/mcp-apps-in-
# chatgpt), and prd shows ChatGPT iframes calling back: `report_ui_error`
# (app-only, invisible to the model) succeeded from client ChatGPT on
# 2026-08-30, and `upload_media_inline` — which refuses anything without
# `from_ui_bridge` — succeeded on 2026-10-08. If a ChatGPT surface turns out to
# be inert again, remove these two and say which surface in this comment.
_UI_ACTION_CAPABLE_NORMALIZED_SUBSTRINGS = (
    "claude",
    "claudeweb",
    "openai",
    "chatgpt",
)


def _normalize_client_name(raw: str) -> str:
    """Lowercase + drop all non-alphanumerics. Tolerates `.`/`-`/`/`/space drift."""
    return "".join(c for c in raw.lower() if c.isalnum())


def set_client_name(name: str | None) -> None:
    """Stash the client's self-reported name (from MCP `initialize`).

    Called by the request middleware once per request. None means "unknown" —
    `host_supports_ui()` will report False in that case so we never claim a
    panel rendered when we can't verify the host.
    """
    _client_name.set(name)


def get_client_name() -> str | None:
    return _client_name.get()


def _matches(allowed: tuple[str, ...]) -> bool:
    """Substring-match the current client name, minus the explicit exclusions.

    Missing context is False for both callers: we never claim a panel rendered
    on a host we cannot identify.
    """
    raw = _client_name.get()
    if not raw:
        return False
    normalized = _normalize_client_name(raw)
    if not normalized:
        return False
    if any(s in normalized for s in _NOT_UI_NORMALIZED_SUBSTRINGS):
        return False
    return any(s in normalized for s in allowed)


def host_supports_ui() -> bool:
    """True iff the MCP host renders MCP-App iframe resources.

    Claude.ai (the connectors directory client) does. Claude Code, Claude
    Desktop, and most other clients don't — they receive `_meta.ui` fields
    on tool results but ignore them. Tools branching on this should swap any
    "the panel above" text for a working alternative (URL, plaintext
    rendering, etc.).
    """
    return _matches(_UI_CAPABLE_NORMALIZED_SUBSTRINGS)


def host_supports_ui_actions() -> bool:
    """True iff a rendered iframe can call tools back through the bridge.

    Narrower than `host_supports_ui()`, and the distinction is load-bearing.
    Rendering a panel and being able to *press a button in it* are different
    capabilities: a host can paint our iframe without answering the bridge.

    `apps/_shared/ui-bridge.ts` implements exactly one protocol: the MCP Apps
    postMessage JSON-RPC handshake (`ui/initialize` →
    `ui/notifications/initialized`, then `tools/call`). On a host that renders
    the widget some other way, `connect()` never resolves and every
    `callServerTool` sits in the bridge's pre-init queue forever, so a button
    like **Add media** does nothing at all.

    Any instruction to *interact* with a panel must gate on this, not on
    `host_supports_ui()`. Told to press a button that cannot work, a model has
    no way to discover the failure and no path left: on 2026-08-31 a ChatGPT
    user was routed to a button believed inert, ran out of options, and
    deleted the draft. (Prd later showed that day's failure was a 413 on the
    upload, not a dead bridge; see the list above for the evidence.)

    Add a host here only once its iframes are seen calling back in prd.
    """
    return _matches(_UI_ACTION_CAPABLE_NORMALIZED_SUBSTRINGS)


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
    """Best-effort write of defaultWorkspaceId. Logs and swallows errors.

    Used by `resolve_workspace_id` for opportunistic auto-promotion.
    Failure to persist is non-fatal — the per-request tool call still
    succeeds; we just lose the "stick" effect for the next conversation.
    """
    from datetime import datetime, timezone
    try:
        now = datetime.now(tz=timezone.utc)
        get_db().collection("users").document(user_id).set(
            {
                "defaultWorkspaceId": workspace_id,
                "defaultWorkspaceSwitchedAt": now,
                "updatedAt": now,
            },
            merge=True,
        )
    except Exception:
        # error-reporting: log-only — the tool call this runs alongside has
        # already succeeded; losing the write only costs the "stick" effect for
        # the next conversation, which `resolve_workspace_id` recomputes anyway.
        #
        # Now actually logged. The docstring said "logs and swallows" while the
        # body was a bare `pass`, so a user whose default silently never stuck
        # left no trace at all.
        logger.warning(
            "failed to persist defaultWorkspaceId for user %s", user_id, exc_info=False
        )


async def resolve_workspace_id(workspace_id: str | None = None) -> str | None:
    """Resolve workspace ID — accepts ID or name, auto-selects if single workspace.

    Resolution order when *workspace_id* is None:
      1. The user's only workspace (auto-select).
      2. The user's persisted `defaultWorkspaceId`, if it still names a
         workspace they belong to. Lets the agent stop passing
         workspace_id on every call once the user has picked one for the
         account via `set_default_workspace`.
      3. Otherwise None — the caller must surface ambiguity to the user.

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
                # Try partial name match (contains)
                matches = [w for w in workspaces if workspace_id.lower() in w["name"].lower()]
                if len(matches) == 1:
                    resolved = matches[0]["id"]

        if not resolved:
            return None  # No match or ambiguous
    elif len(workspaces) == 1:
        # Single workspace — no need to persist a default; it's auto-selected
        # everywhere already.
        return workspaces[0]["id"]
    else:
        # Multi-workspace user with no explicit choice — fall back to the
        # persisted default. Verify membership in case they were removed.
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
