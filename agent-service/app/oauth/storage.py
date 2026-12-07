"""Firestore storage for OAuth entities: clients, auth codes, refresh tokens."""

from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from google.api_core.exceptions import (
    FailedPrecondition,
    GoogleAPICallError,
    InvalidArgument,
    NotFound,
    RetryError,
)
from google.cloud.firestore_v1 import DELETE_FIELD, SERVER_TIMESTAMP

from app.firestore.client import get_db, reset_db

logger = logging.getLogger(__name__)

# Collections
CLIENTS_COLLECTION = "oauth_clients"
AUTH_REQUESTS_COLLECTION = "oauth_auth_requests"
REFRESH_TOKENS_COLLECTION = "oauth_refresh_tokens"

# TTLs
AUTH_CODE_TTL = timedelta(minutes=10)
REFRESH_TOKEN_TTL = timedelta(days=30)
REFRESH_ROTATION_GRACE = timedelta(seconds=30)  # Grace period for concurrent refresh attempts

# Registration is open (MCP clients register themselves), so a client that never
# finishes a sign-in is just a document someone made. It carries
# `unused_expires_at`, which the first code exchange removes; past it the client
# is unknown, and each registration deletes a few that are past it
# (`delete_unused_clients`). A sign-in started a week after registering
# re-registers, as RFC 7591 clients do for an unknown client_id.
UNUSED_CLIENT_TTL = timedelta(days=7)
UNUSED_CLIENT_SWEEP_LIMIT = 20

# One short retry rides out a transient Firestore gRPC blip. INVALID_ARGUMENT
# (seen once when the `(default)` database id reached the frontend
# percent-encoded) is not covered by the client's default retry policy, so the
# read must retry itself.
_READ_RETRY_ATTEMPTS = 2
_READ_RETRY_DELAY_SECONDS = 0.1

# A sustained fault must file ONE issue, not one per request. The first
# final-attempt failure logs with exc_info (the $exception tier); later failures
# during the same storm log without it (the log tier), so the storm does not
# drown error tracking. A clean read clears the latch, so a fault that recurs
# after recovery reports again.
_read_fault_reported = False


class StorageUnavailable(Exception):
    """A Firestore read failed after retries because the backend was faulty.

    Signals the caller to return a retryable 503, not a hard error. This keeps a
    transient backend blip on the token path from reading as a permanent auth
    failure that pushes a connected client back through consent.
    """


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _get_doc_with_retry(doc_ref: Any) -> Any:
    """Read a document, retrying once on a transient backend fault.

    Raises StorageUnavailable if every attempt hits a backend error.
    """
    global _read_fault_reported
    last_error: Exception | None = None
    for attempt in range(_READ_RETRY_ATTEMPTS):
        try:
            doc = doc_ref.get()
            _read_fault_reported = False  # a clean read clears the fault latch
            return doc
        except (GoogleAPICallError, RetryError) as error:
            last_error = error
            if isinstance(error, InvalidArgument):
                # The process-wide client's routing is poisoned for the life of
                # the container. Drop it so the next request builds a clean one
                # instead of serving failures until the container dies. The
                # passed doc_ref still points at the old client, so this
                # request's own retry cannot recover — it fails to a 503 and the
                # next request is clean.
                reset_db()
            is_final = attempt + 1 >= _READ_RETRY_ATTEMPTS
            if is_final and not _read_fault_reported:
                # First failure of a sustained fault: the caller's request fails
                # and our code cannot say why, so this is the `$exception` tier.
                # The bridge in app/analytics/errors.py turns any `app.*` record
                # carrying exc_info into one with real frames.
                _read_fault_reported = True
                logger.exception(
                    "[oauth] Firestore read failed after %d attempts",
                    _READ_RETRY_ATTEMPTS,
                )
            elif is_final:
                # Same fault, already filed. Keep it in the logs but out of the
                # $exception tier: a bare logger.warning carries no exc_info, so
                # the bridge leaves it alone and the storm cannot drown error
                # tracking.
                logger.warning(
                    "[oauth] Firestore read still failing after %d attempts: %s",
                    _READ_RETRY_ATTEMPTS,
                    error,
                )
            else:
                # A blip we are about to ride out. Per AGENTS.md's tiers a retry
                # that recovers is the log tier, and a bare logger.warning
                # carries no exc_info, so the bridge leaves it alone. Using
                # logger.exception here would file an $exception for every
                # transient fault that then succeeded — reporting in the
                # generous direction, which costs review time and PRs.
                logger.warning(
                    "[oauth] Firestore read failed (attempt %d/%d), retrying: %s",
                    attempt + 1,
                    _READ_RETRY_ATTEMPTS,
                    error,
                )
                time.sleep(_READ_RETRY_DELAY_SECONDS)
    raise StorageUnavailable("Firestore read failed") from last_error


