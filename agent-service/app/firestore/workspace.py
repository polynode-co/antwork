"""Workspace Firestore operations."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from cachetools import TTLCache
from google.cloud.firestore_v1 import Increment
from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db

logger = logging.getLogger(__name__)

_cache: TTLCache[str, dict[str, Any] | None] = TTLCache(maxsize=200, ttl=300)

# The name the web app gives a first workspace, in
# `src/app/[locale]/(app)/workspace/new/page.tsx`. Kept identical on purpose:
# whichever surface provisions the account first, the user sees the same thing.
DEFAULT_WORKSPACE_NAME = "My brand"

# How many membership hits to look at before concluding the account has none.
# The answer is 0 or 1 for every account this runs for; the margin only exists
# so a soft-deleted workspace sitting first in the result set cannot be read as
# "this user already has one".
_MEMBERSHIP_PROBE_LIMIT = 5


def create_workspace(user_id: str, name: str) -> str:
    """Create a new workspace and return its document ID."""
    db = get_db()
    now = datetime.now(tz=timezone.utc)
    data: dict[str, Any] = {
        "name": name,
        "ownerId": user_id,
        "members": [user_id],
        "isActive": True,
        "memberDetails": [
            {
                "userId": user_id,
                "role": "owner",
                "addedAt": now,
                "addedBy": user_id,
            }
        ],
        "createdAt": now,
        "updatedAt": now,
        # Monotonic version counter for brand-identifying fields (name,
        # website, logoUrl, settings). Bumped by `update_workspace` and
        # surfaced in MCP responses so host-memory caches can detect drift.
        "brandVersion": 1,
        "settings": {
            "allowMemberInvites": True,
            "socialMediaConnections": {
                "x": False,
                "linkedin": False,
                "facebook": False,
                "threads": False,
            },
        },
    }

    _, doc_ref = db.collection("workspaces").add(data)
    _cache.pop(f"workspace:{doc_ref.id}", None)
    return doc_ref.id


def ensure_default_workspace(user_id: str) -> str:
    """Give an account its first workspace when it belongs to none.

    An MCP-first user — one who signs up at the OAuth consent screen and never
    opens the web app — used to arrive in their AI client with no workspace at
    all, because provisioning only ever happened in the browser
    (`/workspace/new`). Every workspace-scoped tool then answered
    `NO_WORKSPACE_YET_MSG`, so the account was connected and inert: nothing to
    post to, nothing to connect an account to, and no screen in between. Prd
    signup 2026-09-01 is the shape of it — consent, connect, zero tool calls,
    never seen again.

    Membership, not ownership. The web route's `provision: true` branch keys on
    ownership because being invited into someone else's workspace should not
    stop an account getting its own; here the opposite matters. A user who is a
    member of a workspace already has somewhere for tools to act, and minting a
    second one would turn `_resolve_wid`'s auto-select into an ambiguity error
    on every call — a worse first run than the one this fixes.

    Best-effort: never raises, so it can sit on the OAuth token-exchange path.
    Returns a short status code for logging/aggregation: ``has_workspace`` |
    ``created`` | ``error``.
    """
    try:
        docs = (
            get_db()
            .collection("workspaces")
            .where(filter=FieldFilter("members", "array_contains", user_id))
            .limit(_MEMBERSHIP_PROBE_LIMIT)
            .get()
        )
        for doc in docs:
            data = doc.to_dict() or {}
            # Same liveness rule as `_fetch_user_workspaces` in
            # `app/mcp/context.py`: soft-deleted is `isActive False` AND a
            # `deletedAt` stamp. `isActive` unset counts as live — older docs
            # predate the field.
            if data.get("isActive") is False and data.get("deletedAt") is not None:
                continue
            return "has_workspace"

        workspace_id = create_workspace(user_id, DEFAULT_WORKSPACE_NAME)
        logger.info(
            "[ensure_default_workspace] provisioned %s for uid=%s", workspace_id, user_id
        )
        return "created"
    except Exception as e:  # non-fatal: must never break token issuance
        # Reported. When this fails the user connects successfully and lands in
        # the exact dead end it exists to prevent, and nothing else in the
        # request notices. `logger.exception`, not `logger.error`: only a record
        # carrying `exc_info` reaches the bridge in `app/analytics/errors.py`.
        logger.exception("[ensure_default_workspace] failed for uid=%s: %s", user_id, e)
        return "error"


def update_workspace(workspace_id: str, updates: dict[str, Any]) -> None:
    """Update workspace fields and bump `brandVersion`.

    *updates* should be a flat dict of field paths. The brand version is
    bumped on every call so host-memory caches keyed by `brandVersion`
    invalidate on any meaningful workspace change. Use
    `bump_connections_modified_at` for OAuth-connection writes that should
    NOT invalidate brand snapshots.
    """
    db = get_db()
    updates["updatedAt"] = datetime.now(tz=timezone.utc)
    updates["brandVersion"] = Increment(1)
    db.collection("workspaces").document(workspace_id).update(updates)
    _cache.pop(f"workspace:{workspace_id}", None)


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


def get_workspace(workspace_id: str) -> dict[str, Any] | None:
    """Retrieve workspace document."""
    cache_key = f"workspace:{workspace_id}"
    if cache_key in _cache:
        return _cache[cache_key]

    doc = get_db().collection("workspaces").document(workspace_id).get()
    if not doc.exists:
        _cache[cache_key] = None
        return None

    data = doc.to_dict() or {}
    result = {
        "id": doc.id,
        "name": data.get("name", ""),
        "website": data.get("website", ""),
        "logoUrl": data.get("logoUrl", ""),
        "brandVersion": data.get("brandVersion", 0),
        "settings": data.get("settings"),
    }
    _cache[cache_key] = result
    return result


def get_workspace_settings(workspace_id: str) -> dict[str, Any]:
    """Retrieve workspace settings for the agent."""
    workspace = get_workspace(workspace_id)
    if not workspace:
        return {"error": "Workspace not found."}

    settings = workspace.get("settings") or {}

    # Resolve selectedSocialAccounts IDs to human-readable info
    connections = settings.get("socialMediaConnections", {})
    selected_raw = settings.get("selectedSocialAccounts", {})
    connected_platforms = [
        platform for platform, enabled in connections.items() if enabled
    ]

    # Resolve account doc IDs to names via social_accounts collection
    selected_accounts: dict[str, list[dict[str, str]]] = {}
    all_account_ids = [
        aid for ids in selected_raw.values() for aid in (ids if isinstance(ids, list) else [])
    ]
    if all_account_ids:
        from .social_accounts import get_social_accounts_by_ids

        accounts_map = get_social_accounts_by_ids(all_account_ids)
        for platform, ids in selected_raw.items():
            if not isinstance(ids, list):
                continue
            resolved = []
            for aid in ids:
                acc = accounts_map.get(aid)
                if acc:
                    resolved.append({
                        "platform": acc.get("platform", platform),
                        "accountName": acc.get("accountName", ""),
                        "accountHandle": acc.get("accountHandle", ""),
                    })
            if resolved:
                selected_accounts[platform] = resolved

    return {
        "name": workspace.get("name", ""),
        "website": workspace.get("website", ""),
        "logoUrl": workspace.get("logoUrl", ""),
        "brandVersion": workspace.get("brandVersion", 0),
        "defaultPostingSchedule": settings.get("defaultPostingSchedule"),
        "connectedPlatforms": connected_platforms,
        "selectedAccounts": selected_accounts,
    }


def get_workspace_daily_metrics(
    workspace_id: str,
    *,
    days: int = 30,
) -> dict[str, Any]:
    """Read daily engagement rollups for a workspace.

    Returns the per-day series, range totals, and per-platform totals over
    the trailing `days` window. Source: workspaces/{id}/daily_metrics docs
    written by the daily-rollup cron from per-post metrics_history snapshots.
    """
    days = max(1, min(int(days or 30), 365))

    today = datetime.now(tz=timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    start = today.replace()
    start = start.fromtimestamp(today.timestamp() - (days - 1) * 86400, tz=timezone.utc)
    start_key = start.strftime("%Y-%m-%d")
    end_key = today.strftime("%Y-%m-%d")

    db = get_db()
    snap = (
        db.collection("workspaces")
        .document(workspace_id)
        .collection("daily_metrics")
        .where(filter=FieldFilter("date", ">=", start_key))
        .where(filter=FieldFilter("date", "<=", end_key))
        .stream()
    )

    by_date: dict[str, dict[str, Any]] = {}
    for doc in snap:
        data = doc.to_dict() or {}
        # Synthetic rollups written by scripts/seed_daily_metrics.py. They are
        # byte-identical in shape to real ones and stamped `seededAt`, which
        # until now nothing read — so a demo-seeded workspace reported invented
        # analytics indistinguishable from measured ones.
        if data.get("seededAt") is not None:
            continue
        date_key = data.get("date") or doc.id
        by_date[date_key] = data

    # The rollup cron only ever computes YESTERDAY, but the window above asks
    # through today. Padding the gap produced a guaranteed zero as the final
    # point of every series, for every workspace, every time — which the old
    # 7-day rolling average then dragged the whole line down toward. Report how
    # far the data actually goes instead of inventing a zero.
    last_complete = max(by_date.keys(), default=None)

    # Discover all platforms that appear in the range
    platform_set: set[str] = set()
    for d in by_date.values():
        platforms = d.get("platforms") or {}
        for p in platforms.keys():
            platform_set.add(p)
    platforms_sorted = sorted(platform_set)

    def empty_metrics() -> dict[str, int]:
        return {"likes": 0, "comments": 0, "shares": 0, "impressions": 0}

    def add_into(target: dict[str, int], src: dict[str, Any] | None) -> None:
        if not src:
            return
        target["likes"] = target.get("likes", 0) + (src.get("likes") or 0)
        target["comments"] = target.get("comments", 0) + (src.get("comments") or 0)
        target["shares"] = target.get("shares", 0) + (src.get("shares") or 0)
        target["impressions"] = target.get("impressions", 0) + (src.get("impressions") or 0)
        for opt in ("saves", "clicks", "reach", "bookmarks"):
            if src.get(opt) is not None:
                target[opt] = target.get(opt, 0) + (src.get(opt) or 0)

    series: list[dict[str, Any]] = []
    platform_totals: dict[str, dict[str, int]] = {}
    range_totals: dict[str, int] = empty_metrics()
    # What each platform's reach counter counts, as last reported in the window.
    # Written by daily-rollup from the fetcher's own basis.
    basis_by_platform: dict[str, str] = {}
    any_mixed_basis = False

    # Stop where the data stops, not at today. See last_complete above.
    end_cursor = (
        datetime.strptime(last_complete, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        if last_complete
        else today
    )
    cursor = start
    while cursor <= end_cursor:
        key = cursor.strftime("%Y-%m-%d")
        day = by_date.get(key)
        # A platform with no entry on this date earned nothing we MEASURED —
        # which is not the same as earning zero, and is usually the rollup
        # simply having no snapshot for it that day. It stays None here and
        # travels to the tool as a null; substituting empty_metrics() made
        # "no data" and "no engagement" the same row, which is the one thing a
        # time series must never do.
        platform_bucket: dict[str, dict[str, int] | None] = {}
        for p in platforms_sorted:
            m = ((day or {}).get("platforms") or {}).get(p)
            platform_bucket[p] = m
            if p not in platform_totals:
                platform_totals[p] = empty_metrics()
            add_into(platform_totals[p], m)
        day_basis = (day or {}).get("basis") or {}
        for p, b in day_basis.items():
            if isinstance(b, str) and b:
                basis_by_platform[p] = b
        day_totals = (day or {}).get("totals")
        if (day or {}).get("mixedBases"):
            any_mixed_basis = True
        add_into(range_totals, day_totals)
        series.append({
            "date": key,
            "platforms": platform_bucket,
            "totals": day_totals,
            # True when the day spanned more than one reach basis, in which case
            # `totals.impressions` is null by construction — see daily-rollup.
            "mixedBases": bool((day or {}).get("mixedBases")),
            # Per platform, the fields whose 0 that day is an artefact rather
            # than a measurement: `degraded` was carried forward from a failed
            # read, `rebased` changed meaning and so contributes 0 for one day.
            "degraded": (day or {}).get("degraded") or {},
            "rebased": (day or {}).get("rebased") or {},
        })
        cursor = cursor.fromtimestamp(cursor.timestamp() + 86400, tz=timezone.utc)

    return {
        "workspaceId": workspace_id,
        "days": days,
        "startDate": start_key,
        "endDate": end_key,
        # How far the rollups actually go. The cron computes yesterday, so this
        # normally trails `endDate` by a day — a consumer that plots through
        # `endDate` draws a fabricated zero at the right-hand edge.
        "lastCompleteDate": last_complete,
        "platforms": platforms_sorted,
        "series": series,
        "platformTotals": platform_totals,
        # A window containing even one mixed-basis day has no meaningful
        # impressions total — `add_into` reads that day's null as 0, which would
        # quietly UNDERSTATE the range rather than refuse it. Per-platform
        # totals are unaffected: each platform has exactly one basis.
        "rangeTotals": (
            {**range_totals, "impressions": None} if any_mixed_basis else range_totals
        ),
        "basisByPlatform": basis_by_platform,
        "mixedBases": any_mixed_basis,
    }
