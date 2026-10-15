"""A null in an engagement series is not a zero.

The history tools used to read `m.get(field, 0) or 0`, which collapsed three
different facts into the number 0: the platform earned nothing that day, the
platform does not report that field at all, and there is no rollup for that day.
A chart drawn from those rows shows a confident flat line at zero across gaps
the product never measured — and `get_performance`, on the same data, correctly
shows blanks. Two surfaces disagreeing about the same posts is how a reader
learns to trust neither.
"""

from __future__ import annotations

from app.mcp.server import _metric_or_none


class TestMetricOrNone:
    def test_measured_values_pass_through(self):
        src = {"likes": 7, "impressions": 0}
        assert _metric_or_none(src, "likes") == 7
        # A REAL zero survives. The platform said zero, so we say zero.
        assert _metric_or_none(src, "impressions") == 0

    def test_missing_field_is_none_not_zero(self):
        assert _metric_or_none({"likes": 3}, "shares") is None

    def test_missing_source_is_none(self):
        # The platform had no entry for this day at all.
        assert _metric_or_none(None, "likes") is None
        assert _metric_or_none({}, "likes") is None

    def test_non_numeric_is_none(self):
        assert _metric_or_none({"likes": "12"}, "likes") is None
        assert _metric_or_none({"likes": None}, "likes") is None

    def test_bool_is_not_a_metric(self):
        # bool is an int subclass in Python; True must not read as 1 engagement.
        assert _metric_or_none({"likes": True}, "likes") is None

    def test_float_survives(self):
        assert _metric_or_none({"rate": 1.5}, "rate") == 1.5


class TestSchemaAdmitsNulls:
    def test_every_history_column_is_nullable(self):
        """`_to_tabular` declares NULLABLE; that promise now has to hold."""
        from app.mcp.server import _ENGAGEMENT_HISTORY_FIELDS, _to_tabular

        payload = _to_tabular(_ENGAGEMENT_HISTORY_FIELDS, [])
        assert all(f["mode"] == "NULLABLE" for f in payload["schema"]["fields"])

    def test_reach_basis_and_degraded_are_carried(self):
        """Without these two columns the numbers cannot be read correctly:
        one says what `impressions` counts, the other says which zeros are
        artefacts rather than measurements."""
        from app.mcp.server import _ENGAGEMENT_HISTORY_FIELDS

        names = [name for name, _ in _ENGAGEMENT_HISTORY_FIELDS]
        assert "reachBasis" in names
        assert "degraded" in names

    def test_absent_row_yields_nulls_not_zeros(self):
        """End to end through the encoder: a row built from a missing platform
        must serialise as nulls."""
        from app.mcp.server import _ENGAGEMENT_HISTORY_FIELDS, _to_tabular

        row = {
            "date": "2026-08-30",
            "platform": "linkedin",
            "likes": _metric_or_none(None, "likes"),
            "comments": _metric_or_none(None, "comments"),
            "shares": _metric_or_none(None, "shares"),
            "impressions": _metric_or_none(None, "impressions"),
            "reachBasis": None,
            "degraded": None,
        }
        out = _to_tabular(_ENGAGEMENT_HISTORY_FIELDS, [row])["rows"][0]
        assert out["likes"] is None
        assert out["impressions"] is None
        assert 0 not in out.values()


class TestAwaitingPermissionColumns:
    def test_every_metric_table_names_withheld_fields(self):
        """Instagram/Threads fields Meta has not released are null, with the reason in a column."""
        from app.mcp.server import _ENGAGEMENT_HISTORY_FIELDS, _GET_PERFORMANCE_FIELDS, _POST_HISTORY_FIELDS

        for fields in (_GET_PERFORMANCE_FIELDS, _ENGAGEMENT_HISTORY_FIELDS, _POST_HISTORY_FIELDS):
            assert ("awaitingPermission", "STRING") in fields