def _as_datetime(value: Any) -> datetime:
    """Coerce a stored expiry/revocation value to an aware datetime.

    Expiries are written as real datetimes so Firestore stores them as
    Timestamps, which is what a native TTL policy requires — a TTL pointed at a
    string field is accepted and then silently never deletes anything.

    Documents written before that change still carry ISO strings, so reads must
    accept both. This can be simplified to a plain cast once no string-valued
    `expires_at` remains (the TTL policy will clear them out on its own).
    """
    if isinstance(value, str):
        parsed = datetime.fromisoformat(value)
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    # Firestore returns DatetimeWithNanoseconds, a datetime subclass.
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


# --- Clients ---

def create_client(
    client_name: str,
    redirect_uris: list[str],
    *,
    logo_uri: str | None = None,
) -> dict[str, Any]:
    """Register a new OAuth client. Returns client_id + metadata.

    `logo_uri` is the RFC 7591 optional field used to render the client's
    brand mark on our consent screen. Caller must have already validated
    it (https only).
    """
    client_id = f"mcp_{secrets.token_urlsafe(24)}"
    doc: dict[str, Any] = {
        "client_name": client_name,
        "redirect_uris": redirect_uris,
        "created_at": SERVER_TIMESTAMP,
        # A Timestamp, so a native TTL policy on this field would act on it too.
        "unused_expires_at": datetime.now(timezone.utc) + UNUSED_CLIENT_TTL,
    }
    if logo_uri:
        doc["logo_uri"] = logo_uri
    get_db().collection(CLIENTS_COLLECTION).document(client_id).set(doc)
    result: dict[str, Any] = {
        "client_id": client_id,
        "client_name": client_name,
        "redirect_uris": redirect_uris,
    }
    if logo_uri:
        result["logo_uri"] = logo_uri
    return result


def _unused_and_expired(data: dict[str, Any], now: datetime) -> bool:
    expires_at = data.get("unused_expires_at")
    return bool(expires_at) and _as_datetime(expires_at) <= now


def get_client(client_id: str) -> dict[str, Any] | None:
    """Look up an OAuth client by ID. None for a registration that went unused past its TTL."""
    doc = get_db().collection(CLIENTS_COLLECTION).document(client_id).get()
    if not doc.exists:
        return None
    data = doc.to_dict() or {}
    if _unused_and_expired(data, datetime.now(timezone.utc)):
        return None
    data["client_id"] = doc.id
    return data


def mark_client_used(client_id: str) -> None:
    """A sign-in completed: the client no longer expires as unused.

    Not swallowed: a client whose mark failed would be forgotten in a week while
    its grant lives on, so the code exchange fails as it would on any other
    failed write and the client signs in again.
    """
    get_db().collection(CLIENTS_COLLECTION).document(client_id).update({
        "unused_expires_at": DELETE_FIELD,
    })


