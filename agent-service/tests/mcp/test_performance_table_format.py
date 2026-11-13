"""get_performance(format="table"): flat rows for a dashboard or a sheet.

Agents copy numbers into dashboards and weekly reports; the full report made
them dig the counters out of `rows`, `metricCells` and the follower table.
"""

from __future__ import annotations

import copy

from app.mcp import nextjs_client, server

SHEET = {
    "format": "table",
    "window": {"from": "2026-11-02T00:00:00.000Z", "to": "2026-11-09T10:00:00.000Z"},
    "columns": ["postId", "account", "platform", "publishedAt", "url", "likes"],
    "rows": [{"postId": "p1", "account": "Acme", "platform": "instagram", "publishedAt": "2026-11-03T09:00:00.000Z",
              "url": "https://instagram.com/p/x", "likes": 12}],
    "rowCount": 1,
    "followerColumns": ["accountId", "account", "platform", "followers", "change", "from", "to"],
    "followers": [{"accountId": "acc1", "account": "Acme", "platform": "instagram", "followers": 1200, "change": 15,
                   "from": "2026-11-02", "to": "2026-11-09"}],
    "note": "null means not measured",
}


def _env(monkeypatch):
    seen: dict = {}

    async def resolve(_w=None):
        return "ws1"

    async def stamp(payload, _wid, **_):
        return {**payload, "stamped": True}

    def table(wid, **kwargs):
        seen.update(kwargs)
        return copy.deepcopy(SHEET)

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(nextjs_client, "performance_table", table)
    return seen


async def test_table_format_asks_for_the_sheet_not_the_report(monkeypatch):
    seen = _env(monkeypatch)
    result = await server.get_performance(format="table", days=7, platform="instagram")
    assert seen["sheet"] is True and "report" not in seen
    assert seen["days"] == 7 and seen["platform"] == "instagram"
    assert result["format"] == "table" and result["rows"][0]["url"] == "https://instagram.com/p/x"
    assert result["followers"][0]["change"] == 15 and result["stamped"] is True


async def test_default_asks_for_the_report_as_series(monkeypatch):
    seen = _env(monkeypatch)
    await server.get_performance(days=7)
    assert seen["report"] is True and seen["series"] is True and "sheet" not in seen
    seen.clear()
    await server.get_performance(days=7, format="series")
    assert seen["report"] is True and seen["series"] is True


async def test_rows_asks_for_the_long_tables(monkeypatch):
    seen = _env(monkeypatch)
    await server.get_performance(days=7, format="rows")
    assert seen["report"] is True and seen["series"] is False


async def test_unknown_format_and_post_id_are_refused(monkeypatch):
    _env(monkeypatch)
    bad = await server.get_performance(format="csv")
    assert bad["error"] == "invalid_arguments"
    both = await server.get_performance(format="table", post_id="p1")
    assert both["error"] == "invalid_arguments" and "post_id" in both["message"]
    rows = await server.get_performance(format="rows", post_id="p1")
    assert rows["error"] == "invalid_arguments" and 'format="rows"' in rows["message"]


def test_the_client_sends_format_table(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append(payload) or {})
    nextjs_client.performance_table("ws1", actor_id="u1", days=7, limit=5, sheet=True)
    assert sent == [{"actorId": "u1", "days": 7, "limit": 5, "format": "table"}]


def test_the_client_sends_format_series_with_the_report(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append(payload) or {})
    nextjs_client.performance_table("ws1", actor_id="u1", days=7, limit=5, report=True, series=True)
    assert sent == [{"actorId": "u1", "days": 7, "limit": 5, "report": True, "format": "series"}]
