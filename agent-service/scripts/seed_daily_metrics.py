"""Seed workspace daily engagement metrics so analytics tools return shape.

`get_performance` (its `daily` table) reads from `workspaces/{id}/daily_metrics`. Empty
collection → an empty tabular result with the "no daily data yet" message.
This script writes ~60 days of realistic-looking rollups so the host LLM
can render charts with axes, trends, weekend dips, and per-platform
breakdown from the tool's response.

Idempotent: re-running wipes the seeded daily_metrics for the workspace
and writes fresh ones.

Run from agent-service root with ADC active (local dev or remote env):

    uv run python -m scripts.seed_daily_metrics --workspace-id <id>

Or pass the workspace name (case-insensitive):

    uv run python -m scripts.seed_daily_metrics --workspace "Example Brand"

Tweak shape with --days and --platforms (comma-separated):

    uv run python -m scripts.seed_daily_metrics \\
        --workspace-id <id> --days 90 --platforms linkedin,x,instagram
"""

from __future__ import annotations

import argparse
import math
import random
import sys
from datetime import datetime, timedelta, timezone

from app.firestore.client import get_db

DEFAULT_PLATFORMS = ["linkedin", "x", "instagram"]
DEFAULT_DAYS = 60

# Per-platform baseline daily metrics and a multiplier that scales the
# whole trend. LinkedIn dominates impressions, X dominates raw reply
# volume — keeps the chart visually distinct when the user filters per
# platform in the iframe.
PLATFORM_PROFILES: dict[str, dict[str, float]] = {
    "linkedin": {"likes": 22, "comments": 4, "shares": 3, "impressions": 850},
    "x":        {"likes": 14, "comments": 6, "shares": 5, "impressions": 320},
    "instagram":{"likes": 38, "comments": 5, "shares": 2, "impressions": 540},
    "facebook": {"likes": 9,  "comments": 2, "shares": 1, "impressions": 210},
    "threads":  {"likes": 11, "comments": 3, "shares": 1, "impressions": 180},
    "tiktok":   {"likes": 65, "comments": 9, "shares": 12, "impressions": 1900},
    "youtube":  {"likes": 28, "comments": 4, "shares": 2, "impressions": 720},
    "pinterest":{"likes": 7,  "comments": 1, "shares": 4, "impressions": 290},
}


def _resolve_workspace(arg: str) -> tuple[str, str]:
    """Resolve a CLI workspace argument (id or name) to a concrete (id, name)."""
    db = get_db()
    # Try direct ID lookup first.
    direct = db.collection("workspaces").document(arg).get()
    if direct.exists:
        data = direct.to_dict() or {}
        return direct.id, data.get("name") or "(unnamed)"

    # Fall back to case-insensitive name match.
    matches: list[tuple[str, str]] = []
    for doc in db.collection("workspaces").stream():
        data = doc.to_dict() or {}
        name = data.get("name") or ""
        if name.lower() == arg.lower():
            matches.append((doc.id, name))
    if len(matches) == 1:
        return matches[0]
    if not matches:
        raise SystemExit(f"No workspace found matching {arg!r}.")
    raise SystemExit(
        f"Multiple workspaces match {arg!r}: " + ", ".join(f"{n} ({i})" for i, n in matches)
    )


def _wipe_existing(workspace_id: str) -> int:
    """Delete every daily_metrics doc for this workspace. Returns count."""
    coll = (
        get_db()
        .collection("workspaces")
        .document(workspace_id)
        .collection("daily_metrics")
    )
    count = 0
    # Batch deletes in chunks; Firestore allows up to 500 ops per batch.
    batch = get_db().batch()
    ops_in_batch = 0
    for doc in coll.stream():
        batch.delete(doc.reference)
        ops_in_batch += 1
        count += 1
        if ops_in_batch >= 400:
            batch.commit()
            batch = get_db().batch()
            ops_in_batch = 0
    if ops_in_batch:
        batch.commit()
    return count