def delete_unused_clients(limit: int = UNUSED_CLIENT_SWEEP_LIMIT) -> int:
    """Delete up to `limit` clients that expired unused. Returns how many.

    Called on each registration, so the clean-up keeps pace with the only thing
    that creates them. A client that somehow made a request is kept.
    """
    now = datetime.now(timezone.utc)
    db = get_db()
    snaps = (
        db.collection(CLIENTS_COLLECTION)
        .where("unused_expires_at", "<=", now)
        .limit(limit)
        .stream()
    )
    batch = db.batch()
    deleted = 0
    for snap in snaps:
        data = snap.to_dict() or {}
        if data.get("last_active_at") or not _unused_and_expired(data, now):
            continue
        batch.delete(snap.reference)
        deleted += 1
    if deleted:
        batch.commit()
    return deleted


def verify_client_secret(client: dict[str, Any], secret: str) -> bool:
    """Does `secret` match a confidential client's stored `client_secret_hash`?

    Only the sha256 is stored (`_hash`), like refresh tokens: the plaintext is
    shown once when the client is registered (an ops script)
    and lives only in the partner's dashboard after that.
    """
    stored = client.get("client_secret_hash")
    if not stored or not secret:
        return False
    return hmac.compare_digest(stored, _hash(secret))


def set_client_info_name(client_id: str, name: str) -> None:
    """Persist the MCP handshake name (`clientInfo.name`) on the client doc.

    Tool logs report the HANDSHAKE name, not the OAuth registration name, and
    the two genuinely differ: a call can carry OAuth name "Claude" with
    handshake name "claude-code". So the handshake name is the thing that has
    to survive.

    It used to live only in a process-wide dict populated by `initialize`. On
    Cloud Run a `tools/call` routed to a different instance found nothing, and
    the host was then treated as unidentified. Observed in prd on 2026-08-31: a file-attach tool logged `client=None`
    while `get_post` six seconds later saw ChatGPT, so two calls in one
    conversation disagreed about which host it was.

    Fire-and-forget, like `update_client_last_active`: a failed write costs a
    cache miss on another pod, which is exactly today's behaviour.
    """
    try:
        get_db().collection(CLIENTS_COLLECTION).document(client_id).update({
            "mcp_client_info_name": name,
        })
    except Exception:
        # error-reporting: log-only — the fallback for a missing value is the
        # behaviour this replaces, so a failure here degrades rather than
        # breaks. `logger.exception` would file an issue per transient blip on
        # a path that already has a correct answer for failure.
        logger.warning("[oauth] failed to persist client info name for client")


def set_client_surface(client_id: str, surface: str) -> None:
    """Persist which app this client is (`client_surface`) for the web app.

    The web app reads it to pick the user's AI by app rather than by OAuth
    registration name, which is "Claude" for claude.ai, the desktop app, mobile
    and Claude Code alike. A separate field from `mcp_client_info_name` on
    purpose: that one is the raw handshake name, and this one must never
    change what a tool returns.

    Fire-and-forget: a failed write leaves the web app on the registration
    name, which is what it used before.
    """
    try:
        get_db().collection(CLIENTS_COLLECTION).document(client_id).update({
            "last_client_surface": surface,
        })
    except Exception:
        # error-reporting: log-only — the fallback is the registration name,
        # and the next pod to see this client retries the write.
        logger.warning("[oauth] failed to persist client surface for client")


def update_client_last_active(client_id: str, user_id: str) -> None:
    """Update last_active_at timestamp and user_id on an OAuth client (fire-and-forget)."""
    try:
        get_db().collection(CLIENTS_COLLECTION).document(client_id).update({
            "last_active_at": SERVER_TIMESTAMP,
            "last_active_user_id": user_id,
        })
    except Exception:
        # Runs on a fire-and-forget daemon thread, so there is no caller to
        # observe a failure. `logger.exception` is what gives it an observer:
        # the bridge in `app/analytics/errors.py` turns it into an issue.
        logger.exception("[oauth] failed to stamp last_active for client")


# --- Authorization Requests (auth codes) ---

# A document in AUTH_REQUESTS_COLLECTION is one of two kinds. A consent request
# is written at /authorize, keyed by an opaque request id the consent page
# carries; it is never redeemable. An authorization code is written only when
# the user approves, keyed by the code, and is the one /oauth/token redeems.
# Documents from before the split carry no `kind` and are codes awaiting consent.
KIND_CONSENT_REQUEST = "consent_request"
KIND_CODE = "code"


