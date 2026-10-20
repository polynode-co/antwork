"""Every counter Antwork stores reaches the model, and only the ones that add are summed.

`get_performance` and `get_engagement_history` returned likes, comments,
shares and impressions while the refresh had been storing saves, clicks,
reach and bookmarks all along, and now link clicks, profile visits, follows
and watch time. A column the model cannot see is a question it answers by
guessing.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from app.firestore import posts
from app.mcp import server

WID = "ws-1"
NEW_FIELDS = ("linkClicks", "profileVisits", "follows", "watchTimeSeconds")


def _passthrough(payload, *_a, **_k):
    return payload


def _cell(value, state="measured", basis=None):
    c = {"value": value, "state": state}
    if basis:
        c["basis"] = basis
    return c


def _names(fields):
    return [name for name, _ in fields]


class TestColumns:
    def test_every_table_carries_every_stored_counter(self):
        for f in ("reach", "saves", "clicks", "bookmarks", *NEW_FIELDS):
            assert f in _names(server._GET_PERFORMANCE_FIELDS)
            assert f in _names(server._ENGAGEMENT_HISTORY_FIELDS)
            cap = f[0].upper() + f[1:]
            assert f"cumulative{cap}" in _names(server._POST_HISTORY_FIELDS)
            assert f"daily{cap}" in _names(server._POST_HISTORY_FIELDS)
        assert ("avgWatchTimeSeconds", "FLOAT") in server._GET_PERFORMANCE_FIELDS

    def test_the_mcp_list_matches_the_python_storage_list(self):
        assert set(server._EXTRA_METRIC_COLUMNS) == set(posts._OPTIONAL_METRIC_FIELDS)

    def test_reach_is_never_treated_as_additive(self):
        assert "reach" not in server._ADDITIVE_EXTRA_COLUMNS


def _performance(rows):
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server.nextjs_client, "get_performance", return_value={"rows": rows, "platforms": []}),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
    ):
        return asyncio.run(server.get_performance())


class TestGetPerformance:
    def test_new_counters_and_derived_watch_time(self):
        result = _performance([{
            "postId": "p1",
            "platform": "instagram",
            "metrics": {
                "likes": _cell(4),
                "impressions": _cell(200, basis="views"),
                "reach": _cell(150, basis="reach"),
                "saves": _cell(3),
                "follows": _cell(2),
                "profileVisits": _cell(9),
                "watchTimeSeconds": _cell(1200),
                "linkClicks": {"value": None, "state": "unsupported", "reason": "not_exposed_by_api"},
            },
            "engagement": 4,
            "avgWatchTimeSeconds": 6.0,
        }])
        row = result["rows"][0]
        assert row["reach"] == 150
        assert row["saves"] == 3
        assert row["follows"] == 2
        assert row["profileVisits"] == 9
        assert row["watchTimeSeconds"] == 1200
        assert row["avgWatchTimeSeconds"] == 6.0
        # Unsupported is a blank, never a 0.
        assert row["linkClicks"] is None
        assert row["clicks"] is None

    def test_withheld_new_field_is_null_and_named(self):
        result = _performance([{
            "postId": "p1",
            "platform": "instagram",
            "metrics": {
                "likes": _cell(4),
                "follows": {"value": None, "state": "awaiting_permission"},
            },
            "engagement": 4,
        }])
        row = result["rows"][0]
        assert row["follows"] is None
        assert "follows" in row["awaitingPermission"]


def _history(series, platforms):
    data = {
        "series": series,
        "platforms": platforms,
        "basisByPlatform": {"linkedin": "impressions", "x": "impressions"},
    }
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_workspace_daily_metrics", return_value=data),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
    ):
        return asyncio.run(server.get_engagement_history(days=7))


class TestEngagementHistoryAllRow:
    def test_all_row_sums_only_what_adds(self):
        result = _history(
            [{
                "date": "2026-10-19",
                "platforms": {
                    "linkedin": {"likes": 2, "comments": 0, "shares": 0, "impressions": 100,
                                 "reach": 80, "linkClicks": 3, "follows": 1},
                    "x": {"likes": 1, "comments": 0, "shares": 0, "impressions": 50,
                          "linkClicks": 4, "profileVisits": 2},
                },
                "totals": {"likes": 3, "comments": 0, "shares": 0, "impressions": 150},
            }],
            ["linkedin", "x"],
        )
        by_platform = {r["platform"]: r for r in result["rows"]}
        assert by_platform["linkedin"]["reach"] == 80
        assert by_platform["x"]["follows"] is None
        total = by_platform["all"]
        assert total["linkClicks"] == 7
        assert total["follows"] == 1
        assert total["profileVisits"] == 2
        # Reach is distinct people per platform; their sum is not a reach.
        assert total["reach"] is None
        # Nobody measured watch time: null, not 0.
        assert total["watchTimeSeconds"] is None


def _utc_day(offset: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=offset)).strftime("%Y-%m-%d")


def _post_history(rows):
    def _doc(data):
        d = MagicMock()
        d.to_dict.return_value = data
        return d

    db = MagicMock()
    db.collection.return_value.document.return_value.get.return_value.exists = True
    db.collection.return_value.where.return_value.order_by.return_value.stream.return_value = [
        _doc(r) for r in rows
    ]
    with patch.object(posts, "get_db", return_value=db):
        return posts.get_post_metrics_history("p1", days=None)


class TestPostHistoryNewField:
    def test_a_field_first_seen_on_an_old_post_is_not_a_day(self):
        rows = _post_history([
            {"date": _utc_day(2), "platform": "linkedin", "ageDays": 12, "likes": 40},
            {"date": _utc_day(1), "platform": "linkedin", "ageDays": 13, "likes": 42, "linkClicks": 90},
            {"date": _utc_day(0), "platform": "linkedin", "ageDays": 14, "likes": 42, "linkClicks": 95},
        ])
        assert rows[1]["deltas"]["linkedin"]["likes"] == 2
        # Its first value is the post's lifetime, so no delta that day...
        assert rows[1]["deltas"]["linkedin"]["linkClicks"] is None
        # ...and a normal one from then on.
        assert rows[2]["deltas"]["linkedin"]["linkClicks"] == 5
