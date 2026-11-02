"""The last few tool calls each user made, for `report_issue`.

When an AI reports a defect, what it says happened is its own account; the
calls before the report are ours. `server._reporting_wrapper` records every
call here, and `report_issue` attaches the user's trail to the report so the
email shows which tool answered what, with no PostHog query.

Held in this instance's memory: a user's session usually stays on one
instance, and a trail lost to a cold start or a second instance only makes a
report less detailed. Bounded per user and in users, so it cannot grow the
heap. Arguments go through `mcp_sdk.scrub` (credentials removed, text cut).
"""

from __future__ import annotations

import json
import threading
import time
from collections import OrderedDict, deque
from datetime import datetime, timezone
from typing import Any

from app.analytics import mcp_sdk

PER_USER = 10
MAX_USERS = 2_000
TTL_SECONDS = 60 * 60
_ARGS_LIMIT = 400

_lock = threading.Lock()
_trails: OrderedDict[str, deque[dict[str, Any]]] = OrderedDict()


def _args_summary(kwargs: dict[str, Any]) -> str | None:
    if not kwargs:
        return None
    try:
        text = json.dumps(mcp_sdk.scrub(kwargs), default=str, ensure_ascii=False)
    except Exception:
        # error-reporting: log-only — an argument we cannot serialize just leaves the line out.
        return None
    return text if len(text) <= _ARGS_LIMIT else text[:_ARGS_LIMIT] + "…"


def record(user_id: str | None, tool: str, kwargs: dict[str, Any], *, ok: bool,
           code: str | None = None, message: str | None = None) -> None:
    """Append one call to the user's trail."""
    if not user_id:
        return
    entry = {
        "tool": tool,
        "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "ok": ok,
        "code": code,
        "message": (message or None) and message[:300],
        "args": _args_summary(kwargs),
        "_ts": time.monotonic(),
    }
    with _lock:
        trail = _trails.pop(user_id, None)
        if trail is None:
            trail = deque(maxlen=PER_USER)
        trail.append(entry)
        _trails[user_id] = trail
        while len(_trails) > MAX_USERS:
            _trails.popitem(last=False)


def trail_for(user_id: str | None) -> list[dict[str, Any]]:
    """The user's recent calls from the last hour, oldest first, without internals."""
    if not user_id:
        return []
    cutoff = time.monotonic() - TTL_SECONDS
    with _lock:
        entries = list(_trails.get(user_id) or ())
    return [{k: v for k, v in e.items() if k != "_ts"} for e in entries if e["_ts"] >= cutoff]


def clear() -> None:
    """Tests only."""
    with _lock:
        _trails.clear()
