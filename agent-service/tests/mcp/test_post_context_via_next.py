"""`get_post_context` through the Next.js `post-context` route gives the same tool results.

`CONTEXT_VIA_NEXT` moves every read of the drafting bundle (workspace,
accounts, recent posts, performance, followers, best times, Pinterest boards,
the daily cap) into `src/lib/posts/post-context.ts`, one call. It ships OFF;
this file proves flipping it changes nothing the model sees.

`test/fixtures/post-context-contract.json` holds a store, what each external
read answers, and the calls. `route` is written by
`test/unit/internal-post-context.test.ts`; `expected` here with
`POST_CONTEXT_CONTRACT_WRITE=1`, the tool through the old Python path, its
Next.js reads (`fetch_posts`, `get_performance`, `best_times`,
`list_pinterest_boards`) answered from the same `externals`. The connection
stamps and the first-draft hint are the agent's on both paths and are stubbed.
"""

from __future__ import annotations

import copy
import datetime as dt
import json
import os
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.firestore import posts as firestore_posts
from app.firestore import social_accounts, workspace
from app.mcp import context, drafting_performance, nextjs_client, post_cache, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/post-context-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
EXT = FIXTURE["externals"]
RECORD = os.environ.get("POST_CONTEXT_CONTRACT_WRITE") == "1"
CASES = FIXTURE["cases"]


