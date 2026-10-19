"""Free/Pro plan access, the Python twin of `src/lib/billing/entitlements.ts`.

Only what the MCP service needs: whether a user has Pro limits right now (a
paid Pro subscription or the no-card trial). The Next.js app owns every other
billing decision. Legacy and per-account users never carry these fields, so
asking about anyone is safe.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

# Pro stays live while Stripe retries a card (`past_due`); the same set as
# `PRO_STATUSES` in entitlements.ts.
PRO_STATUSES = frozenset({"active", "trialing", "past_due"})


def _millis(value: Any) -> float | None:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.timestamp() * 1000
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    return None


def has_paid_pro(user: dict[str, Any]) -> bool:
    sub = user.get("proSubscriptionId")
    status = user.get("proStatus")
    return isinstance(sub, str) and bool(sub) and status in PRO_STATUSES


def has_pro_access(user: dict[str, Any], now_ms: float | None = None) -> bool:
    if has_paid_pro(user):
        return True
    end = _millis(user.get("proTrialEndsAt"))
    if end is None:
        return False
    now = now_ms if now_ms is not None else datetime.now(timezone.utc).timestamp() * 1000
    return end > now
