"""`get_post_context`'s `performance` block: what performed, from measured metrics.

The voice sample's own metrics are the platform read-back (likes and comments
at best), so without this the model weighted topics by the thinnest signal.
Pinned: the ranking metric fits the platform, only measured numbers appear,
and either source failing leaves the rest of the bundle standing.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

from app.mcp import drafting_performance as dp
from app.mcp import server

WID = "ws-1"


def _cell(value, state="measured", basis=None):
    c = {"value": value, "state": state}
    if basis:
        c["basis"] = basis
    return c


def _row(post_id, account_id, *, engagement=None, **cells):
    return {
        "postId": post_id,
        "accountId": account_id,
        "text": f"post {post_id}",
        "publishedAt": "2026-10-01T09:00:00Z",
        "engagement": engagement,
        "metrics": cells,
    }


def setup_function():
    dp._report_cache.clear()


def test_instagram_ranks_by_saves_and_drops_unmeasured_fields():
    report = {"rows": [
        _row("a", "ig", saves=_cell(3), likes=_cell(50), reach=_cell(None, "awaiting_permission")),
        _row("b", "ig", saves=_cell(12), likes=_cell(10)),
        _row("c", "other", saves=_cell(99)),
    ]}
    block = dp.account_performance(report, "ig", "instagram", None)
    assert block["rankedBy"] == "saves"
    assert [p["postId"] for p in block["topPosts"]] == ["b", "a"]
    assert block["postsCompared"] == 2
    assert "reach" not in block["topPosts"][1]["metrics"]


def test_falls_back_when_the_preferred_metric_is_not_measured_enough():
    report = {"rows": [
        _row("a", "pin", linkClicks=_cell(4), saves=_cell(1)),
        _row("b", "pin", saves=_cell(7)),
    ]}
    block = dp.account_performance(report, "pin", "pinterest", None)
    assert block["rankedBy"] == "saves"
    assert block["topPosts"][0]["postId"] == "b"


def test_engagement_ranking_and_reach_basis():
    report = {"rows": [
        _row("a", "li", engagement=5, impressions=_cell(900, basis="impressions")),
        _row("b", "li", engagement=40, impressions=_cell(300, basis="impressions")),
    ]}
    block = dp.account_performance(report, "li", "linkedin", None)
    assert block["rankedBy"] == "engagement"
    assert block["topPosts"][0]["metrics"] == {
        "engagement": 40, "impressions": 300, "reachBasis": "impressions",
    }


def test_followers_alone_and_nothing_at_all():
    followers = {"count": 1200, "change": 35}
    assert dp.account_performance({"rows": []}, "x1", "x", followers) == {"followers": followers}
    assert dp.account_performance(None, "x1", "x", None) is None


def test_one_post_is_not_a_ranking():
    report = {"rows": [_row("a", "yt", watchTimeSeconds=_cell(600))]}
    assert dp.account_performance(report, "yt", "youtube", None) is None


def _context(accounts, *, report=None, report_error=None, followers=None, follower_error=None):
    calls = {"report": 0}

    def _perf(*_a, **_k):
        calls["report"] += 1
        if report_error:
            raise report_error
        return report or {"rows": []}

    def _followers(*_a, **_k):
        if follower_error:
            raise follower_error
        return followers or {}

    with (
        patch.object(server.nextjs_client, "get_performance", side_effect=_perf),
        patch.object(server, "get_follower_summaries", side_effect=_followers),
    ):
        out = asyncio.run(server._performance_context(WID, accounts, top=3))
    return out, calls


def test_context_groups_by_account_and_caches_the_report():
    report = {"rows": [
        _row("a", "ig", saves=_cell(2)), _row("b", "ig", saves=_cell(5)),
        _row("c", "tt", impressions=_cell(100, basis="views")),
        _row("d", "tt", impressions=_cell(800, basis="views")),
    ]}
    accounts = [{"id": "ig", "platform": "instagram"}, {"id": "tt", "platform": "tiktok"}]
    out, calls = _context(accounts, report=report, followers={"ig": {"count": 10, "change": 1}})
    assert out["ig"]["rankedBy"] == "saves" and out["ig"]["followers"]["count"] == 10
    assert out["tt"]["topPosts"][0]["postId"] == "d"
    _, again = _context(accounts, report=report)
    assert calls["report"] == 1 and again["report"] == 0


def test_either_source_failing_leaves_the_other():
    accounts = [{"id": "ig", "platform": "instagram"}]
    out, _ = _context(accounts, report_error=RuntimeError("502"), followers={"ig": {"count": 3}})
    assert out == {"ig": {"followers": {"count": 3}}}

    dp._report_cache.clear()
    report = {"rows": [_row("a", "ig", saves=_cell(2)), _row("b", "ig", saves=_cell(5))]}
    out, _ = _context(accounts, report=report, follower_error=RuntimeError("index"))
    assert out["ig"]["rankedBy"] == "saves" and "followers" not in out["ig"]
