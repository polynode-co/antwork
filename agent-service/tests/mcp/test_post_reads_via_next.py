"""`list_posts` / `get_post` through the Next.js read routes give the same tool results.

`POST_READS_VIA_NEXT` moves the reads and the shaping of MCP `list_posts` (and
its calendar) and `get_post` from `get_workspace_posts` / `get_post_by_id` /
`summarize_platform_metrics` here to `src/lib/posts/agent-post-reads.ts` in
Next.js. It ships OFF; this file proves flipping it changes nothing the model
sees.

`test/fixtures/post-reads-contract.json` holds a store and the calls, and what
each sends the route (`request`). `route` (the route's answer) is written by
`test/unit/internal-post-reads.test.ts`; `expected` is written here with
`POST_READS_CONTRACT_WRITE=1`, the tool through the old Python path on the
same store, with `get_post`'s metric cells (already read from Next.js before
this) answered from `route`. Every case runs twice:

* switch OFF, through the real Python on an in-memory copy of the store;
* switch ON, with the route answering the recorded `route`.

Both tool results must be identical, and the OFF one must still be `expected`.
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
from app.mcp import context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/post-reads-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
ACTOR = FIXTURE["actorId"]
NOW = dt.datetime.fromisoformat(FIXTURE["now"].replace("Z", "+00:00"))
RECORD = os.environ.get("POST_READS_CONTRACT_WRITE") == "1"
CASES = FIXTURE["cases"]


class _Frozen(dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return cls.fromtimestamp(NOW.timestamp(), tz=tz or dt.timezone.utc)


def _sign(url: str) -> str:
    """A stand-in for `ensure_firebase_token`: visible, and only on storage URLs."""
    if "firebasestorage.googleapis.com" not in url:
        return url
    return f"{url}{'&' if '?' in url else '?'}sig=test"


def _decode(value):
    if isinstance(value, dict) and set(value) == {"__ts"}:
        return dt.datetime.fromisoformat(value["__ts"].replace("Z", "+00:00"))
    if isinstance(value, dict):
        return {k: _decode(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_decode(v) for v in value]
    return value


def _rank(value):
    """Firestore's order across types, as far as these docs go: timestamps before strings."""
    return (0, value.timestamp(), "") if isinstance(value, dt.datetime) else (1, 0, str(value))


class _Snap:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return copy.deepcopy(self._data)


class _Query:
    def __init__(self, docs, filters=(), order=None, limit=None):
        self._docs = docs
        self._filters = list(filters)
        self._order = order
        self._limit = limit

    def where(self, *, filter):  # noqa: A002 — the Firestore keyword
        return _Query(self._docs, [*self._filters, (filter.field_path, filter.value)], self._order, self._limit)

    def order_by(self, field, direction=None):
        assert direction == "DESCENDING"
        return _Query(self._docs, self._filters, field, self._limit)

    def limit(self, n):
        return _Query(self._docs, self._filters, self._order, n)

    def stream(self):
        rows = [(i, d) for i, d in sorted(self._docs.items()) if all(d.get(f) == v for f, v in self._filters)]
        if self._order:
            rows = [r for r in rows if self._order in r[1]]
            rows.sort(key=lambda r: (_rank(r[1][self._order]), r[0]), reverse=True)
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
    monkeypatch.setattr(firestore_posts, "get_db", lambda: db)
    monkeypatch.setattr("app.storage.firebase_storage.ensure_firebase_token", _sign)
    monkeypatch.setattr(server, "ensure_firebase_token", _sign)
    monkeypatch.setattr(server, "datetime", _Frozen)

    async def stamp(payload, _wid, **_kwargs):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", stamp)

    async def workspaces():
        return [{"id": w, "name": w} for w, v in FIXTURE["workspaces"].items() if v["ownerId"] == ACTOR]

    monkeypatch.setattr(server, "get_user_workspaces", workspaces)
    user = context._user_id.set(ACTOR)
    yield
    context._user_id.reset(user)


