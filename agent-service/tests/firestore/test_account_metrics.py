"""Follower counts from `account_metric_snapshots`: growth and the daily table.

`followers: None`. Neither the summary nor the table may turn that into a 0,
and growth is measured between two COUNTED days only.
"""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from app.firestore import account_metrics as am


def _snap(date: str, followers: int | None, **extra):
    return {
        "accountId": extra.pop("accountId", "a1"),
        "platform": extra.pop("platform", "instagram"),
        "date": date,
        "followers": followers,
        "state": extra.pop("state", "measured" if followers is not None else "unreadable"),
        **extra,
    }


class TestSummary:
    def test_change_is_latest_minus_earliest_count(self):
        newest = [_snap("2026-10-20", 130), _snap("2026-10-19", 128)]
        oldest = [_snap("2026-09-21", None), _snap("2026-09-22", 100)]
        out = am.summarise_followers(newest, oldest)
        assert out == {"count": 130, "asOf": "2026-10-20", "change": 30, "changeSince": "2026-09-22"}

    def test_steps_over_a_refused_latest_day(self):
        out = am.summarise_followers([_snap("2026-10-20", None), _snap("2026-10-19", 50)], [_snap("2026-10-01", 40)])
        assert out["count"] == 50 and out["asOf"] == "2026-10-19" and out["change"] == 10

    def test_one_counted_day_has_no_change_rather_than_zero(self):
        out = am.summarise_followers([_snap("2026-10-20", 7)], [_snap("2026-10-20", 7)])
        assert out["count"] == 7
        assert out["change"] is None
        assert "changeSince" not in out

    def test_no_count_carries_the_state_and_reason(self):
        newest = [_snap("2026-10-20", None, state="awaiting_permission", reason="awaiting_review")]
        assert am.summarise_followers(newest, []) == {
            "count": None,
            "state": "awaiting_permission",
            "reason": "awaiting_review",
        }

    def test_nothing_yet_is_not_collected(self):
        assert am.summarise_followers([], []) == {"count": None, "state": "not_collected"}

    def test_rounded_counts_say_so(self):
        out = am.summarise_followers([_snap("2026-10-20", 12300, approximate=True)], [])
        assert out["approximate"] is True


class TestHistoryRows:
    ACCOUNTS = {
        "a1": {"id": "a1", "accountName": "Acme IG", "platform": "instagram"},
        "a2": {"id": "a2", "accountName": "Acme Threads", "platform": "threads"},
    }

    def test_one_row_per_date_and_account_with_daily_change(self):
        docs = [
            _snap("2026-10-02", 105),
            _snap("2026-10-01", 100),
            _snap("2026-10-03", None, reason="token_expired"),
            _snap("2026-10-04", 103),
            _snap("2026-10-01", None, accountId="a2", platform="threads",
                  state="awaiting_permission", reason="awaiting_review"),
            _snap("2026-10-01", 9, accountId="gone"),
        ]
        rows = am.follower_history_rows(docs, self.ACCOUNTS)
        assert [(r["date"], r["accountId"]) for r in rows] == [
            ("2026-10-01", "a1"), ("2026-10-01", "a2"), ("2026-10-02", "a1"),
            ("2026-10-03", "a1"), ("2026-10-04", "a1"),
        ]
        a1 = [r for r in rows if r["accountId"] == "a1"]
        assert [r["followers"] for r in a1] == [100, 105, None, 103]
        assert [r["dailyChange"] for r in a1] == [None, 5, None, -2]
        assert a1[2]["unavailableReason"] == "token_expired"
        threads = next(r for r in rows if r["accountId"] == "a2")
        assert threads["followers"] is None
        assert threads["unavailableReason"] == "awaiting_review"
        assert threads["accountName"] == "Acme Threads"


class TestReads:
    def test_no_accounts_reads_nothing(self):
        with patch.object(am, "get_db") as get_db:
            assert am.get_follower_summaries([]) == {}
        get_db.assert_not_called()

    def test_history_is_one_workspace_query(self):
        db = MagicMock()
        doc = MagicMock()
        doc.to_dict.return_value = _snap(am._day(0), 10)
        db.collection.return_value.where.return_value.where.return_value.where.return_value.stream.return_value = [doc]
        am._history_cache.clear()
        with patch.object(am, "get_db", return_value=db):
            rows = am.get_workspace_follower_history("ws1", [{"id": "a1", "accountName": "Acme"}], days=7)
        assert rows[0]["followers"] == 10
        db.collection.assert_called_once_with("account_metric_snapshots")
