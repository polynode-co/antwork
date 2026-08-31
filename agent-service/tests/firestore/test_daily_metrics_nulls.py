"""`get_workspace_daily_metrics` must not invent days it did not measure.

The series builder used to substitute `empty_metrics()` — a full set of zeros —
for every platform on every date with no rollup document. That is the single
largest source of fabricated data in the analytics path: most dates have no
document for most platforms, because a post is only snapshotted while it is
inside the refresh horizon and due under its tier.
"""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from app.firestore import workspace as ws


def _doc(data: dict):
    d = MagicMock()
    d.to_dict.return_value = data
    d.id = data.get("date")
    return d


def _run(docs: list[dict], days: int = 3):
    db = MagicMock()
    (
        db.collection.return_value.document.return_value.collection.return_value
        .where.return_value.where.return_value.stream.return_value
    ) = [_doc(d) for d in docs]
    with patch.object(ws, "get_db", return_value=db):
        return ws.get_workspace_daily_metrics("ws1", days=days)


class TestNoFabricatedZeros:
    def test_platform_absent_on_a_day_is_none(self):
        """The load-bearing case: linkedin reported, x did not."""
        latest = _run([
            {"date": "2026-08-30", "platforms": {"linkedin": {"likes": 4}, "x": {"likes": 1}}},
            {"date": "2026-08-31", "platforms": {"linkedin": {"likes": 2}}},
        ])
        day = next(d for d in latest["series"] if d["date"] == "2026-08-31")
        assert day["platforms"]["linkedin"] == {"likes": 2}
        # Not {} and not zeros — we simply did not measure x that day.
        assert day["platforms"]["x"] is None

    def test_totals_still_sum_what_was_measured(self):
        latest = _run([
            {"date": "2026-08-30", "platforms": {"linkedin": {"likes": 4}}, "totals": {"likes": 4}},
            {"date": "2026-08-31", "platforms": {"linkedin": {"likes": 2}}, "totals": {"likes": 2}},
        ])
        assert latest["platformTotals"]["linkedin"]["likes"] == 6
        assert latest["rangeTotals"]["likes"] == 6

    def test_mixed_basis_day_nulls_the_range_impressions(self):
        """A window containing a mixed-basis day has no impressions total.

        `add_into` reads that day's null as 0, which would silently UNDERSTATE
        the range rather than refuse it — worse than being wrong loudly.
        """
        latest = _run([
            {
                "date": "2026-08-31",
                "platforms": {"linkedin": {"impressions": 10}, "tiktok": {"impressions": 90}},
                "totals": {"likes": 1, "impressions": None},
                "mixedBases": True,
            },
        ])
        assert latest["mixedBases"] is True
        assert latest["rangeTotals"]["impressions"] is None
        # Homogeneous counters are unaffected.
        assert latest["rangeTotals"]["likes"] == 1

    def test_basis_and_provenance_are_surfaced(self):
        latest = _run([
            {
                "date": "2026-08-31",
                "platforms": {"linkedin": {"likes": 2}},
                "totals": {"likes": 2},
                "basis": {"linkedin": "impressions"},
                "degraded": {"linkedin": ["impressions"]},
                "rebased": {"linkedin": ["shares"]},
            },
        ])
        assert latest["basisByPlatform"]["linkedin"] == "impressions"
        day = latest["series"][-1]
        assert day["degraded"] == {"linkedin": ["impressions"]}
        assert day["rebased"] == {"linkedin": ["shares"]}

    def test_seeded_rollups_are_still_ignored(self):
        """Demo seed data must not re-enter through the new code path.

        The window still yields one entry per date — existing behaviour, and
        right, because "no data for this day" is itself worth returning. What
        matters is that the seeded 99 appears nowhere, and that the empty days
        carry no platforms and no totals rather than a set of zeros.
        """
        latest = _run([
            {"date": "2026-08-31", "platforms": {"linkedin": {"likes": 99}}, "seededAt": "x"},
        ])
        assert latest["platforms"] == []
        assert all(d["platforms"] == {} and d["totals"] is None for d in latest["series"])
        assert latest["platformTotals"] == {}
