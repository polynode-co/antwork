"""One policy for an API key, whichever door it comes in by.

A REST call (`/api/v1/*`) with an `ak_` key passes `authenticateApiV1`: the
owner's subscription is checked (`verifySubscriptionAccess`) and the call is
counted into `api_usage`, against the daily ceiling. The same key on `/mcp`
used to get only the per-instance limiter in `app/main.py`: no subscription
check and no count, so one key had two budgets and a lapsed card closed one
door and not the other.

The policy is not reimplemented here. Next.js owns it, behind
`POST /api/internal/api-keys/{keyId}/usage` (OIDC, like every internal route),
which runs the same two checks the REST path runs and counts the calls. This
module only keeps the round trips rare:

  - the verdict is cached per key for `_VERDICT_TTL_SECONDS`;
  - calls admitted while it is cached are counted locally, and the next
    refresh sends them as one `calls` increment, so `api_usage` stays a count
    of calls, not of refreshes;
  - a refused verdict (no subscription, daily ceiling reached) is cached the
    same way and counts nothing, as on REST: a refused call did no work.

Fail open. If Next.js cannot be asked (deploy order, an outage), the call goes
through and its count is carried to the next refresh: a fair-use ceiling and a
billing check that cannot run must not take every headless integration down.
The 600/min limiter in `app/main.py` stays in front of all of this.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field
from typing import Any

from app.mcp import nextjs_client

logger = logging.getLogger(__name__)

_VERDICT_TTL_SECONDS = 30.0
_MAX_ENTRIES = 5_000


@dataclass
class _Entry:
    expires_at: float
    # None while admitted; otherwise the refusal to repeat until it expires.
    refusal: dict[str, Any] | None = None
    # Calls admitted since the last report, sent with the next refresh.
    pending: int = 0
    lock: threading.Lock = field(default_factory=threading.Lock)


_entries: dict[str, _Entry] = {}
_entries_lock = threading.Lock()


def clear_api_key_policy_cache() -> None:
    """Test seam."""
    with _entries_lock:
        _entries.clear()


def _entry(key_id: str) -> _Entry:
    with _entries_lock:
        entry = _entries.get(key_id)
        if entry is None:
            if len(_entries) >= _MAX_ENTRIES:
                _entries.clear()
            entry = _Entry(expires_at=0.0)
            _entries[key_id] = entry
        return entry


def admit(key_id: str, owner_id: str) -> dict[str, Any] | None:
    """None to let the call through; otherwise `{"code", "message", "retryAfter"}`.

    Blocking on a refresh (one HTTP round trip): call it with
    `asyncio.to_thread` from async code.
    """
    entry = _entry(key_id)
    now = time.monotonic()
    with entry.lock:
        if entry.expires_at > now:
            if entry.refusal is not None:
                return entry.refusal
            entry.pending += 1
            return None
        # Stale: this call refreshes. Everything admitted since the last report
        # plus this call goes in one increment. The entry is extended first, so
        # calls arriving during the round trip are admitted and counted rather
        # than each starting a refresh of their own.
        calls = entry.pending + 1
        entry.pending = 0
        entry.expires_at = now + _VERDICT_TTL_SECONDS

    try:
        verdict = nextjs_client.record_api_key_usage(key_id, owner_id, calls)
    except Exception as exc:
        # error-reporting: log-only — the policy endpoint could not be asked.
        # Failing open is deliberate (module docstring); the calls are carried
        # to the next refresh so the count catches up.
        logger.warning("[mcp] api-key usage report failed: %s", type(exc).__name__)
        with entry.lock:
            entry.pending += calls
            entry.refusal = None
        return None

    refusal: dict[str, Any] | None = None
    if not verdict.get("allowed", True):
        code = str(verdict.get("code") or "subscription_inactive")
        retry_after = float(verdict.get("retryAfterSeconds") or _VERDICT_TTL_SECONDS)
        refusal = {"code": code, "message": str(verdict.get("message") or ""), "retryAfter": retry_after}
    with entry.lock:
        entry.refusal = refusal
        if refusal is not None:
            # Nothing was counted for a refused verdict, on either side.
            entry.pending = 0
            if refusal["code"] == "rate_limit_daily":
                entry.expires_at = time.monotonic() + min(_VERDICT_TTL_SECONDS, refusal["retryAfter"])
    return refusal
