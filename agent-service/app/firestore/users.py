"""User profile Firestore operations."""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from typing import Any

from firebase_admin import auth as firebase_auth
from google.cloud import firestore

from .client import get_db, get_firebase_user

logger = logging.getLogger(__name__)

# Mirrors `normalizeAuthMethod` in `src/lib/auth-method.ts`. Kept as a literal
# mirror rather than shared, for the same reason `events.py` mirrors
# `events.ts`: the two halves write into one PostHog project, and a `method`
# label that drifts between them splits a funnel instead of failing.
#
# `password` maps to `email` because that is the provider Firebase attaches to
# an email-link (magic link) sign-in. Email/password itself was removed in the
# passwordless pivot, so the value now means magic link and nothing else.
_AUTH_METHODS = {
    "google.com": "google",
    "password": "email",
    "emailLink": "email",
    "github.com": "github",
}


def normalize_auth_method(provider_id: str | None) -> str:
    """Collapse a Firebase ``providerId`` onto the funnel's ``method`` vocabulary."""
    if not provider_id:
        return "unknown"
    return _AUTH_METHODS.get(provider_id, provider_id)


def auth_method_for(user: firebase_auth.UserRecord) -> tuple[str, str]:
    """``(method, provider_id)`` for an Auth record, both normalized and raw."""
    providers = getattr(user, "provider_data", None) or []
    provider_id = getattr(providers[0], "provider_id", None) if providers else None
    return normalize_auth_method(provider_id), provider_id or "unknown"


AI_CLIENT_MEDIUM = "ai_client"


def ai_client_source(client_name: str | None) -> str | None:
    """The AI client as a stable source label: "Claude Code" → ``claude_code``.

    The same rule as ``aiClientSource`` in ``src/lib/acquisition.ts``, so one
    breakdown covers accounts created by either half.
    """
    if not isinstance(client_name, str):
        return None
    slug = re.sub(r"[^a-z0-9]+", "_", client_name.lower()).strip("_")[:40].rstrip("_")
    return slug or None


def ai_client_acquisition(client_name: str | None, locale: str) -> dict[str, str]:
    """``users/{uid}.acquisition`` for an account an AI client created (#3289).

    No browser was involved, so the channel is the AI client itself, from its
    OAuth registration. The web half is ``buildAcquisition`` in
    ``src/lib/acquisition.ts``.
    """
    return {
        "source": ai_client_source(client_name) or "unknown_ai_client",
        "medium": AI_CLIENT_MEDIUM,
        "locale": locale,
    }


def acquisition_person_properties(acquisition: dict[str, str]) -> dict[str, dict[str, str]]:
    """``acquisition_*`` (first touch, set once) and ``acquisition_last_*`` (set)."""
    touch = {k: v for k, v in acquisition.items() if k not in ("locale", "last_touch", "captured_at")}
    first = {f"acquisition_{k}": v for k, v in touch.items()}
    first["acquisition_locale"] = acquisition.get("locale", "en")
    last = {f"acquisition_last_{k}": v for k, v in touch.items()}
    return {"event": {**first, **last}, "set_once": first, "set": last}


def claim_signup_event(user_id: str, acquisition: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """Claim the right to emit ``sign_up`` for this account, exactly once ever.

    Returns the profile fields the event needs on a successful claim, or ``None``
    when the event has already been sent (by either surface) or the document is
    gone. Never raises: a failed claim must not break token issuance.

    The latch is ``users/{uid}.signupEventCapturedAt``, a field nothing else
    writes. The web half claims the same field from
    ``src/lib/signup-event.ts``, which is what makes two emitters for one event
    safe — see the note on ``SIGN_UP`` in ``app/analytics/events.py``.
    """
    try:
        db = get_db()
        doc_ref = db.collection("users").document(user_id)
        transaction = db.transaction()

        @firestore.transactional
        def _claim(tx, ref):
            snap = ref.get(transaction=tx)
            if not snap.exists:
                return None
            data = snap.to_dict() or {}
            if data.get("signupEventCapturedAt"):
                return None
            updates: dict[str, Any] = {"signupEventCapturedAt": firestore.SERVER_TIMESTAMP}
            # Written once, with the claim, so first touch is never overwritten.
            if acquisition and not data.get("acquisition"):
                updates["acquisition"] = {**acquisition, "captured_at": firestore.SERVER_TIMESTAMP}
            tx.update(ref, updates)
            return {
                "email": data.get("email"),
                "displayName": data.get("displayName"),
            }

        return _claim(transaction, doc_ref)
    except Exception as e:
        # error-reporting: log-only — losing one signup event is a worse trade
        # than failing an OAuth token exchange, and reporting a failure in the
        # analytics path needs the analytics path.
        logger.warning("[claim_signup_event] failed for uid=%s: %s", user_id, e)
        return None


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


def get_user_identity(user_id: str) -> dict[str, Any]:
    """Email and display name for a user, from the Firestore user doc.

    Used to put an identity on the PostHog person for users who never touch the
    web app. The browser is normally what sets this (`auth-context.tsx` calls
    `identify(uid, {email, displayName})`), so a user who only ever connects an
    AI client had a person record keyed by a bare Firebase UID and nothing else.

    Reads the doc rather than Auth because `ensure_user_profile` runs first on
    the same request and has already reconciled it against Auth, so this costs
    one Firestore read instead of a second Auth round-trip.

    Best-effort: returns ``{}`` rather than raising, since a missing analytics
    label must never cost a user their connection.
    """
    try:
        snap = get_db().collection("users").document(user_id).get()
        if not snap.exists:
            return {}
        data = snap.to_dict() or {}
        identity: dict[str, Any] = {}
        # Only non-empty values. Sending "" would blank a good value the
        # browser had already set on the person.
        if data.get("email"):
            identity["email"] = data["email"]
        if data.get("displayName"):
            identity["name"] = data["displayName"]
        # Which language to write to this person in. The lifecycle welcome email
        # branches on it, so it has to be right for exactly the population that
        # reaches PostHog through here: users who never open the web app and so
        # never run the browser identify that would otherwise set it.
        #
        # Only when the user actually chose one. Defaulting to "en" here would
        # overwrite a Spanish preference the browser had already set, every time
        # this user connected an AI client.
        if data.get("preferredLocale") in ("en", "es"):
            identity["locale"] = data["preferredLocale"]
        return identity
    except Exception:
        # error-reporting: log-only — degrades a person property, nothing else.
        logger.warning("[get_user_identity] lookup failed for uid=%s", user_id)
        return {}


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