def create_auth_request(
    request_id: str,
    client_id: str,
    scope: str,
    code_challenge: str,
    code_challenge_method: str,
    redirect_uri: str,
    state: str,
    locale: str = "en",
) -> datetime:
    """Store an authorization request pending the user's consent.

    No code exists yet: `issue_code_for_request` mints one on approval.
    Returns the moment the request stops being usable, so the consent page can
    tell the user before they click Authorize on a request that is already dead.
    """
    now = datetime.now(timezone.utc)
    expires_at = now + AUTH_CODE_TTL
    get_db().collection(AUTH_REQUESTS_COLLECTION).document(request_id).set({
        "kind": KIND_CONSENT_REQUEST,
        "client_id": client_id,
        "user_id": None,  # Set after consent
        "scope": scope,
        "code_challenge": code_challenge,
        "code_challenge_method": code_challenge_method,
        "redirect_uri": redirect_uri,
        "state": state,
        # The browser's language, for an MCP-first signup's `locale`.
        "locale": locale,
        "created_at": now,
        "expires_at": expires_at,
    })
    return expires_at


def _is_code_shape(code: str | None) -> bool:
    """Whether `code` can be a document id at all.

    Codes are `secrets.token_urlsafe`, so never empty and never containing "/".
    Anything else is a malformed or probing request, and handing it to
    Firestore raised "A document must have an even number of path elements"
    as a 500 and an `$exception` on /oauth/token (prd 2026-10-24). It is a
    refused grant, the same as an unknown code.
    """
    return bool(code) and "/" not in code


def get_auth_request(code: str) -> dict[str, Any] | None:
    """Retrieve and validate an auth request. Returns None if expired or missing."""
    if not _is_code_shape(code):
        return None
    doc = get_db().collection(AUTH_REQUESTS_COLLECTION).document(code).get()
    if not doc.exists:
        return None
    data = doc.to_dict() or {}
    # Check expiry
    expires_at = _as_datetime(data["expires_at"])
    if datetime.now(timezone.utc) > expires_at:
        # Clean up expired code
        get_db().collection(AUTH_REQUESTS_COLLECTION).document(code).delete()
        return None
    return data


def get_consent_request(request_id: str) -> dict[str, Any] | None:
    """A live request still awaiting the user's decision, or None.

    An issued code is not a consent request: holding one gives no way to
    re-run the consent decision.
    """
    data = get_auth_request(request_id)
    if not data or data.get("kind") == KIND_CODE or data.get("user_id"):
        return None
    return data


def delete_consent_request(request_id: str) -> None:
    """Drop a request the user denied."""
    if not _is_code_shape(request_id):
        return
    get_db().collection(AUTH_REQUESTS_COLLECTION).document(request_id).delete()


def issue_code_for_request(request_id: str, user_id: str) -> str | None:
    """Turn an approved consent request into a fresh authorization code.

    The request is deleted under a precondition on the version just read, so
    two approvals of one request cannot both get a code. Returns None when the
    request is gone, expired, or was already used.
    """
    if not _is_code_shape(request_id):
        return None
    db = get_db()
    request_ref = db.collection(AUTH_REQUESTS_COLLECTION).document(request_id)
    snapshot = request_ref.get()
    if not snapshot.exists:
        return None
    data = snapshot.to_dict() or {}
    if data.get("kind") == KIND_CODE or data.get("user_id"):
        return None
    now = datetime.now(timezone.utc)
    if now > _as_datetime(data["expires_at"]):
        request_ref.delete()
        return None
    try:
        request_ref.delete(option=db.write_option(last_update_time=snapshot.update_time))
    except (FailedPrecondition, NotFound):
        # error-reporting: log-only — another approval of the same request won.
        return None

    code = secrets.token_urlsafe(32)
    db.collection(AUTH_REQUESTS_COLLECTION).document(code).set({
        **{key: data.get(key) for key in (
            "client_id", "scope", "code_challenge", "code_challenge_method",
            "redirect_uri", "state", "locale",
        )},
        "kind": KIND_CODE,
        "user_id": user_id,
        "created_at": now,
        "expires_at": now + AUTH_CODE_TTL,
    })
    return code


