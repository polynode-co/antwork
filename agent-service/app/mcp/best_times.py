"""Best times to post, for `get_post_context`.

Read from the Next.js app (`nextjs_client.best_times`), which computes them
with the same engine the composer's suggested times and the Analytics card
use (src/lib/best-times): the account's own posts blended with Antwork
accounts on the same network where enough of them posted, else the published
study the free tool shows. Each window says which of the three it rests on,
so the model never presents research as the user's own data.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.mcp import nextjs_client

logger = logging.getLogger(__name__)

_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
_BASIS = {
    "yours": "this account's own posts",
    "antwork": "Antwork accounts on this network",
    "common": "published research",
}


def _compact(best: dict) -> dict[str, Any]:
    windows = [
        {
            "day": _DAYS[w["day"]],
            "time": f"{int(w['hour']):02d}:00",
            "basis": w.get("basis", "common"),
        }
        for w in best.get("top") or []
        if isinstance(w, dict) and 0 <= int(w.get("day", -1)) < 7
    ]
    posts = int(best.get("basedOnPosts") or 0)
    return {
        "timezone": best.get("timezone") or "UTC",
        "basedOnPosts": posts,
        "windows": windows,
        "howToUse": (
            "Best windows, best first. Each `basis` says what it rests on ("
            + "; ".join(f"{k}: {v}" for k, v in _BASIS.items())
            + "). When the user asks to post at their best time, schedule_post at the next "
            "of these windows in `timezone`, and say what it is based on."
        ),
    }


async def for_accounts(workspace_id: str, account_ids: list[str]) -> dict[str, dict[str, Any]]:
    """`{accountId: bestTimes}`; empty when the app cannot be asked. Never raises:
    it enriches a drafting context and must not cost it."""
    if not account_ids:
        return {}
    try:
        data = await asyncio.to_thread(nextjs_client.best_times, workspace_id, account_ids)
    except Exception:
        # The agent -> Next.js internal boundary is ours.
        logger.exception("[best_times] internal best-times read failed")
        return {}
    raw = data.get("bestTimes") if isinstance(data, dict) else None
    if not isinstance(raw, dict):
        return {}
    return {aid: _compact(best) for aid, best in raw.items() if isinstance(best, dict)}
