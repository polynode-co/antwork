"""`list_workspaces` / `list_social_accounts` through the Next.js read routes give the same tool results.

`WORKSPACE_READS_VIA_NEXT` moves the Firestore reads behind MCP
`list_workspaces` (member workspaces, the default, the account block) and
`list_social_accounts` (active accounts, follower summaries) to
`src/lib/workspaces/agent-workspace-reads.ts` in Next.js. It ships OFF; this
file proves flipping it changes nothing the model sees.

`test/fixtures/workspace-reads-contract.json` holds a store, each user's quota
and the calls. `route` is written by `test/unit/internal-workspace-reads.test.ts`;
`expected` here with `WORKSPACE_READS_CONTRACT_WRITE=1`, through the old Python
path on the same store. The connection stamps and the first-draft hint are
the agent's own on both paths and are stubbed out.
"""

from __future__ import annotations

import copy
import datetime as dt
import json
import os
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.firestore import account_metrics, social_accounts
from app.mcp import connect_token, context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/workspace-reads-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
NOW = dt.datetime.fromisoformat(FIXTURE["now"].replace("Z", "+00:00"))
RECORD = os.environ.get("WORKSPACE_READS_CONTRACT_WRITE") == "1"
CASES = FIXTURE["cases"]


class _Frozen(dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return cls.fromtimestamp(NOW.timestamp(), tz=tz or dt.timezone.utc)


def _sign(url):
    if not url or "firebasestorage.googleapis.com" not in url:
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
        return _Query(self._docs, [*self._filters, (filter.field_path, filter.op_string, filter.value)], self._order, self._limit)

    def order_by(self, field, direction=None):
        return _Query(self._docs, self._filters, (field, str(direction)), self._limit)

    def limit(self, n):
        return _Query(self._docs, self._filters, self._order, n)

    def stream(self):
        def ok(d):
            for f, op, v in self._filters:
                have = d.get(f)
                if op == "==" and have != v:
                    return False
                if op == "array_contains" and not (isinstance(have, list) and v in have):
                    return False
                if op == ">=" and not (isinstance(have, str) and have >= v):
                    return False
            return True

        rows = [(i, d) for i, d in sorted(self._docs.items()) if ok(d)]
        if self._order:
            field, direction = self._order
            rows.sort(key=lambda r: str(r[1].get(field)), reverse="DESC" in direction.upper())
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
    for module in (context, social_accounts, account_metrics):
        monkeypatch.setattr(module, "get_db", lambda: db)
    monkeypatch.setattr("app.firestore.client.get_db", lambda: db)
    monkeypatch.setattr(account_metrics, "datetime", _Frozen)
    account_metrics._summary_cache.clear()
    monkeypatch.setattr("app.storage.firebase_storage.ensure_firebase_token", _sign)
    monkeypatch.setattr(server, "ensure_firebase_token", _sign)
    monkeypatch.setattr(connect_token, "mint_connect_token", lambda uid, wid, *a, **k: f"tok-{uid}-{wid}")

    def quota(user_id):
        q = FIXTURE["quota"].get(user_id)
        if q is None:
            raise nextjs_client.InternalServerError("quota unavailable", 500)
        return copy.deepcopy(q)

    monkeypatch.setattr(nextjs_client, "get_post_quota", quota)

    async def stamp(payload, _wid, **_kwargs):
        return payload

    async def hint(payload, _wid, **_kwargs):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_with_first_draft_hint", hint)
    yield


async def _run(monkeypatch, case, *, via_next: bool, answer=None):
    monkeypatch.setattr(server, "WORKSPACE_READS_VIA_NEXT", via_next)
    context.set_user_context(case["userId"], ["read"])

    async def resolve(_w=None):
        return case["activeWorkspace"]

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    calls = []

    def route(*args, **kwargs):
        calls.append({"args": list(args), **kwargs})
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(nextjs_client, "list_workspaces", route)
    monkeypatch.setattr(nextjs_client, "social_accounts", route)
    tool = server.list_workspaces if case["kind"] == "workspaces" else server.list_social_accounts
    return await tool(), calls


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_same_result_with_the_switch_on_and_off(env, monkeypatch, case):
    assert "route" in case, "run WORKSPACE_READS_CONTRACT_WRITE=1 jest test/unit/internal-workspace-reads.test.ts"
    off, calls = await _run(monkeypatch, case, via_next=False)
    assert calls == []
    if RECORD:
        case["expected"] = off
        return
    assert off == case["expected"], "the Python no longer answers what the fixture recorded"

    on, calls = await _run(monkeypatch, case, via_next=True, answer=case["route"]["body"])
    assert on == off
    if case["kind"] == "workspaces":
        assert calls == [{"args": [case["userId"]]}]
        assert context._workspaces_cache.get() == case["route"]["body"]["workspaces"]
    else:
        assert calls == [{"args": [case["activeWorkspace"]], "actor_id": case["userId"]}]


def test_fixture_written():
    if RECORD:
        FIXTURE_PATH.write_text(json.dumps(FIXTURE, indent=2, ensure_ascii=False) + "\n")
    assert all("expected" in c for c in CASES), "run with WORKSPACE_READS_CONTRACT_WRITE=1"


async def test_on_a_route_failure_reads_as_a_failure(env, monkeypatch):
    for failure in (nextjs_client.InternalServerError("boom", 500), RuntimeError("reset")):
        out, _ = await _run(monkeypatch, {"kind": "workspaces", "userId": "u1", "activeWorkspace": "ws-a"}, via_next=True, answer=failure)
        assert out == {"error": "Failed to list workspaces."}
        out, _ = await _run(monkeypatch, {"kind": "accounts", "userId": "u1", "activeWorkspace": "ws-a"}, via_next=True, answer=failure)
        assert out == {"error": "Failed to list social accounts."}


def test_the_switch_ships_off():
    assert server.WORKSPACE_READS_VIA_NEXT is False


def test_the_client_posts_to_the_read_routes(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append((url, payload)) or {})
    nextjs_client.list_workspaces("u1")
    nextjs_client.social_accounts("ws1", actor_id="u1")
    assert sent[0][0].endswith("/api/internal/user/u1/workspaces") and sent[0][1] == {}
    assert sent[1][0].endswith("/api/internal/workspace/ws1/social-accounts") and sent[1][1] == {"actorId": "u1"}
