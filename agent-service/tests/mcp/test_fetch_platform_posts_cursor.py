"""`fetch_platform_posts(cursor=...)` pages back through own posts (#3366).

Instagram and TikTok entries carry `nextCursor` while the account has older
posts (`fetchWorkspacePlatformPosts`, tested in
`test/unit/own-posts-paging.test.ts`); the tool sends a cursor on to the
internal platform-posts route and returns the entries as the route gave them.
"""

from __future__ import annotations

import copy

from app.mcp import context, nextjs_client, server


async def _run(monkeypatch, answer, **args):
    context.set_user_context("u1", ["read"])
    calls = []

    async def resolve(_w=None):
        return "ws-a"

    async def ident(payload, _wid, **_k):
        return payload

    def route(wid, *, actor_id, **selection):
        calls.append(selection)
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", ident)
    monkeypatch.setattr(server, "_with_first_draft_hint", ident)
    monkeypatch.setattr(server, "cache_social_accounts", lambda *_a: None)
    monkeypatch.setattr(nextjs_client, "platform_posts", route)
    return await server.fetch_platform_posts(**args), calls


def _entry(account_id, platform, n, next_cursor=None):
    entry = {
        "accountId": account_id,
        "platform": platform,
        "accountName": "Brand",
        "accountHandle": "brand",
        "posts": [{"id": "", "text": f"post {i}"} for i in range(n)],
        "postCount": n,
    }
    if next_cursor:
        entry["nextCursor"] = next_cursor
    return entry


async def test_the_first_page_carries_each_paging_accounts_cursor(monkeypatch):
    answer = {
        "accounts": [
            _entry("acc-ig", "instagram", 25, "ig-cursor"),
            _entry("acc-tt", "tiktok", 25, "tt-cursor"),
            _entry("acc-fb", "facebook", 10),
        ],
        "totalPosts": 60,
        "activeAccounts": [],
    }
    out, calls = await _run(monkeypatch, answer, max_posts=25)
    assert calls == [{"maxPosts": 25}]
    by_id = {e["accountId"]: e for e in out["accounts"]}
    assert by_id["acc-ig"]["nextCursor"] == "ig-cursor"
    assert by_id["acc-tt"]["nextCursor"] == "tt-cursor"
    assert "nextCursor" not in by_id["acc-fb"]


async def test_a_cursor_reads_the_next_page_and_the_last_has_none(monkeypatch):
    answer = {"accounts": [_entry("acc-tt", "tiktok", 2)], "totalPosts": 2, "activeAccounts": []}
    out, calls = await _run(monkeypatch, answer, cursor="tt-cursor", max_posts=25)
    assert calls == [{"maxPosts": 25, "cursor": "tt-cursor"}]
    assert out["accounts"][0]["postCount"] == 2
    assert "nextCursor" not in out["accounts"][0]


async def test_a_cursor_goes_with_its_account_id(monkeypatch):
    answer = {"accounts": [_entry("acc-ig", "instagram", 5)], "totalPosts": 5, "activeAccounts": []}
    _out, calls = await _run(monkeypatch, answer, account_id="acc-ig", cursor="ig-cursor")
    assert calls == [{"accountId": "acc-ig", "maxPosts": 10, "cursor": "ig-cursor"}]


async def test_a_cursor_no_read_returned_is_an_argument_error(monkeypatch):
    refusal = nextjs_client.InternalRefusal({"error": "invalid_cursor", "message": "cursor is not one this account's read returned."})
    out, _calls = await _run(monkeypatch, refusal, cursor="garbage")
    assert out == {"error": "invalid_arguments", "message": "cursor is not one this account's read returned."}


async def test_a_cursor_with_a_search_is_refused_without_a_call(monkeypatch):
    out, calls = await _run(
        monkeypatch, AssertionError("no call expected"), source="search", platform="x", query="ai", cursor="ig-cursor"
    )
    assert out == {"error": "invalid_arguments", "message": 'cursor goes with source="own".'}
    assert calls == []
