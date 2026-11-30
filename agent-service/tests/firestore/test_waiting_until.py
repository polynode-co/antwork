"""A YouTube upload waiting for the daily upload reset is not a failure (#3493).

`recentFailures` carries `waitingUntil` for it, as `waitingUntil` in
src/lib/posts/our-side-failure.ts does for the attention view.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.firestore import posts


def _post(**mark):
    now = datetime.now(timezone.utc)
    data = {
        "status": "failed",
        "ourSideFailure": {
            "firstAt": now - timedelta(hours=1),
            "attempts": 0,
            "kind": "youtube_upload_quota",
            "retryAfter": now + timedelta(hours=5),
        },
    }
    data["ourSideFailure"].update(mark)
    return data


def test_waiting_post_has_its_reset_time():
    data = _post()
    assert posts._waiting_until(data) == data["ourSideFailure"]["retryAfter"].isoformat()


def test_not_waiting_once_published_or_for_another_kind():
    assert posts._waiting_until({**_post(), "status": "published"}) is None
    assert posts._waiting_until(_post(kind=None)) is None
    assert posts._waiting_until({"status": "failed"}) is None


def test_not_waiting_past_the_three_day_window():
    old = datetime.now(timezone.utc) - timedelta(days=3, minutes=1)
    assert posts._waiting_until(_post(firstAt=old)) is None


def test_linkedin_share_limit_hold_waits_for_its_one_send():
    # #3628: refused for LinkedIn's daily share limit, sent again 24 hours later.
    now = datetime.now(timezone.utc)
    data = _post(kind="linkedin_share_limit", firstAt=now - timedelta(hours=2), retryAfter=now + timedelta(hours=22))
    assert posts._waiting_until(data) == data["ourSideFailure"]["retryAfter"].isoformat()


def test_linkedin_share_limit_hold_stops_waiting_past_its_window():
    now = datetime.now(timezone.utc)
    data = _post(kind="linkedin_share_limit", firstAt=now - timedelta(hours=31), retryAfter=now - timedelta(hours=7))
    assert posts._waiting_until(data) is None