def _generate_day(
    *,
    platforms: list[str],
    day_index: int,
    total_days: int,
    weekday: int,  # 0 = Mon … 6 = Sun
) -> tuple[dict[str, dict[str, int]], dict[str, int]]:
    """Build one day's `platforms` and `totals` payload.

    Shape mirrors what the daily-rollup cron writes: per-platform engagement
    plus a cross-platform `totals` sum. The trend bias makes the right
    edge of the chart (recent days) noticeably busier than the left.
    """
    # Growth bias: 0.4× at the start, 1.6× near "today" — visible upward slope.
    trend = 0.4 + 1.2 * (day_index / max(1, total_days - 1))
    # Weekends are quieter for B2B-skewed platforms (LinkedIn, X);
    # Instagram / TikTok hold steadier. Apply a per-platform weekend dip.
    weekend = weekday >= 5
    # Sinusoidal mid-week peak (Tue/Wed) layered on top of trend + noise so
    # the chart doesn't look like a monotonic ramp.
    weekly_wave = 1.0 + 0.18 * math.sin((weekday / 6.0) * math.pi)

    platform_payloads: dict[str, dict[str, int]] = {}
    day_totals: dict[str, int] = {"likes": 0, "comments": 0, "shares": 0, "impressions": 0}

    for p in platforms:
        profile = PLATFORM_PROFILES.get(p)
        if not profile:
            continue
        weekend_factor = 0.55 if (weekend and p in {"linkedin", "x"}) else 0.85 if weekend else 1.0
        # Add per-day jitter ±25% so adjacent days don't look identical.
        jitter = random.uniform(0.75, 1.25)
        scale = trend * weekly_wave * weekend_factor * jitter
        metrics = {
            k: max(0, int(round(v * scale))) for k, v in profile.items()
        }
        # Occasional spike day: every ~10 days, multiply impressions by 2-4×.
        if random.random() < 0.10:
            metrics["impressions"] = int(metrics["impressions"] * random.uniform(2.0, 4.0))
            metrics["likes"] = int(metrics["likes"] * random.uniform(1.4, 2.2))
        platform_payloads[p] = metrics
        for k in ("likes", "comments", "shares", "impressions"):
            day_totals[k] += metrics[k]

    return platform_payloads, day_totals


def seed(workspace_id: str, platforms: list[str], days: int, seed_value: int) -> int:
    random.seed(seed_value)

    wiped = _wipe_existing(workspace_id)
    if wiped:
        print(f"  wiped {wiped} existing daily_metrics docs")

    today = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    db = get_db()
    coll = (
        db.collection("workspaces")
        .document(workspace_id)
        .collection("daily_metrics")
    )

    batch = db.batch()
    ops_in_batch = 0
    written = 0
    for offset in range(days):
        day = today - timedelta(days=(days - 1 - offset))
        date_key = day.strftime("%Y-%m-%d")
        platform_payloads, totals = _generate_day(
            platforms=platforms,
            day_index=offset,
            total_days=days,
            weekday=day.weekday(),
        )
        # The cron uses date as the doc id so it can upsert per day. Match.
        doc_ref = coll.document(date_key)
        batch.set(
            doc_ref,
            {
                "date": date_key,
                "platforms": platform_payloads,
                "totals": totals,
                "seededAt": datetime.now(timezone.utc),
            },
        )
        ops_in_batch += 1
        written += 1
        if ops_in_batch >= 400:
            batch.commit()
            batch = db.batch()
            ops_in_batch = 0
    if ops_in_batch:
        batch.commit()
    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--workspace-id", help="Workspace ID (exact)")
    target.add_argument("--workspace", help="Workspace name (case-insensitive match)")
    parser.add_argument(
        "--days", type=int, default=DEFAULT_DAYS,
        help=f"Days of history to seed (default {DEFAULT_DAYS}, max 365)",
    )
    parser.add_argument(
        "--platforms", default=",".join(DEFAULT_PLATFORMS),
        help="Comma-separated platforms (default linkedin,x,instagram). "
             f"Available: {','.join(PLATFORM_PROFILES.keys())}",
    )
    parser.add_argument(
        "--seed", type=int, default=42,
        help="RNG seed for reproducible jitter (default 42)",
    )
    args = parser.parse_args(argv)

    days = max(1, min(args.days, 365))
    platforms = [p.strip() for p in args.platforms.split(",") if p.strip()]
    unknown = [p for p in platforms if p not in PLATFORM_PROFILES]
    if unknown:
        raise SystemExit(
            f"Unknown platform(s): {unknown}. "
            f"Available: {sorted(PLATFORM_PROFILES.keys())}"
        )

    target_arg = args.workspace_id or args.workspace
    workspace_id, workspace_name = _resolve_workspace(target_arg)
    print(f"Seeding daily_metrics for workspace: {workspace_name} ({workspace_id})")
    print(f"  platforms: {', '.join(platforms)}")
    print(f"  days: {days}")

    written = seed(workspace_id, platforms, days, args.seed)
    print(f"  wrote {written} daily_metrics docs")
    print("Done. The next get_performance call will return this data.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
