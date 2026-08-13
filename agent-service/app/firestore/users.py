"""User profile Firestore operations."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from firebase_admin import auth as firebase_auth

from .client import get_db, get_firebase_user

logger = logging.getLogger(__name__)


def _profile_updates_from_auth(user: firebase_auth.UserRecord) -> dict[str, Any]:
    """Build the profile fields recoverable from a Firebase Auth record."""
    updates: dict[str, Any] = {"uid": user.uid}
    if user.email:
        updates["email"] = user.email
    if user.display_name:
        updates["displayName"] = user.display_name
    if user.photo_url:
        updates["photoURL"] = user.photo_url
    created_ms = getattr(user.user_metadata, "creation_timestamp", None)
    if created_ms:
        updates["createdAt"] = datetime.fromtimestamp(created_ms / 1000, tz=timezone.utc)
    return updates


def ensure_user_profile(user_id: str) -> str:
    """Backfill a user doc's email/profile from Firebase Auth when missing.

    A Firestore `users/{uid}` doc can be born without profile fields when an
    agent-service merge-write (e.g. persisting a default workspace) creates it
    before the web app's `createUserProfile` ever runs. This recovers the email
    (plus displayName/createdAt) from Firebase Auth — the source of truth.

    No-op when the doc already has an email. Best-effort: never raises, so it
    can sit on the hot OAuth token-exchange path. Returns a short status code
    for logging/aggregation: ``has_email`` | ``backfilled`` | ``auth_no_email``
    | ``no_auth_user`` | ``error``.
    """
    try:
        doc_ref = get_db().collection("users").document(user_id)
        snap = doc_ref.get()
        if snap.exists and (snap.to_dict() or {}).get("email"):
            return "has_email"

        try:
            user = get_firebase_user(user_id)
        except firebase_auth.UserNotFoundError:
            # error-reporting: log-only — an orphaned user doc whose Auth user
            # was deleted. A real outcome the caller branches on, not a defect.
            logger.warning("[ensure_user_profile] no Firebase Auth user for uid=%s", user_id)
            return "no_auth_user"

        updates = _profile_updates_from_auth(user)
        if "email" not in updates:
            # Auth itself has no email (e.g. GitHub with a hidden email) — can't recover.
            logger.warning("[ensure_user_profile] Auth user uid=%s has no email", user_id)
            return "auth_no_email"

        updates["updatedAt"] = datetime.now(tz=timezone.utc)
        doc_ref.set(updates, merge=True)
        logger.info("[ensure_user_profile] backfilled profile for uid=%s", user_id)
        return "backfilled"
    except Exception as e:  # non-fatal: must never break the caller
        # Reported. This is the write that stops MCP-first signups leaving
        # emailless skeleton `users` docs, and when it fails the account looks
        # created while carrying no profile — the exact shape of the
        # skeleton-doc bug. `logger.exception`, not `logger.error`: only a
        # record carrying `exc_info` reaches the bridge.
        logger.exception("[ensure_user_profile] failed for uid=%s: %s", user_id, e)
        return "error"