def consume_auth_request(code: str) -> dict[str, Any] | None:
    """Get and delete an authorization code (single use).

    Returns None if expired, missing, not yet approved, or a consent request
    rather than a code.
    """
    data = get_auth_request(code)
    if not data or not data.get("user_id") or data.get("kind") == KIND_CONSENT_REQUEST:
        return None
    # Delete after consumption (single-use)
    get_db().collection(AUTH_REQUESTS_COLLECTION).document(code).delete()
    return data


# --- Refresh Tokens ---

def store_refresh_token(
    token: str,
    user_id: str,
    client_id: str,
    scope: str,
) -> None:
    """Store a hashed refresh token."""
    now = datetime.now(timezone.utc)
    token_hash = _hash(token)
    get_db().collection(REFRESH_TOKENS_COLLECTION).document(token_hash).set({
        "user_id": user_id,
        "client_id": client_id,
        "scope": scope,
        "created_at": now,
        "expires_at": now + REFRESH_TOKEN_TTL,
    })


def has_live_grant(user_id: str, *, exclude_client_id: str | None = None) -> bool:
    """Whether this user already has a live refresh token for some AI client.

    Used to mark the *first* connection in analytics, which is the activation
    moment worth counting — a user adding a second client is a different event
    from a user connecting at all.

    Caveat inherited from the collection: refresh tokens are live grants only
    (30-day TTL, deleted on expiry or revoke), not a permanent ever-connected
    log. A user who connected months ago and let it lapse reads as first-time
    again. That is the right trade for an activation signal and the wrong one
    for lifetime counts.

    Never raises — this sits on the token-exchange path.
    """
    try:
        query = (
            get_db()
            .collection(REFRESH_TOKENS_COLLECTION)
            .where("user_id", "==", user_id)
            .limit(5)
        )
        for doc in query.stream():
            data = doc.to_dict() or {}
            if exclude_client_id and data.get("client_id") == exclude_client_id:
                continue
            expires_at = data.get("expires_at")
            # `_as_datetime`, not `fromisoformat`: #681 changed these to real
            # Timestamps so a native TTL policy can act on them. Parsing a
            # Timestamp as a string raises, and the except below would swallow
            # it and report every user as first-time.
            if expires_at and _as_datetime(expires_at) < datetime.now(timezone.utc):
                continue
            return True
        return False
    except Exception:
        # Not just missing data — a failure here silently flips `is_first_client`
        # on `ai_client_connected`, so it produces WRONG analytics rather than
        # absent analytics. That is worth an issue.
        logger.exception("[has_live_grant] lookup failed for uid=%s", user_id)
        return False


@dataclass(frozen=True)
class RefreshVerification:
    """The outcome of checking one refresh token.

    `data` is the token metadata when it is good. When it is not, `reason` says
    why and `user_id` / `client_id` name whose grant just died — read off the
    document BEFORE it is deleted, because after the delete there is nothing
    left to attribute the rejection to.

    That attribution is the whole point. A rejected refresh is the moment a
    connected AI silently becomes a disconnected one: the client has no choice
    but to send the user back through the consent screen, and until this existed
    nothing in the data distinguished "their grant broke" from "they ran /mcp
    again". One prd user re-consented six days into a thirty-day refresh TTL on
    2026-08-31 and there was no way to tell which had happened.
    """

    data: dict[str, Any] | None
    reason: str | None = None
    user_id: str | None = None
    client_id: str | None = None
    # Set when a rotated token was accepted because its successor never reached
    # the client: the hash of that undelivered successor, which the rotation
    # that follows retires. See `_successor_undelivered`.
    replaces_successor: str | None = None

    @property
    def ok(self) -> bool:
        return self.data is not None


