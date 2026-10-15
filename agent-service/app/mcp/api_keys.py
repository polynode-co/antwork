"""API keys as MCP credentials, for clients that cannot open a browser.

Every other MCP credential is an OAuth access token, bound to a user who
approved it on a consent screen. That flow needs a browser, and the clients
that run headless do not have one: Claude Code driven by the Agent SDK, CI jobs,
`codex exec`. Such a client does OAuth discovery, gets a 401 on `POST /mcp`,
and has nothing it can do next.

So `/mcp` also accepts the REST API's own keys (`ak_<keyId>_<secret>`, minted in
Settings > Developer by `src/lib/api-keys/mint.ts`) as a Bearer token. Every
MCP client already supports a static Authorization header, so nothing on the
client side changes. Device authorization (RFC 8628) was the alternative. It
needs client support no MCP client ships, so it would not have helped any of
the clients above.

What this keeps identical to the REST path (`src/lib/api-keys/verify.ts`), so
one key behaves the same on both:
  - only sha256(secret) is stored; the compare is constant time;
  - a revoked key, or a key whose owner is disabled or deleted, is refused;
  - scopes are the same vocabulary (`read` / `write` / `publish` / `media`) and
    `require_scope()` enforces them per tool exactly as for OAuth tokens;
  - a 60-second per-instance cache, so a busy key is not a Firestore read per
    request. The same trade the REST path documents: a revoked key can keep
    working for up to a minute on an instance that already has it hot.

The token itself is never logged and never reaches analytics. Only `keyId`, the
public half, is used anywhere, and only as an identifier.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from app.firestore.client import get_db, get_firebase_user

logger = logging.getLogger(__name__)

API_KEYS_COLLECTION = "api_keys"

# Same pattern as `API_KEY_PATTERN` in src/lib/api-keys/types.ts. The keyId is
# fixed-width hex, which is what makes the split unambiguous when the base64url
# secret contains `_` of its own.
_API_KEY_PATTERN = re.compile(r"^ak_([0-9a-f]{16})_([A-Za-z0-9_-]{43})$")

_VALID_SCOPES = frozenset({"read", "write", "publish", "media"})

# Prefix for the synthetic client id an API-key session carries through the
# middleware. It is never an `oauth_clients` document, and code that writes to
# that collection must check `is_api_key_client()` first.
API_KEY_CLIENT_PREFIX = "apikey:"

API_KEY_CLIENT_NAME = "API key"

_CACHE_TTL_SECONDS = 60.0
_MAX_CACHE_ENTRIES = 5_000
_USAGE_WRITE_INTERVAL_SECONDS = 60 * 60


@dataclass
class _CacheEntry:
    expires_at: float
    # None caches a negative answer: unknown, revoked, or disabled owner.
    record: dict[str, Any] | None
    usage_written_at: float = 0.0


_cache: dict[str, _CacheEntry] = {}
_lock = threading.Lock()


def clear_api_key_cache() -> None:
    """Test seam."""
    with _lock:
        _cache.clear()


def looks_like_api_key(token: str) -> bool:
    """Cheap shape check, so OAuth JWTs never pay for a Firestore read."""
    return token.startswith("ak_")


def is_api_key_client(client_id: str | None) -> bool:
    return bool(client_id) and client_id.startswith(API_KEY_CLIENT_PREFIX)


def _hash_secret(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def _digests_match(a: str, b: str) -> bool:
    # `compare_digest` is constant time for equal-length str. A stored hash
    # that is empty or truncated must be a refusal, not an exception.
    if not a or not b or len(a) != len(b):
        return False
    return hmac.compare_digest(a, b)


def _owner_disabled(owner_id: str) -> bool:
    """Disabled or deleted in Firebase Auth. Fails open on an Auth outage.

    Same policy as the REST path and the OAuth refresh path: refusing every key
    during an outage would take every headless integration down for something
    that is not the caller's fault.
    """
    if not owner_id:
        return True
    from firebase_admin import auth as firebase_auth

    try:
        return bool(get_firebase_user(owner_id).disabled)
    except firebase_auth.UserNotFoundError:
        # error-reporting: log-only — a deleted owner is an answer, not a fault.
        return True
    except Exception as exc:
        # error-reporting: log-only — transient Auth lookup; failing open is deliberate.
        logger.warning("[mcp] api-key owner disabled-check failed: %s", type(exc).__name__)
        return False


def _remember(key_id: str, record: dict[str, Any] | None) -> _CacheEntry:
    with _lock:
        if len(_cache) >= _MAX_CACHE_ENTRIES:
            _cache.clear()
        entry = _CacheEntry(expires_at=time.monotonic() + _CACHE_TTL_SECONDS, record=record)
        _cache[key_id] = entry
        return entry


def _spawn(fn) -> None:
    """Fire-and-forget on a daemon thread. A seam, so tests run it inline."""
    threading.Thread(target=fn, daemon=True).start()


def _record_usage(key_id: str, entry: _CacheEntry) -> None:
    """Best-effort `lastUsedAt`, at most once an hour per key per instance."""
    now = time.monotonic()
    if entry.usage_written_at and now - entry.usage_written_at < _USAGE_WRITE_INTERVAL_SECONDS:
        return
    entry.usage_written_at = now

    def _write() -> None:
        try:
            get_db().collection(API_KEYS_COLLECTION).document(key_id).update(
                {"lastUsedAt": datetime.now(timezone.utc)}
            )
        except Exception:
            # error-reporting: log-only — a "last used" column nobody decides
            # anything from; failing or filing over it would be strictly worse.
            logger.warning("[mcp] api-key lastUsedAt write failed")

    _spawn(_write)


def _principal(key_id: str, record: dict[str, Any]) -> dict[str, Any]:
    return {
        "userId": record["ownerId"],
        "scopes": list(record["scopes"]),
        "clientId": f"{API_KEY_CLIENT_PREFIX}{key_id}",
        "authMethod": "api_key",
        "keyId": key_id,
    }


def verify_api_key(token: str) -> dict[str, Any] | None:
    """Verify an `ak_…` Bearer token. Same return shape as `verify_oauth_token`.

    Blocking (one Firestore read and one Auth lookup on a cache miss): call it
    with `asyncio.to_thread` from async code.
    """
    match = _API_KEY_PATTERN.match((token or "").strip())
    if not match:
        return None
    key_id, secret = match.group(1), match.group(2)
    presented = _hash_secret(secret)

    with _lock:
        cached = _cache.get(key_id)
    if cached and cached.expires_at > time.monotonic():
        if cached.record is None:
            return None
        # The secret is checked on every call. The cache holds the record, not
        # the decision, or a valid key id with a wrong secret would pass.
        if not _digests_match(presented, cached.record["hash"]):
            return None
        _record_usage(key_id, cached)
        return _principal(key_id, cached.record)

    snap = get_db().collection(API_KEYS_COLLECTION).document(key_id).get()
    if not snap.exists:
        _remember(key_id, None)
        return None

    data = snap.to_dict() or {}
    stored_hash = str(data.get("hash") or "")
    if not _digests_match(presented, stored_hash):
        # Not cached as negative: the id is real, and caching it would let one
        # wrong guess lock the legitimate holder out for a minute.
        return None

    if data.get("revokedAt"):
        _remember(key_id, None)
        return None

    owner_id = str(data.get("ownerId") or "")
    if _owner_disabled(owner_id):
        _remember(key_id, None)
        return None

    scopes = [s for s in (data.get("scopes") or []) if s in _VALID_SCOPES]
    record = {"ownerId": owner_id, "scopes": scopes, "hash": stored_hash}
    _record_usage(key_id, _remember(key_id, record))
    return _principal(key_id, record)