def _decode(value):
    if isinstance(value, dict) and set(value) == {"__ts"}:
        return dt.datetime.fromisoformat(value["__ts"].replace("Z", "+00:00"))
    if isinstance(value, dict):
        return {k: _decode(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_decode(v) for v in value]
    return value


class _Snap:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return copy.deepcopy(self._data)


class _Query:
    def __init__(self, docs, filters=(), order=None, limit=None):
        self._docs, self._filters, self._order, self._limit = docs, list(filters), order, limit

    def where(self, *, filter):  # noqa: A002 — the Firestore keyword
        assert filter.op_string == "=="
        return _Query(self._docs, [*self._filters, (filter.field_path, filter.value)], self._order, self._limit)

    def order_by(self, field, direction=None):
        return _Query(self._docs, self._filters, field, self._limit)

    def limit(self, n):
        return _Query(self._docs, self._filters, self._order, n)

    def stream(self):
        rows = [(i, d) for i, d in sorted(self._docs.items()) if all(d.get(f) == v for f, v in self._filters)]
        if self._order:
            rows = [r for r in rows if isinstance(r[1].get(self._order), dt.datetime)]
            rows.sort(key=lambda r: r[1][self._order], reverse=True)
        if self._limit is not None:
            rows = rows[: self._limit]
        return [_Snap(i, d) for i, d in rows]


class _Collection(_Query):
    def document(self, doc_id):
        return SimpleNamespace(get=lambda: _Snap(doc_id, self._docs.get(doc_id)))


class _Db:
    def __init__(self):
        store = _decode(copy.deepcopy(FIXTURE["store"]))
        self._collections = {name: _Collection(docs) for name, docs in store.items()}

    def collection(self, name):
        return self._collections[name]


@pytest.fixture
def env(monkeypatch):
    db = _Db()
    for module in (workspace, social_accounts, firestore_posts):
        monkeypatch.setattr(module, "get_db", lambda: db)
    monkeypatch.setattr("app.firestore.client.get_db", lambda: db)
    workspace._cache.clear()
    drafting_performance._report_cache.clear()
    post_cache._cache.clear()

    def fetch_posts(_wid, account_id, _platform, max_posts=5):
        posts = EXT["platformPosts"].get(account_id)
        if posts is None or posts == "fail":
            raise nextjs_client.InternalServerError("platform down", 500)
        return copy.deepcopy(posts[:max_posts])

    def best_times(_wid, account_ids):
        empty = {"platform": "x", "timezone": "UTC", "basedOnPosts": 0, "basis": "common", "hours": [], "days": [], "top": []}
        return {"bestTimes": {a: copy.deepcopy(EXT["bestTimes"].get(a, empty)) for a in account_ids[:10]}}

    def boards(_wid, account_id):
        listed = EXT["boards"].get(account_id)
        if not isinstance(listed, list):
            raise nextjs_client.InternalRefusal({
                "error": "pinterest_boards_unavailable",
                "message": "Pinterest did not accept this account’s token. The user needs to reconnect Pinterest.",
                "reconnect": True,
            })
        return {"boards": copy.deepcopy(listed)}

    monkeypatch.setattr(nextjs_client, "fetch_posts", fetch_posts)
    monkeypatch.setattr(nextjs_client, "get_performance", lambda *a, **k: copy.deepcopy(EXT["report"]))
    monkeypatch.setattr(nextjs_client, "best_times", best_times)
    monkeypatch.setattr(nextjs_client, "list_pinterest_boards", boards)
    monkeypatch.setattr(server, "_published_last_24h", lambda acc: EXT["counts"].get(acc, 0))
    monkeypatch.setattr(
        server, "get_follower_summaries",
        lambda ids: {i: copy.deepcopy(EXT["followers"][i]) for i in ids if i in EXT["followers"]},
    )

    async def stamp(payload, _wid, **_kwargs):
        return payload

    async def hint(payload, _wid, **_kwargs):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_with_first_draft_hint", hint)
    yield


async def _run(monkeypatch, case, *, via_next: bool, answer=None):
    monkeypatch.setattr(server, "CONTEXT_VIA_NEXT", via_next)
    context.set_user_context(case["userId"], ["read"])

    async def resolve(_w=None):
        return case["workspaceId"]

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    calls = []

    def route(wid, *, actor_id, **selection):
        calls.append({"wid": wid, "actor": actor_id, **selection})
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(nextjs_client, "post_context", route)
    return await server.get_post_context(**case["args"]), calls


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_same_result_with_the_switch_on_and_off(env, monkeypatch, case):
    assert "route" in case, "run POST_CONTEXT_CONTRACT_WRITE=1 jest test/unit/internal-post-context.test.ts"
    off, calls = await _run(monkeypatch, case, via_next=False)
    assert calls == []
    if RECORD:
        case["expected"] = off
        return
    assert off == case["expected"], "the Python no longer answers what the fixture recorded"
    on, calls = await _run(monkeypatch, case, via_next=True, answer=case["route"]["body"])
    # 2026-10-23: the route's dailyPostCap also counts posts scheduled in the
    # next 24h (`scheduledNext24h`, `dailyCapForTier`), as the web and the API
    # do. The old Python path never had it; the fixtures schedule nothing, so
    # `remaining` agrees. PR 5 deletes this comparison with the old path.
    assert _without_scheduled(on) == off
    assert calls == [{"wid": case["workspaceId"], "actor": case["userId"], **case["request"]}]


def _without_scheduled(value):
    if isinstance(value, dict):
        return {
            k: _without_scheduled(v)
            for k, v in value.items()
            if not (k == "scheduledNext24h" and "publishedLast24h" in value)
        }
    if isinstance(value, list):
        return [_without_scheduled(v) for v in value]
    return value


def test_fixture_written():
    if RECORD:
        FIXTURE_PATH.write_text(json.dumps(FIXTURE, indent=2, ensure_ascii=False) + "\n")
    assert all("expected" in c for c in CASES), "run with POST_CONTEXT_CONTRACT_WRITE=1"


async def test_an_invalid_platform_is_refused_before_the_route(env, monkeypatch):
    case = {"workspaceId": "ws-1", "userId": "u1", "args": {"platform": "myspace"}}
    out, calls = await _run(monkeypatch, case, via_next=True, answer={})
    assert out["error"].startswith("Invalid platforms")
    assert calls == []


async def test_on_a_route_failure_reads_as_a_failure(env, monkeypatch):
    case = {"workspaceId": "ws-1", "userId": "u1", "args": {"account_id": "ig-1"}}
    for failure in (nextjs_client.InternalServerError("boom", 500), RuntimeError("reset")):
        out, _ = await _run(monkeypatch, case, via_next=True, answer=failure)
        assert out == {"error": "Failed to load the drafting context."}


def test_the_switch_is_on():
    assert server.CONTEXT_VIA_NEXT is True


def test_the_client_posts_to_the_context_route(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append((url, payload)) or {})
    nextjs_client.post_context("ws1", actor_id="u1", accountIds=["a"])
    assert sent[0][0].endswith("/api/internal/workspace/ws1/post-context")
    assert sent[0][1] == {"actorId": "u1", "accountIds": ["a"]}
