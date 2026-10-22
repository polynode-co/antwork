"""Best times in get_post_context: the compact shape, and never costing the context."""

from __future__ import annotations

import asyncio
from unittest.mock import patch

from app.mcp import best_times, nextjs_client

RAW = {
    "bestTimes": {
        "acc-1": {
            "timezone": "Europe/Madrid",
            "basedOnPosts": 7,
            "top": [
                {"day": 1, "hour": 9, "score": 1.4, "basis": "yours"},
                {"day": 3, "hour": 18, "score": 1.2, "basis": "common"},
            ],
        }
    }
}


def test_windows_are_named_with_their_basis():
    with patch.object(nextjs_client, "best_times", return_value=RAW):
        out = asyncio.run(best_times.for_accounts("ws", ["acc-1"]))
    acc = out["acc-1"]
    assert acc["timezone"] == "Europe/Madrid"
    assert acc["basedOnPosts"] == 7
    assert acc["windows"] == [
        {"day": "Tuesday", "time": "09:00", "basis": "yours"},
        {"day": "Thursday", "time": "18:00", "basis": "common"},
    ]
    assert "published research" in acc["howToUse"]


def test_a_failed_read_returns_nothing_instead_of_raising():
    with patch.object(nextjs_client, "best_times", side_effect=RuntimeError("down")):
        assert asyncio.run(best_times.for_accounts("ws", ["acc-1"])) == {}
