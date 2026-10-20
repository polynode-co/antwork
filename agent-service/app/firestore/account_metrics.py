"""Account follower counts, read from `account_metric_snapshots`.

One document per (account, UTC day), id `{accountId}_{YYYY-MM-DD}`, written by
the Next.js daily-rollup cron (`src/lib/metrics/follower-snapshots.ts`):
`workspaceId, accountId, platform, date, followers, approximate?, state,

Read-only here. Nothing in the agent service calls a platform for followers,
so an MCP call never costs an X read.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from cachetools import TTLCache
from google.cloud.firestore_v1 import Query
from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db

COLLECTION = "account_metric_snapshots"

# Snapshots change once a day; list_social_accounts can be called dozens of
# times in a session. An hour keeps it to a few reads per account per hour.
_summary_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=1000, ttl=3600)
_history_cache: TTLCache[str, list[dict[str, Any]]] = TTLCache(maxsize=200, ttl=3600)

# The first few docs either end of the window: enough to step over a day the
# platform refused (followers null) without reading the whole window.
_EDGE_DOCS = 3


def _day(offset_days: int) -> str:
    return (datetime.now(tz=timezone.utc) - timedelta(days=offset_days)).strftime("%Y-%m-%d")


def _measured(doc: dict[str, Any]) -> bool:
    return doc.get("state") == "measured" and isinstance(doc.get("followers"), int)


def summarise_followers(
    newest_first: list[dict[str, Any]],
    oldest_first: list[dict[str, Any]],
) -> dict[str, Any]:
    """Current count and net change over the window, from its two edges.

    `newest_first` is the window's latest snapshots, `oldest_first` its
    earliest. `change` is null with fewer than two distinct counted days, and
    `changeSince` says which day it is measured from: history shorter than the
    window shows as a later date, not as a smaller window silently.
    """
    latest = next((d for d in newest_first if _measured(d)), None)
    if latest is None:
        last = newest_first[0] if newest_first else None
        return {
            "count": None,
            "state": (last or {}).get("state") or "not_collected",
            **({"reason": last.get("reason")} if last and last.get("reason") else {}),
        }
    first = next((d for d in oldest_first if _measured(d)), None)
    out: dict[str, Any] = {"count": latest["followers"], "asOf": latest.get("date")}
    if first is not None and first.get("date") != latest.get("date"):
        out["change"] = latest["followers"] - first["followers"]
        out["changeSince"] = first.get("date")
    else:
        out["change"] = None
    if latest.get("approximate"):
        out["approximate"] = True
    return out


def get_follower_summaries(account_ids: list[str], *, days: int = 30) -> dict[str, dict[str, Any]]:
    """Per account id: current followers and the change over the trailing `days`.

    Two small queries per account (served by the accountId+date indexes), at
    most `_EDGE_DOCS` reads each, cached for an hour.
    """
    if not account_ids:
        return {}
    start = _day(days - 1)
    db = get_db()
    out: dict[str, dict[str, Any]] = {}
    for account_id in account_ids:
        key = f"{account_id}:{start}"
        cached = _summary_cache.get(key)
        if cached is not None:
            out[account_id] = cached
            continue
        base = db.collection(COLLECTION).where(filter=FieldFilter("accountId", "==", account_id))
        newest = [
            d.to_dict() or {}
            for d in base.where(filter=FieldFilter("date", ">=", start))
            .order_by("date", direction=Query.DESCENDING)
            .limit(_EDGE_DOCS)
            .stream()
        ]
        oldest = (
            [
                d.to_dict() or {}
                for d in base.where(filter=FieldFilter("date", ">=", start))
                .order_by("date", direction=Query.ASCENDING)
                .limit(_EDGE_DOCS)
                .stream()
            ]
            if any(_measured(d) for d in newest)
            else []
        )
        summary = summarise_followers(newest, oldest)
        _summary_cache[key] = summary
        out[account_id] = summary
    return out


def follower_history_rows(
    docs: list[dict[str, Any]],
    accounts: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """One row per (date, account), oldest first, for the accounts given.

    `dailyChange` is against the account's previous counted day in the
    window, null on its first one or when either side is not a count.
    """
    rows: list[dict[str, Any]] = []
    previous: dict[str, int] = {}
    for doc in sorted(docs, key=lambda d: (d.get("date") or "", d.get("accountId") or "")):
        account_id = doc.get("accountId")
        account = accounts.get(account_id or "")
        if account is None:
            continue
        count = doc.get("followers") if _measured(doc) else None
        prior = previous.get(account_id) if count is not None else None
        rows.append({
            "date": doc.get("date"),
            "accountId": account_id,
            "accountName": account.get("accountName") or account.get("accountHandle"),
            "platform": doc.get("platform") or account.get("platform"),
            "followers": count,
            "dailyChange": count - prior if count is not None and prior is not None else None,
            "approximate": True if doc.get("approximate") else None,
            "unavailableReason": None if count is not None else (doc.get("reason") or doc.get("state")),
        })
        if count is not None:
            previous[account_id] = count
    return rows


def get_workspace_follower_history(
    workspace_id: str,
    accounts: list[dict[str, Any]],
    *,
    days: int = 30,
) -> list[dict[str, Any]]:
    """Daily follower rows for the workspace's active accounts, trailing `days`.

    One query (workspaceId+date index): accounts × days reads, cached an hour.
    """
    days = max(1, min(int(days or 30), 365))
    start, end = _day(days - 1), _day(0)
    key = f"{workspace_id}:{start}:{end}:{','.join(sorted(a.get('id', '') for a in accounts))}"
    cached = _history_cache.get(key)
    if cached is not None:
        return cached
    docs = [
        d.to_dict() or {}
        for d in get_db()
        .collection(COLLECTION)
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("date", ">=", start))
        .where(filter=FieldFilter("date", "<=", end))
        .stream()
    ]
    rows = follower_history_rows(docs, {a["id"]: a for a in accounts if a.get("id")})
    _history_cache[key] = rows
    return rows
