"""The post tools must not put a number in front of the model that nobody measured.

Two readers, two sets of fabrications:

- `summarize_platform_metrics` (get_post, list_posts) summed every stored
  platform — including ones the post is no longer bound to — read absent
  fields as 0, and showed carried-forward values as if they were fresh.
- `get_post_metrics_history` (get_engagement_history with post_id) diffed an older post's first
  snapshot against zero, booking its whole lifetime as one day; it also cut
  the window in the query, so the window's first day diffed against zero too.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from app.firestore import posts


class TestSummarizePlatformMetrics:
    def test_only_the_bound_platform_counts(self):
        summary, per = posts.summarize_platform_metrics(
            {
                "linkedin": {"metrics": {"likes": 3, "comments": 1, "shares": 0, "impressions": 100}},
                # Left from before the post moved accounts; nothing refreshes it.
                "tiktok": {"metrics": {"likes": 50, "comments": 9, "shares": 2, "impressions": 900}},
            },
            "linkedin",
        )
        assert summary == {"likes": 3, "comments": 1, "shares": 0, "impressions": 100}
        assert set(per) == {"linkedin"}

    def test_legacy_multi_platform_posts_still_sum(self):
        summary, _ = posts.summarize_platform_metrics(
            {
                "x": {"metrics": {"likes": 1, "comments": 0, "shares": 0, "impressions": 10}},
                "linkedin": {"metrics": {"likes": 2, "comments": 0, "shares": 0, "impressions": 20}},
            },
            None,
        )
        assert summary["likes"] == 3
        assert summary["impressions"] == 30

    def test_an_absent_field_is_none_not_zero(self):
        # A Facebook page post stores reach, never impressions.
        summary, per = posts.summarize_platform_metrics(
            {"facebook": {"metrics": {"likes": 4, "reach": 120, "clicks": 2}}},
            "facebook",
        )
        assert summary["impressions"] is None
        assert per["facebook"]["impressions"] is None
        assert per["facebook"]["reach"] == 120

    def test_carried_forward_fields_are_named(self):
        summary, per = posts.summarize_platform_metrics(
            {"linkedin": {
                "metrics": {"likes": 3, "comments": 8, "shares": 0, "impressions": 554},
                "degradedFields": ["likes", "comments"],
            }},
            "linkedin",
        )
        assert summary["likes"] == 3
        assert summary["unreadableFields"] == ["comments", "likes"]
        assert per["linkedin"]["unreadableFields"] == ["likes", "comments"]

    def test_no_metrics_is_none(self):
        assert posts.summarize_platform_metrics({}, "x") == (None, {})


def _utc_day(offset: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=offset)).strftime("%Y-%m-%d")


def _history(rows: list[dict], days: int | None = None):
    def _doc(data):
        d = MagicMock()
        d.to_dict.return_value = data
        return d

    db = MagicMock()
    db.collection.return_value.document.return_value.get.return_value.exists = True
    (
        db.collection.return_value.where.return_value.order_by.return_value.stream.return_value
    ) = [_doc(r) for r in rows]
    with patch.object(posts, "get_db", return_value=db):
        return posts.get_post_metrics_history("p1", days=days)


def _row(offset: int, age: int, **metrics):
    return {"date": _utc_day(offset), "platform": "linkedin", "ageDays": age, **metrics}


class TestPostHistoryDeltas:
    def test_first_row_of_an_older_post_is_not_a_day(self):
        rows = _history([_row(2, 12, likes=40), _row(1, 13, likes=42)])
        assert rows[0]["deltas"]["linkedin"]["likes"] is None
        assert rows[1]["deltas"]["linkedin"]["likes"] == 2

    def test_first_row_of_a_new_post_counts(self):
        rows = _history([_row(1, 0, likes=5)])
        assert rows[0]["deltas"]["linkedin"]["likes"] == 5

    def test_window_start_diffs_against_the_row_before_it(self):
        rows = _history([_row(5, 3, likes=10), _row(1, 7, likes=14)], days=3)
        assert len(rows) == 1
        assert rows[0]["deltas"]["linkedin"]["likes"] == 4
        assert rows[0]["spanDays"] == {"linkedin": 4}

    def test_rebased_field_has_no_delta(self):
        rows = _history([
            _row(2, 3, impressions=0),
            _row(1, 4, impressions=900, rebasedFields=["impressions"]),
        ])
        assert rows[1]["deltas"]["linkedin"]["impressions"] is None

    def test_unbound_platform_rows_are_skipped(self):
        rows = _history([
            _row(1, 0, likes=1),
            {"date": _utc_day(1), "platform": "tiktok", "ageDays": 0, "likes": 99, "isBoundPlatform": False},
        ])
        assert set(rows[0]["cumulative"]) == {"linkedin"}

    def test_carried_forward_fields_are_named(self):
        rows = _history([_row(1, 0, likes=3, degradedFields=["likes"])])
        assert rows[0]["unreadableFields"] == {"linkedin": ["likes"]}