async def _run(monkeypatch, case, *, via_next: bool, answer=None):

    async def resolve(_w):
        return case["workspaceId"]

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    calls = []

    def route(wid, *, actor_id, **body):
        if "post_id" in body:
            body = {"postId": body.pop("post_id")}
        calls.append({"wid": wid, "actor": actor_id, **body})
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(nextjs_client, "list_posts", route)
    monkeypatch.setattr(nextjs_client, "read_post", route)
    tool = server.list_posts if case["kind"] == "list" else server.get_post
    return await tool(**case["args"]), calls


def _route_answer(case):
    route = case["route"]
    if route["status"] >= 400:
        return nextjs_client.InternalRefusal(route["body"])
    return route["body"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_the_tool_answers_the_recorded_result(env, monkeypatch, case):
    assert "route" in case, "run POST_READS_CONTRACT_WRITE=1 jest test/unit/internal-post-reads.test.ts"
    on, calls = await _run(monkeypatch, case, via_next=True, answer=_route_answer(case))
    if RECORD:
        case["expected"] = on
    assert on == case["expected"], "the tool no longer answers what the fixture recorded"
    assert calls == [{"wid": case["workspaceId"], "actor": ACTOR, **case["request"]}]


def test_fixture_written():
    if RECORD:
        FIXTURE_PATH.write_text(json.dumps(FIXTURE, indent=2, ensure_ascii=False) + "\n")
    assert all("expected" in c for c in CASES), "run with POST_READS_CONTRACT_WRITE=1"


async def test_on_a_route_failure_reads_as_a_failure(env, monkeypatch):
    listing = {"kind": "list", "workspaceId": "ws-1", "args": {}}
    reading = {"kind": "get", "workspaceId": "ws-1", "args": {"post_id": "p01"}}
    for failure in (nextjs_client.InternalServerError("boom", 500), RuntimeError("connection reset")):
        out, _ = await _run(monkeypatch, listing, via_next=True, answer=failure)
        assert out == {"error": "Failed to list posts."}
        out, _ = await _run(monkeypatch, reading, via_next=True, answer=failure)
        assert out == {"error": "Failed to read the post."}


async def test_get_post_without_a_workspace_names_the_one_that_holds_it(env, monkeypatch):
    case = {"kind": "get", "workspaceId": None, "args": {"post_id": "p01"}}
    out, calls = await _run(monkeypatch, case, via_next=True, answer={})
    assert out["error"] == "post_in_other_workspace"
    assert (out["postId"], out["workspaceId"]) == ("p01", "ws-1")
    assert calls == []


async def test_get_post_without_a_workspace_on_an_unknown_id_is_not_found(env, monkeypatch):
    case = {"kind": "get", "workspaceId": None, "args": {"post_id": "nope"}}
    out, _ = await _run(monkeypatch, case, via_next=True, answer={})
    assert out == server._NOT_FOUND


async def test_a_post_in_a_workspace_the_caller_is_not_in_reads_as_missing(env, monkeypatch):
    # q01 lives in ws-2, which the actor does not belong to: its existence is not theirs to learn.
    case = {"kind": "get", "workspaceId": None, "args": {"post_id": "q01"}}
    out, _ = await _run(monkeypatch, case, via_next=True, answer={})
    assert out == server._NOT_FOUND



def test_the_client_posts_to_the_read_routes(monkeypatch):
    sent = []

    def fake_call(url, payload, *, timeout=30):
        sent.append((url, payload))
        return {}

    monkeypatch.setattr(nextjs_client, "_call", fake_call)
    nextjs_client.list_posts("ws1", actor_id="u1", limit=5, status="draft")
    nextjs_client.read_post("ws1", actor_id="u1", post_id="p1")
    assert sent[0] == (sent[0][0], {"actorId": "u1", "limit": 5, "status": "draft"})
    assert sent[0][0].endswith("/api/internal/workspace/ws1/list-posts")
    assert sent[1][0].endswith("/api/internal/workspace/ws1/post-read")
    assert sent[1][1] == {"actorId": "u1", "postId": "p1"}
