"""Per-user sliding-window limits for tools that make us fetch things.

`add_media(url=...)` turns one tool call into one outbound HTTP request of the
caller's choosing, so an unlimited one would let anyone port-scan through us.

Only fetches that store nothing count (`release` gives the slot back for one
that stored a file): a scan's fetches all fail, a migration's all succeed. A flat count stopped a user moving a library of videos in from another scheduler, while a scanner would have been no slower without it. The slot is
taken before the fetch and returned after, so parallel calls cannot all slip
past an empty count. `add_media(urls=[...])` takes one slot per link it
fetches, as that many single calls would, but skips the rest of a host that
answered 401/403, so one blocking host costs one slot, not a carousel's worth.

Per instance, in memory: Cloud Run may run several, so the effective limit is
a multiple of this. That is fine — the point is to make a scan through us slow,
not to meter anyone exactly.
"""

from __future__ import annotations

import threading
import time
from collections import deque


class SlidingWindowLimiter:
    def __init__(self, limit: int, window_seconds: float, max_keys: int = 10_000):
        self.limit = limit
        self.window = window_seconds
        self.max_keys = max_keys
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def retry_after(self, key: str, now: float | None = None) -> float:
        """Record a hit for *key*; return 0 if allowed, else seconds to wait."""
        now = time.monotonic() if now is None else now
        with self._lock:
            if len(self._hits) >= self.max_keys and key not in self._hits:
                self._hits.clear()
            hits = self._hits.setdefault(key, deque())
            while hits and now - hits[0] >= self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                return self.window - (now - hits[0])
            hits.append(now)
            return 0.0

    def release(self, key: str) -> None:
        """Give back the newest hit for *key*: the call it was taken for is not counted."""
        with self._lock:
            hits = self._hits.get(key)
            if hits:
                hits.pop()

    def peek(self, key: str, now: float | None = None) -> float:
        """Seconds to wait if *key* is already over the limit; records nothing."""
        now = time.monotonic() if now is None else now
        with self._lock:
            hits = self._hits.get(key)
            if not hits:
                return 0.0
            while hits and now - hits[0] >= self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                return self.window - (now - hits[0])
            return 0.0


# 20 URL fetches that stored nothing (failed, refused, not a file) per user per
# 10 minutes. A fetch that stored a file, or a reused link, does not count.
url_fetch_limiter = SlidingWindowLimiter(limit=20, window_seconds=600)

# 120 direct uploads (`PUT /uploads/{token}`) that stored nothing per user per
# 10 minutes. Each one needs a ticket from `add_media(upload=...)`; an upload
# that stored a file gives its slot back (as a URL fetch does), because the
# plan's media storage (`checkMediaStorage`) already bounds what succeeds. A
# flat 30 was too few for uploading carousels and week-long plans.
upload_limiter = SlidingWindowLimiter(limit=120, window_seconds=600)
