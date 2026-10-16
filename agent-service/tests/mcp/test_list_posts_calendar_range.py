"""`list_posts(group_by_day=True)`'s default range opens on the current week.

Folded in from `get_calendar` (2026-10-16), range rules unchanged.

The grid shows a whole week, and a range that started today left the days
already gone reading "No posts" even when something went out on them.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

from app.mcp import server
from app.mcp.context import set_user_context


def _run(monkeypatch, **kwargs):
    async def fake_wid(_):
        return "ws1"

    async def passthrough(payload, *_a, **_k):
        return payload

    monkeypatch.setattr(server, "_resolve_wid", fake_wid)
    monkeypatch.setattr(server, "get_workspace_posts", lambda *_a, **_k: [])
    monkeypatch.setattr(server, "_stamp_connections", passthrough)
    set_user_context("u1", ["read"])
    return asyncio.run(server.list_posts(group_by_day=True, **kwargs))


def test_default_starts_on_monday_and_runs_30_days_past_today(monkeypatch):
    today = datetime.now(timezone.utc)
    result = _run(monkeypatch)
    monday = (today - timedelta(days=today.weekday())).strftime("%Y-%m-%d")
    assert result["dateRange"]["from"] == monday
    assert result["dateRange"]["to"] == (today + timedelta(days=30)).strftime("%Y-%m-%d")


def test_explicit_from_keeps_the_old_30_day_window(monkeypatch):
    result = _run(monkeypatch, date_from="2026-03-24")
    assert result["dateRange"] == {"from": "2026-03-24", "to": "2026-04-23"}
