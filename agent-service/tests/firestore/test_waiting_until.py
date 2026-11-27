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
