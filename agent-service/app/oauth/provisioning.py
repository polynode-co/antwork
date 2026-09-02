"""First-run provisioning for an account that arrived through OAuth."""

from __future__ import annotations

import logging

from app.mcp import nextjs_client

logger = logging.getLogger(__name__)


def ensure_default_workspace(user_id: str) -> str:
    """Give an account its first workspace when it has none.

    An MCP-first user — one who signs up at the OAuth consent screen and never
    opens the web app — used to arrive in their AI client with no workspace at
    all, because provisioning only ever happened in the browser
    (`/workspace/new`). Every workspace-scoped tool then answered
    `NO_WORKSPACE_YET_MSG`, so the account was connected and inert: nothing to
    post to, nothing to connect an account to, and no screen in between. Prd
    signup 2026-09-01 is the shape of it — consent, connect, zero tool calls,
    never seen again.

    The idempotence lives in the app, not here: `provision: true` returns the
    workspace the account already owns rather than making a second one. There
    is no invite feature, so owning none and belonging to none are the same
    question, and asking it in the one place that also answers it removes the
    race between this call and `/workspace/new` doing the same thing.

    Best-effort: never raises, so it can sit on the OAuth token-exchange path.
    Returns a short status code for logging/aggregation: ``has_workspace`` |
    ``created`` | ``error``.
    """
    try:
        result = nextjs_client.create_workspace(user_id, provision=True)
    except Exception as e:  # non-fatal: must never break token issuance
        # Reported. When this fails the user connects successfully and lands in
        # the exact dead end it exists to prevent, and nothing else in the
        # request notices. `logger.exception`, not `logger.error`: only a record
        # carrying `exc_info` reaches the bridge in `app/analytics/errors.py`.
        logger.exception("[ensure_default_workspace] failed for uid=%s: %s", user_id, e)
        return "error"

    if result.get("adopted"):
        return "has_workspace"
    logger.info(
        "[ensure_default_workspace] provisioned %s for uid=%s",
        result.get("workspaceId"),
        user_id,
    )
    return "created"
