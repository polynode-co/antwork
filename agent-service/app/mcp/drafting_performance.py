"""What performed, for drafting: Antwork's measured metrics in `get_post_context`.

`recentPosts` comes from the platform's own read-back, which carries likes and
comments at best and nothing at all on Threads, LinkedIn pages and Pinterest.
The richer numbers (saves, link clicks, follows gained, watch time) live in
Antwork's metrics store and reached the model only if it happened to call
`get_performance`, which the drafting protocol never asks it to. So the model
weighted its voice sample by the thinnest signal available.

This attaches, per account, the posts Antwork published there ranked by the
metric that matters on that platform, plus the account's follower count. The
numbers come from the same `buildWorkspacePerformance` the analytics page and
`get_performance` read, so a blank is a metric the platform does not report,
never a zero.
"""

from __future__ import annotations

import logging
from typing import Any

from cachetools import TTLCache

logger = logging.getLogger(__name__)

#: Look-back for ranking. Long enough that a weekly poster has a handful of
#: posts to compare; metrics stop refreshing at 30 days, so older posts carry
#: their final numbers.
PERFORMANCE_DAYS = 90

#: Posts named per account. The point is "what worked", not a second sample.
TOP_POSTS = 5
TOP_POSTS_MULTI = 3

#: Enough of the opening to recognise the post and its hook in `recentPosts`.
TOP_POST_CHARS = 280

#: A ranking needs something to compare against.
_MIN_RANKED = 2

#: Metrics refresh every 6 hours, so an hour of staleness changes nothing,
#: while every draft re-reading every post in the window would cost a few
#: hundred Firestore reads per call.
_report_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=500, ttl=3600)

#: What "performed" means per platform, best signal first. The first metric
#: measured on at least two posts wins. `engagement` is likes + comments +
#: shares as the read model computes it.
RANKING: dict[str, tuple[str, ...]] = {
    # Saves and shares are Instagram's distribution signals; follows is growth.
    "instagram": ("saves", "shares", "follows", "engagement"),
    # A pin's job is the click to the destination site.
    "pinterest": ("linkClicks", "saves", "impressions"),
    "youtube": ("watchTimeSeconds", "follows", "impressions"),
    "tiktok": ("impressions", "shares", "engagement"),
    "linkedin": ("engagement", "linkClicks", "impressions"),
    "x": ("engagement", "linkClicks", "impressions"),
    "facebook": ("engagement", "linkClicks", "reach"),
    "threads": ("engagement", "impressions"),
    # No views or impressions exist on Bluesky; likes, replies and reposts are all there is.
    "bluesky": ("engagement",),
}

_METRIC_FIELDS: tuple[str, ...] = (
    "likes", "comments", "shares", "impressions",
    "reach", "saves", "clicks", "bookmarks",
    "linkClicks", "profileVisits", "follows", "watchTimeSeconds",
)


def cached_report(workspace_id: str) -> dict[str, Any] | None:
    return _report_cache.get(workspace_id)


def remember_report(workspace_id: str, report: dict[str, Any]) -> None:
    _report_cache[workspace_id] = report


def _measured_metrics(row: dict[str, Any]) -> dict[str, Any]:
    """Only the numbers the platform actually reported for this post."""
    cells = row.get("metrics") or {}
    out: dict[str, Any] = {}
    for field in _METRIC_FIELDS:
        cell = cells.get(field) or {}
        if cell.get("state") == "measured" and cell.get("value") is not None:
            out[field] = cell["value"]
    if row.get("engagement") is not None:
        out["engagement"] = row["engagement"]
    if row.get("avgWatchTimeSeconds") is not None:
        out["avgWatchTimeSeconds"] = row["avgWatchTimeSeconds"]
    basis = (cells.get("impressions") or {}).get("basis")
    if basis and "impressions" in out:
        out["reachBasis"] = basis
    return out


def _ranking_metric(platform: str, posts: list[dict[str, Any]]) -> str | None:
    for metric in RANKING.get(platform, ("engagement",)):
        if sum(1 for p in posts if p["metrics"].get(metric) is not None) >= _MIN_RANKED:
            return metric
    return None


def account_performance(
    report: dict[str, Any] | None,
    account_id: str,
    platform: str,
    followers: dict[str, Any] | None,
    *,
    top: int = TOP_POSTS,
) -> dict[str, Any] | None:
    """The `performance` block for one account, or None when there is nothing to say."""
    posts = [
        {
            "postId": row.get("postId"),
            "text": (row.get("text") or "")[:TOP_POST_CHARS],
            "publishedAt": row.get("publishedAt"),
            "metrics": _measured_metrics(row),
        }
        for row in (report or {}).get("rows") or []
        if row.get("accountId") == account_id
    ]
    posts = [p for p in posts if p["metrics"]]

    block: dict[str, Any] = {}
    if followers:
        block["followers"] = followers

    metric = _ranking_metric(platform, posts)
    if metric:
        ranked = sorted(
            (p for p in posts if p["metrics"].get(metric) is not None),
            key=lambda p: p["metrics"][metric],
            reverse=True,
        )
        block["rankedBy"] = metric
        block["topPosts"] = ranked[:top]
        block["postsCompared"] = len(ranked)
        block["windowDays"] = PERFORMANCE_DAYS

    return block or None
