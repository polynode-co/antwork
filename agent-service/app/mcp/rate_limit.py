"""Per-user sliding-window limits for tools that make us fetch things.

`add_media(url=...)` turns one tool call into one outbound HTTP request of the
caller's choosing, so an unlimited one would let anyone port-scan through us.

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


# 20 URL uploads per user per 10 minutes.
url_fetch_limiter = SlidingWindowLimiter(limit=20, window_seconds=600)

# 30 direct uploads (`PUT /uploads/{token}`) per user per 10 minutes. Each one
# needs a ticket from `add_media(upload=...)`, so this only slows a client
# replaying fresh tickets as fast as it can mint them.
upload_limiter = SlidingWindowLimiter(limit=30, window_seconds=600)
