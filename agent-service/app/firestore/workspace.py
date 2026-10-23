"""Workspace Firestore operations."""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from .client import get_db

logger = logging.getLogger(__name__)


# `create_workspace` used to live here. It wrote the workspace document
# directly, alongside a second implementation in `src/app/api/workspaces` that
# wrote a slightly different one — same fields today, nothing keeping them the
# same tomorrow. Creation now goes through
# `POST /api/internal/user/{uid}/workspace`, which shares
# `lib/workspace-provisioning.ts` with the browser's route. See
# `ensure_default_workspace` in `app/oauth/provisioning.py`.


def bump_connections_modified_at(workspace_id: str) -> None:
    """Set `connectionsModifiedAt` to now on a workspace doc.

    Call from any code path that creates, updates, or soft-deletes a social
    account on the workspace. MCP tools surface this timestamp in their
    responses so the LLM can detect that connection state changed between
    turns (without remembering which accounts existed before).
    """
    db = get_db()
    db.collection("workspaces").document(workspace_id).update(
        {"connectionsModifiedAt": datetime.now(tz=timezone.utc)}
    )


def get_connections_modified_at(workspace_id: str) -> int | None:
    """Return `connectionsModifiedAt` as an epoch-seconds int, or None.

    Reads the workspace doc directly (no cache) since callers use this as a
    freshness signal for the LLM's social-connection view.
    """
    doc = get_db().collection("workspaces").document(workspace_id).get()
    if not doc.exists:
        return None
    ts = (doc.to_dict() or {}).get("connectionsModifiedAt")
    if ts is None:
        return None
    try:
        return int(ts.timestamp())
    except Exception:
        # error-reporting: log-only — callers treat a None here as "no cache
        # hint available" and re-read, so a malformed timestamp costs a round
        # trip and nothing else.
        return None


