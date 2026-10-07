"""URL-fetch rate limit (`app/mcp/rate_limit.py`)."""

from app.mcp.rate_limit import SlidingWindowLimiter


def test_allows_up_to_the_limit_then_refuses():
    lim = SlidingWindowLimiter(limit=3, window_seconds=60)
    assert [lim.retry_after("u", now=t) for t in (0, 1, 2)] == [0, 0, 0]
    assert lim.retry_after("u", now=3) == 57


def test_window_slides():
    lim = SlidingWindowLimiter(limit=2, window_seconds=10)
    lim.retry_after("u", now=0)
    lim.retry_after("u", now=5)
    assert lim.retry_after("u", now=9) > 0
    assert lim.retry_after("u", now=10) == 0


def test_users_are_independent():
    lim = SlidingWindowLimiter(limit=1, window_seconds=60)
    assert lim.retry_after("a", now=0) == 0
    assert lim.retry_after("b", now=0) == 0
    assert lim.retry_after("a", now=1) > 0


def test_refused_hits_do_not_extend_the_wait():
    lim = SlidingWindowLimiter(limit=1, window_seconds=10)
    lim.retry_after("u", now=0)
    for t in range(1, 10):
        lim.retry_after("u", now=t)
    assert lim.retry_after("u", now=10) == 0
