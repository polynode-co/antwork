"""Simple in-memory TTL cache for fetched platform posts."""

from __future__ import annotations

import time
from typing import Any

_TTL = 300  # 5 minutes
_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}


def get(
    workspace_id: str, account_id: str, min_count: int = 0
) -> list[dict[str, Any]] | None:
    """Return cached posts or None if expired, missing, or too few.

    `min_count` matters because callers ask for different depths against one
    key: the recent-posts surfaces want a handful, drafting context wants
    enough history to read a voice from. Without it, whichever caller warmed
    the cache first decided how much every later caller got — so a drafting
    call could silently be handed three posts because a calendar surface ran
    first. A short entry is treated as a miss and refetched.
    """
    key = f"{workspace_id}:{account_id}"
    entry = _cache.get(key)
    if entry is None:
        return None
    ts, posts = entry
    if time.monotonic() - ts > _TTL:
        _cache.pop(key, None)
        return None
    if len(posts) < min_count:
        return None
    return posts


def put(workspace_id: str, account_id: str, posts: list[dict[str, Any]]) -> None:
    """Store posts in cache."""
    key = f"{workspace_id}:{account_id}"
    _cache[key] = (time.monotonic(), posts)
