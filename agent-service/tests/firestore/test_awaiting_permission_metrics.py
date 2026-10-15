"""A field the platform has never released must not reach the model as 0.

Instagram and Threads withhold views, reach, saves and shares from a token
without the insights permission. The refresh stores a placeholder 0 and
lists the field in `degradedFields`. Read as a number, that told a user who had published for weeks that none of their posts was ever seen.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from app.firestore import posts

AWAITING = posts.AWAITING_PLATFORM_PERMISSION


def _ig(**over):
    pm = {
        "metrics": {"likes": 14, "comments": 3, "shares": 0, "impressions": 0, "saves": 0, "reach": 0},
        "degradedFields": ["shares", "impressions", "saves", "reach"],
    }
    pm.update(over)
    return pm


class TestNeverMeasuredFields:
    def test_placeholder_zero_on_instagram(self):
        assert posts.never_measured_fields("instagram", _ig()) == ["shares", "impressions", "saves", "reach"]

    def test_a_carried_real_reading_is_not_withheld(self):
        pm = _ig(metrics={"likes": 1, "comments": 0, "shares": 0, "impressions": 820})
        assert "impressions" not in posts.never_measured_fields("instagram", pm)

    def test_only_permission_pending_platforms(self):
        assert posts.never_measured_fields("linkedin", _ig()) == []
        assert posts.never_measured_fields("threads", _ig())


class TestSummaries:
    def test_withheld_fields_are_null_out_of_totals_and_named(self):
        summary, per = posts.summarize_platform_metrics({"instagram": _ig()}, "instagram")
        assert summary["impressions"] is None
        assert summary["shares"] is None
        assert summary["likes"] == 14
        assert summary["unavailableFields"]["impressions"] == AWAITING
        assert "unreadableFields" not in summary
        assert per["instagram"]["impressions"] is None
        assert per["instagram"]["unavailableFields"]["reach"] == AWAITING

    def test_a_real_failed_read_stays_unreadable(self):
        summary, _ = posts.summarize_platform_metrics(
            {"linkedin": {"metrics": {"likes": 3, "comments": 0, "shares": 0, "impressions": 0},
                          "degradedFields": ["impressions"]}},
            "linkedin",
        )
        assert summary["impressions"] == 0
        assert summary["unreadableFields"] == ["impressions"]
        assert "unavailableFields" not in summary


def _history(rows):
    def _doc(data):
        d = MagicMock()
        d.to_dict.return_value = data
        return d

    db = MagicMock()
    db.collection.return_value.document.return_value.get.return_value.exists = True
    db.collection.return_value.where.return_value.order_by.return_value.stream.return_value = [_doc(r) for r in rows]
    with patch.object(posts, "get_db", return_value=db):
        return posts.get_post_metrics_history("p1", days=None)


def _day(offset):
    return (datetime.now(timezone.utc) - timedelta(days=offset)).strftime("%Y-%m-%d")


class TestHistory:
    def test_withheld_cells_are_null_with_the_reason(self):
        rows = _history([
            {"date": _day(2), "platform": "instagram", "ageDays": 0, "likes": 10, "impressions": 0,
             "degradedFields": ["impressions"]},
            {"date": _day(1), "platform": "instagram", "ageDays": 1, "likes": 14, "impressions": 0,
             "degradedFields": ["impressions"]},
        ])
        last = rows[-1]
        assert last["cumulative"]["instagram"]["impressions"] is None
        assert last["deltas"]["instagram"]["impressions"] is None
        assert last["deltas"]["instagram"]["likes"] == 4
        assert last["awaitingPermissionFields"] == {"instagram": ["impressions"]}
        assert "unreadableFields" not in last
