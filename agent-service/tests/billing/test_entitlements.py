"""Pro access for the daily caps, the twin of test/unit/entitlements.test.ts."""

from datetime import datetime, timedelta, timezone

from app.billing.entitlements import has_pro_access

NOW = datetime(2026, 11, 1, 12, tzinfo=timezone.utc)
NOW_MS = NOW.timestamp() * 1000


def test_trial_gives_pro_until_it_ends():
    assert has_pro_access({"proTrialEndsAt": NOW + timedelta(days=3)}, NOW_MS)
    assert not has_pro_access({"proTrialEndsAt": NOW}, NOW_MS)
    assert not has_pro_access({"proTrialEndsAt": NOW - timedelta(days=1)}, NOW_MS)


def test_live_subscription_gives_pro_including_past_due():
    for status in ("active", "trialing", "past_due"):
        assert has_pro_access({"proSubscriptionId": "sub_1", "proStatus": status}, NOW_MS)


def test_ended_or_missing_subscription_is_not_pro():
    for status in ("canceled", "unpaid", "incomplete", "incomplete_expired", ""):
        assert not has_pro_access({"proSubscriptionId": "sub_1", "proStatus": status}, NOW_MS)
    assert not has_pro_access({"proStatus": "active"}, NOW_MS)
    assert not has_pro_access({}, NOW_MS)


def test_naive_datetime_reads_as_utc():
    naive = (NOW + timedelta(hours=1)).replace(tzinfo=None)
    assert has_pro_access({"proTrialEndsAt": naive}, NOW_MS)
