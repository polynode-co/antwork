"""`fetch_platform_posts` answers from the engine's merge as it did from its own.

The accounts are selected, read and merged by `fetchWorkspacePlatformPosts`
(`src/lib/platforms/common/workspace-platform-posts.ts`) behind the internal
`workspace/[id]/platform-posts` route, each account read by the
`fetchPlatformPosts` the REST API uses. Until 2026-10-24 this service did the
selection, the LinkedIn-profile rule, the token filter, a five-minute cache
and the merge itself.

`test/fixtures/platform-posts-contract.json`: `expected` and `expectedCache`
were recorded here through that old code before it was deleted; `route` by
`test/unit/internal-platform-posts.test.ts`. This requires the tool, fed
`route`, to send `request`, answer `expected`, and leave the same accounts for
the connection stamps. The stamps and the first-draft hint are the agent's on
both paths and are stubbed.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from app.mcp import context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/platform-posts-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
CASES = FIXTURE["cases"]


def _sign(url):
    if not url or "firebasestorage.googleapis.com" not in url:
        return url
    return f"{url}{'&' if '?' in url else '?'}sig=test"


def _route_answer(case):
    route = case["route"]
    if route["status"] >= 400:
        return nextjs_client.InternalRefusal(route["body"])
    return route["body"]


async def _run(monkeypatch, case, answer):
    context.set_user_context("u1", ["read"])
    calls, cached = [], {}

    async def resolve(_w=None):
        return "ws-a"

    async def ident(payload, _wid, **_k):
        return payload

    def route(wid, *, actor_id, **selection):
        calls.append({"wid": wid, "actor": actor_id, **selection})
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", ident)
    monkeypatch.setattr(server, "_with_first_draft_hint", ident)
    monkeypatch.setattr(server, "ensure_firebase_token", _sign)
    monkeypatch.setattr(server, "cache_social_accounts", lambda wid, accounts: cached.__setitem__(wid, accounts))
    monkeypatch.setattr(nextjs_client, "platform_posts", route)
    return await server.fetch_platform_posts(**case["args"]), calls, cached


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_the_tool_answers_the_recorded_result(monkeypatch, case):
    if case["request"] is None:
        out, calls, _ = await _run(monkeypatch, case, AssertionError("no call expected"))
        assert out == case["expected"] and calls == []
        return
    assert "route" in case, "run PLATFORM_POSTS_CONTRACT_WRITE=1 jest test/unit/internal-platform-posts.test.ts"
    out, calls, cached = await _run(monkeypatch, case, _route_answer(case))
    assert out == case["expected"], "the tool no longer answers what the fixture recorded"
    assert calls == [{"wid": "ws-a", "actor": "u1", **case["request"]}]
    if "error" not in out:
        # A refusal is not stamped, so what it cached never reached a result.
        assert cached == {"ws-a": case["expectedCache"]}


async def test_a_route_failure_is_a_failure(monkeypatch):
    case = CASES[0]
    for failure in (nextjs_client.InternalServerError("boom", 500), RuntimeError("reset")):
        out, _, cached = await _run(monkeypatch, case, failure)
        assert out == {"error": "Failed to fetch platform posts."}
        assert cached == {}


def test_the_merge_is_gone_from_this_service():
    for name in ("_fetch_unsupported_reason", "_fetch_recent_posts_for_platforms", "_token_can_publish"):
        assert not hasattr(server, name), name
    assert not hasattr(nextjs_client, "fetch_posts")


def test_the_client_posts_to_the_platform_posts_route(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append((url, payload, timeout)) or {})
    nextjs_client.platform_posts("ws1", actor_id="u1", platform="x", maxPosts=3)
    assert sent[0][0].endswith("/api/internal/workspace/ws1/platform-posts")
    assert sent[0][1:] == ({"actorId": "u1", "platform": "x", "maxPosts": 3}, 25)