def verify_refresh_token_detailed(token: str) -> RefreshVerification:
    """Verify a refresh token, and say why when it fails.

    Supports a grace period after rotation: if the token has been rotated
    but is still within REFRESH_ROTATION_GRACE seconds, it remains valid.
    This prevents failures when MCP clients send concurrent refresh requests.

    The three rejection reasons are deliberately distinct, because they have
    different fixes: `unknown_token` is a client holding something we never
    issued or already hard-deleted, `expired` is the 30-day TTL doing its job,
    and `rotated` is a token used past the rotation grace whose successor the
    client already used.

    Past the grace, a rotated token is still accepted while the token it was
    rotated into has never been presented (`_successor_undelivered`): then the
    client never kept the new token, and the old one is the only credential it
    has. Refusing it sends the user back through consent for nothing: a Codex
    client, for one, can present a token minutes after a 200 refresh whose new
    token it never used.
    """
    token_hash = _hash(token)
    doc = _get_doc_with_retry(
        get_db().collection(REFRESH_TOKENS_COLLECTION).document(token_hash)
    )
    if not doc.exists:
        return RefreshVerification(data=None, reason="unknown_token")
    data = doc.to_dict() or {}
    # Captured before either delete below: the document is the only record of
    # whose grant this was.
    owner = {
        "user_id": data.get("user_id"),
        "client_id": data.get("client_id"),
    }
    now = datetime.now(timezone.utc)
    expires_at = _as_datetime(data["expires_at"])
    if now > expires_at:
        get_db().collection(REFRESH_TOKENS_COLLECTION).document(token_hash).delete()
        return RefreshVerification(data=None, reason="expired", **owner)
    # Ended from Antwork's Settings → Connected apps (`DELETE
    # /api/user/mcp-clients/[clientId]`): every token of the grant carries it,
    # and none gets the rotation grace below, because the user asked for the
    # connection to stop now, not for a concurrent refresh to finish.
    if data.get("disconnected_at"):
        return RefreshVerification(data=None, reason="disconnected", **owner)
    # Check if token was soft-revoked (rotated) but still within grace period
    revoked_at = data.get("revoked_at")
    if revoked_at:
        revoked_time = _as_datetime(revoked_at)
        if now <= revoked_time + REFRESH_ROTATION_GRACE:
            logger.info("[OAuth] Refresh token reused within grace period (rotated %s ago)", now - revoked_time)
            return RefreshVerification(data=data)
        successor = data.get("rotated_to")
        if successor and _successor_undelivered(successor):
            logger.info(
                "[OAuth] Rotated refresh token reused %s after rotation; its successor was never used, so it is accepted",
                now - revoked_time,
            )
            return RefreshVerification(data=data, replaces_successor=successor)
        get_db().collection(REFRESH_TOKENS_COLLECTION).document(token_hash).delete()
        return RefreshVerification(data=None, reason="rotated", **owner)
    return RefreshVerification(data=data)


def _successor_undelivered(successor_hash: str) -> bool:
    """Whether the token a refresh rotated into has never been used.

    A successor that was ever presented carries `revoked_at` (presenting it
    rotates it), and one that is gone was rejected or expired. A live, unrotated
    successor means the client that refreshed never kept it: a dropped response,
    or a client that refreshes in memory and never writes the new token back
    (Codex, openai/codex#40267, #45944). The old token is then the client's only
    credential, and refusing it forces a reconnect for nothing.

    The same rule as Cloudflare's workers-oauth-provider: the previous refresh
    token stays valid until the new one is first used. Reuse detection still
    holds once the successor has been used, which is the point where two
    parties provably hold the grant.
    """
    doc = _get_doc_with_retry(
        get_db().collection(REFRESH_TOKENS_COLLECTION).document(successor_hash)
    )
    if not doc.exists:
        return False
    data = doc.to_dict() or {}
    if data.get("revoked_at"):
        return False
    return _as_datetime(data["expires_at"]) > datetime.now(timezone.utc)


