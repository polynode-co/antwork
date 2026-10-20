"""Follower counts over MCP, with no new tool.

`list_social_accounts` carries each account's latest count and 30-day change;
`get_engagement_history` adds a separate `followers` table and leaves its
engagement rows alone.
"""

from __future__ import annotations

from unittest.mock import patch

from app.mcp import server

WID = "ws-1"
ACCOUNTS = [
    {"id": "a1", "platform": "instagram", "accountName": "Acme IG"},
    {"id": "a2", "platform": "threads", "accountName": "Acme Threads"},
]


def _passthrough(payload, *_a, **_k):
    return payload


async def test_list_social_accounts_attaches_follower_summaries():
    summaries = {
        "a1": {"count": 130, "asOf": "2026-10-20", "change": 30, "changeSince": "2026-09-21"},
        "a2": {"count": None, "state": "awaiting_permission", "reason": "awaiting_review"},
    }
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_workspace_social_accounts", side_effect=lambda _w: [dict(a) for a in ACCOUNTS]),
        patch.object(server, "get_follower_summaries", side_effect=lambda ids, **_k: summaries) as read,
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
        patch.object(server, "_with_first_draft_hint", side_effect=_passthrough),
        patch.object(server, "get_user_id", return_value="u1"),
    ):
        out = await server.list_social_accounts()
    read.assert_called_once()
    assert read.call_args.args[0] == ["a1", "a2"]
    by_id = {a["id"]: a for a in out["accounts"]}
    assert by_id["a1"]["followers"]["count"] == 130
    assert by_id["a2"]["followers"] == summaries["a2"]


async def test_list_social_accounts_survives_a_failed_follower_read():
    def boom(*_a, **_k):
        raise RuntimeError("index missing")

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_workspace_social_accounts", side_effect=lambda _w: [dict(a) for a in ACCOUNTS]),
        patch.object(server, "get_follower_summaries", side_effect=boom),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
        patch.object(server, "_with_first_draft_hint", side_effect=_passthrough),
        patch.object(server, "get_user_id", return_value="u1"),
    ):
        out = await server.list_social_accounts()
    assert out["totalCount"] == 2
    assert all("followers" not in a for a in out["accounts"])


async def test_engagement_history_adds_a_followers_table_beside_its_rows():
    daily = {
        "series": [{"date": "2026-10-20", "platforms": {"instagram": {"likes": 3}}, "totals": {"likes": 3}}],
        "platforms": ["instagram"],
    }
    follower_rows = [
        {"date": "2026-10-20", "accountId": "a1", "accountName": "Acme IG", "platform": "instagram",
         "followers": 130, "dailyChange": 2, "approximate": None, "unavailableReason": None},
    ]
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_workspace_daily_metrics", side_effect=lambda *_a, **_k: daily),
        patch.object(server, "peek_social_accounts", return_value=ACCOUNTS),
        patch.object(server, "get_workspace_follower_history", side_effect=lambda *_a, **_k: follower_rows) as hist,
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
    ):
        out = await server.get_engagement_history(days=7)

    assert hist.call_args.kwargs["days"] == 7
    # The engagement table is untouched: its own schema, its own rows.
    assert "followers" not in [f["name"] for f in out["schema"]["fields"]]
    assert out["rowCount"] == len(out["rows"])
    table = out["followers"]
    assert [f["name"] for f in table["schema"]["fields"]] == [
        "date", "accountId", "accountName", "platform", "followers",
        "dailyChange", "approximate", "unavailableReason",
    ]
    assert table["rowCount"] == 1
    assert table["rows"][0]["followers"] == 130


async def test_engagement_history_without_daily_data_still_has_followers():
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_workspace_daily_metrics", side_effect=lambda *_a, **_k: {"series": [], "platforms": []}),
        patch.object(server, "peek_social_accounts", return_value=ACCOUNTS),
        patch.object(server, "get_workspace_follower_history", side_effect=lambda *_a, **_k: []),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
    ):
        out = await server.get_engagement_history()
    assert "message" in out
    assert out["followers"]["rowCount"] == 0