def rotate_refresh_token(
    old_token: str, new_token: str, *, replaces_successor: str | None = None
) -> None:
    """Record that `old_token` was rotated into `new_token`.

    Sets `revoked_at` the first time only, so the grace window keeps counting
    from the original rotation, and points `rotated_to` at the new token so a
    later reuse of the old one can tell whether the new one ever arrived.

    `replaces_successor` is the undelivered token a reuse just superseded. It is
    deleted, but only while still unused, so a successor that got used in the
    meantime is left alone.
    """
    doc_ref = get_db().collection(REFRESH_TOKENS_COLLECTION).document(_hash(old_token))
    doc = doc_ref.get()
    if not doc.exists:
        return
    data = doc.to_dict() or {}
    update: dict[str, Any] = {"rotated_to": _hash(new_token)}
    if not data.get("revoked_at"):
        update["revoked_at"] = datetime.now(timezone.utc)
    doc_ref.update(update)

    if replaces_successor:
        try:
            succ_ref = get_db().collection(REFRESH_TOKENS_COLLECTION).document(replaces_successor)
            succ = succ_ref.get()
            if succ.exists and not (succ.to_dict() or {}).get("revoked_at"):
                succ_ref.delete()
        except Exception:
            # error-reporting: log-only — an orphaned unused token expires on its
            # own in 30 days; the refresh the client is waiting on succeeded.
            logger.warning("[OAuth] Could not retire superseded refresh token", exc_info=True)


def verify_refresh_token(token: str) -> dict[str, Any] | None:
    """Verify a refresh token. Returns metadata or None.

    The plain form, kept for callers that only need the verdict.
    `verify_refresh_token_detailed` is the one to use when the rejection itself
    is worth recording.
    """
    return verify_refresh_token_detailed(token).data


@dataclass(frozen=True)
class RevokedGrant:
    """Who owned the grant a revoke just ended.

    Same reason `RefreshVerification` carries an owner: the identity is read off
    the token document, and the caller that wants to count the disconnect has
    nowhere else to get it. `already_revoked` marks the idempotent no-op —
    Claude.ai sends two /revoke calls per disconnect, and a repeat of one that
    already carries `revoked_at` is not a second disconnect to count.
    """

    user_id: str | None = None
    client_id: str | None = None
    already_revoked: bool = False


def revoke_refresh_token(
    token: str, *, disconnect_client: bool = False
) -> RevokedGrant | None:
    """Soft-revoke a refresh token by marking it with a revoked_at timestamp.

    The token remains valid for REFRESH_ROTATION_GRACE seconds to handle
    concurrent refresh attempts from MCP clients.

    When `disconnect_client=True`, also clears `last_active_user_id` on the
    associated oauth_client doc so the client stops appearing in the user's
    connected-AI list (and the AI-gate kicks back in). Pass this from explicit
    /oauth/revoke (user-initiated disconnect) but NOT from rotation in
    /oauth/token, where the client is still connected.

    Returns the grant's owner, or None for a token we hold no document for.
    Both are falsy/truthy the way the old bool was, so `if revoke_...` still
    reads as "did this token exist".
    """
    return _revoke_refresh_token_hash(_hash(token), disconnect_client=disconnect_client)


def _revoke_refresh_token_hash(
    token_hash: str, *, disconnect_client: bool = False
) -> RevokedGrant | None:
    _grant_cache.pop(token_hash, None)
    doc_ref = get_db().collection(REFRESH_TOKENS_COLLECTION).document(token_hash)
    doc = doc_ref.get()
    if not doc.exists:
        return None
    data = doc.to_dict() or {}
    user_id = data.get("user_id")
    client_id = data.get("client_id")
    if data.get("revoked_at"):
        # Already revoked, skip the update. A deliberate disconnect still drops
        # `rotated_to`, so this token cannot be revived as the predecessor of an
        # unused successor (`_successor_undelivered`).
        if disconnect_client and data.get("rotated_to"):
            doc_ref.update({"rotated_to": DELETE_FIELD})
        return RevokedGrant(user_id=user_id, client_id=client_id, already_revoked=True)
    doc_ref.update({"revoked_at": datetime.now(timezone.utc)})

    if disconnect_client:
        if client_id and user_id:
            try:
                client_ref = get_db().collection(CLIENTS_COLLECTION).document(client_id)
                client_doc = client_ref.get()
                if client_doc.exists:
                    current = client_doc.to_dict() or {}
                    # Guard against clearing another user's active claim on
                    # the same client_id. In practice MCP OAuth clients are
                    # per-user (Claude.ai registers fresh per install), but
                    # the check is cheap and prevents cross-user mishaps.
                    if current.get("last_active_user_id") == user_id:
                        client_ref.update({"last_active_user_id": DELETE_FIELD})
            except Exception:
                logger.exception("[OAuth] Failed to clear last_active_user_id on client disconnect")

    return RevokedGrant(user_id=user_id, client_id=client_id)


# --- Access-token grants ---


def grant_id(refresh_token: str) -> str:
    """The grant an access token names: the id of the refresh token issued with it."""
    return _hash(refresh_token)

# How far `_live_head` follows `rotated_to`. A client rotates once an hour or
# so, so the token an access token names is at most a hop or two behind the
# head. A longer chain is refused: the client's 401 makes it refresh, and the
# new access token names the head.
_GRANT_MAX_HOPS = 8

# A live answer is reused this long per grant, so a busy client costs one read
# every few seconds. A revocation reaches every instance within this window.
GRANT_CACHE_SECONDS = 5.0
_grant_cache: dict[str, float] = {}


def _live_head(token_hash: str) -> str | None:
    """The live refresh token a grant has rotated into, or None if it is dead.

    `token_hash` is the refresh token an access token was issued with. Rotation
    marks it `revoked_at` and points `rotated_to` at its successor, so the grant
    is the chain from it: live while it ends at an unexpired token that was
    never revoked. A /revoke marks the head without a successor, a deliberate
    disconnect of an older link drops its `rotated_to`, reuse detection and
    account deletion delete documents: each one ends the chain.
    """
    current: str | None = token_hash
    now = datetime.now(timezone.utc)
    for _ in range(_GRANT_MAX_HOPS):
        if not current or "/" in current:
            return None
        doc = _get_doc_with_retry(get_db().collection(REFRESH_TOKENS_COLLECTION).document(current))
        if not doc.exists:
            return None
        data = doc.to_dict() or {}
        if _as_datetime(data["expires_at"]) <= now:
            return None
        if not data.get("revoked_at"):
            return current
        current = data.get("rotated_to")
    return None


def grant_is_live(token_hash: str) -> bool:
    """Whether the grant an access token names can still refresh.

    Checked on every request an access token makes, which is what keeps
    revocation immediate while access tokens live an hour. Fails open when
    Firestore is down (`_get_doc_with_retry` has already reported it): a
    backend blip must not sign every connected client out, and the refresh path
    still refuses a dead grant.
    """
    now = time.monotonic()
    cached = _grant_cache.get(token_hash)
    if cached is not None and cached > now:
        return True
    try:
        live = _live_head(token_hash) is not None
    except StorageUnavailable:
        # error-reporting: log-only — `_get_doc_with_retry` already reported the
        # fault; failing open is deliberate (see the docstring).
        return True
    if live:
        if len(_grant_cache) > 10_000:
            _grant_cache.clear()
        _grant_cache[token_hash] = now + GRANT_CACHE_SECONDS
    else:
        _grant_cache.pop(token_hash, None)
    return live


def revoke_grant(token_hash: str) -> RevokedGrant | None:
    """Revoke the grant an access token names: RFC 7009 /revoke of an access token.

    Marks the grant's live refresh token revoked, as a /revoke of that refresh
    token would, so the access token and every other token of the grant stop.
    None when the grant is already dead.
    """
    _grant_cache.pop(token_hash, None)
    head = _live_head(token_hash)
    if head is None:
        return None
    _grant_cache.pop(head, None)
    return _revoke_refresh_token_hash(head, disconnect_client=True)
