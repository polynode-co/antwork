"""`get_engagement_history` through the Next.js `engagement-history` route gives the same tool results.

`ENGAGEMENT_HISTORY_VIA_NEXT` moves the tables of `get_engagement_history`
from `get_workspace_daily_metrics` / `get_workspace_follower_history` /
`get_post_metrics_history` here to `src/lib/metrics/engagement-history.ts` in
Next.js, the function `GET /api/v1/analytics/daily` answers from. It ships
OFF; this file proves flipping it changes nothing the model sees.

`test/fixtures/engagement-history-contract.json` holds a store and the calls.
`expected` is what this Python answers with the switch off on that store,
written here with `ENGAGEMENT_HISTORY_CONTRACT_WRITE=1`;
`test/unit/internal-engagement-history.test.ts` requires the route to answer
exactly that on the same store at the same clock. Every case then runs twice:

* switch OFF, through the real Python on an in-memory copy of the store;
* switch ON, with the route answering the recorded `expected`.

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

from app.firestore import account_metrics, social_accounts, workspace
from app.firestore import posts as firestore_posts
from app.mcp import context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/engagement-history-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
STORE = FIXTURE["store"]
ACTOR = FIXTURE["actorId"]
NOW = dt.datetime.fromisoformat(FIXTURE["now"].replace("Z", "+00:00"))
RECORD = os.environ.get("ENGAGEMENT_HISTORY_CONTRACT_WRITE") == "1"


class _Frozen(dt.datetime):
    """`datetime` with `now()` pinned to the fixture's clock."""

    @classmethod
    def now(cls, tz=None):
        return cls.fromtimestamp(NOW.timestamp(), tz=tz or dt.timezone.utc)


# ---------------------------------------------------------------------------
# In-memory Firestore: equality and range filters, order_by, document reads.
# Like Firestore, a filter or an order on a field drops docs without it.
# ---------------------------------------------------------------------------

_MISSING = object()


class _Snap:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return copy.deepcopy(self._data)


class _Query:
    def __init__(self, docs, filters=(), order=None):
        self._docs = docs
        self._filters = list(filters)
        self._order = order

    def where(self, *, filter):  # noqa: A002 — the Firestore keyword
        return _Query(self._docs, [*self._filters, (filter.field_path, filter.op_string, filter.value)], self._order)

    def order_by(self, field, direction=None):
        return _Query(self._docs, self._filters, field)

    def stream(self):
        def ok(data):
            for field, op, value in self._filters:
                have = data.get(field, _MISSING)
                if have is _MISSING:
                    return False
                if op == "==" and have != value:
                    return False
                if op == ">=" and not (have is not None and have >= value):
                    return False
                if op == "<=" and not (have is not None and have <= value):
                    return False
            return True

        rows = [(doc_id, data) for doc_id, data in self._docs.items() if ok(data)]
        if self._order:
            rows = [r for r in rows if self._order in r[1]]
            rows.sort(key=lambda r: (r[1][self._order], r[0]))
        return [_Snap(doc_id, data) for doc_id, data in rows]


class _Collection(_Query):
    def __init__(self, docs, subs=None):
        super().__init__(docs)
        self._subs = subs or {}

    def document(self, doc_id):
        return SimpleNamespace(
            get=lambda: _Snap(doc_id, self._docs.get(doc_id)),
            collection=lambda name: _Collection(self._subs.get(doc_id, {}).get(name, {})),
        )


class _Db:
    def __init__(self):
        store = copy.deepcopy(STORE)
        self._collections = {
            "workspaces": _Collection(
                store["workspaces"],
                {wid: {"daily_metrics": docs} for wid, docs in store["dailyMetrics"].items()},
            ),
            "social_accounts": _Collection(store["accounts"]),
            "account_metric_snapshots": _Collection(store["accountSnapshots"]),
            "posts": _Collection(store["posts"]),
            "post_metric_snapshots": _Collection(store["postSnapshots"]),
        }

    def collection(self, name):
        return self._collections[name]


@pytest.fixture
def env(monkeypatch):
    db = _Db()
    for module in (workspace, account_metrics, firestore_posts, social_accounts):
        monkeypatch.setattr(module, "get_db", lambda: db)
    for module in (workspace, account_metrics, firestore_posts):
        monkeypatch.setattr(module, "datetime", _Frozen)
    account_metrics._history_cache.clear()
    monkeypatch.setattr("app.storage.firebase_storage.ensure_firebase_token", lambda url: url)
    monkeypatch.setattr(server, "peek_social_accounts", lambda _wid: None)
    monkeypatch.setattr(server, "cache_social_accounts", lambda _wid, _accounts: None)

    def post_by_id(post_id):
        data = STORE["posts"].get(post_id)
        if not data or data.get("deletedAt"):
            return None
        return {"id": post_id, **copy.deepcopy(data)}

    monkeypatch.setattr(server, "get_post_by_id", post_by_id)

    async def stamp(payload, _wid, **_kwargs):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", stamp)
    user = context._user_id.set(ACTOR)
    yield
    context._user_id.reset(user)
    monkeypatch.setattr(server, "ENGAGEMENT_HISTORY_VIA_NEXT", False)


def _point_at(monkeypatch, wid):
    async def resolve(_w):
        return wid

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "resolve_workspace_id", resolve)


async def _run(monkeypatch, case, *, via_next: bool, answer=None):
    _point_at(monkeypatch, case["workspaceId"])
    monkeypatch.setattr(server, "ENGAGEMENT_HISTORY_VIA_NEXT", via_next)
    calls = []

    def route(wid, *, actor_id, days, post_id=None):
        calls.append({"wid": wid, "actor": actor_id, "days": days, "postId": post_id})
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(nextjs_client, "engagement_history", route)
    return await server.get_engagement_history(**case["args"]), calls


def _expected_answer(case):
    """What the route answers for the case: the table, or the 404 a hidden post gets."""
    result = case["expected"]
    if result.get("error") == "Post not found.":
        return nextjs_client.InternalRefusal({"error": "post_not_found", "message": "Post not found."})
    return result


CASES = FIXTURE["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_same_result_with_the_switch_on_and_off(env, monkeypatch, case):
    off, calls = await _run(monkeypatch, case, via_next=False)
    assert calls == [], "the switch is off: Next.js must not be asked"
    if RECORD:
        case["expected"] = off
        return
    assert off == case["expected"], "the Python no longer answers what the fixture recorded"

    on, calls = await _run(monkeypatch, case, via_next=True, answer=_expected_answer(case))
    assert on == off
    if "post_id" in case["args"] and off.get("error"):
        # The tool's own post check refuses first, as before; the route is not asked.
        assert calls == []
    else:
        assert calls == [{
            "wid": case["workspaceId"],
            "actor": ACTOR,
            "days": case["args"].get("days", None if "post_id" in case["args"] else 30),
            "postId": case["args"].get("post_id"),
        }]


def test_fixture_written():
    if RECORD:
        FIXTURE_PATH.write_text(json.dumps(FIXTURE, indent=2, ensure_ascii=False) + "\n")
    assert all("expected" in c for c in CASES), "run with ENGAGEMENT_HISTORY_CONTRACT_WRITE=1"


async def test_on_a_route_failure_reads_as_the_python_failure(env, monkeypatch):
    case = {"workspaceId": "ws1", "args": {"days": 7}}
    out, _ = await _run(monkeypatch, case, via_next=True, answer=nextjs_client.InternalServerError("boom", 500))
    assert out == {"error": "Failed to fetch engagement history (days=7)."}
    out, _ = await _run(monkeypatch, case, via_next=True, answer=RuntimeError("connection reset"))
    assert out == {"error": "Failed to fetch engagement history (days=7)."}

    post = {"workspaceId": "ws1", "args": {"post_id": "p1"}}
    out, _ = await _run(monkeypatch, post, via_next=True, answer=nextjs_client.InternalServerError("boom", 500))
    assert out == {"error": "Failed to load history for post p1."}


async def test_on_a_post_gone_between_reads_is_not_found(env, monkeypatch):
    case = {"workspaceId": "ws1", "args": {"post_id": "p1"}}
    out, _ = await _run(
        monkeypatch, case, via_next=True,
        answer=nextjs_client.InternalRefusal({"error": "post_not_found", "message": "Post not found."}),
    )
    assert out == {"error": "Post not found."}


def test_the_switch_ships_off():
    assert server.ENGAGEMENT_HISTORY_VIA_NEXT is False


def test_the_client_posts_to_the_engagement_history_route(monkeypatch):
    sent = {}

    def fake_call(url, payload, *, timeout=30):
        sent.update(url=url, payload=payload, timeout=timeout)
        return {"rows": []}

    monkeypatch.setattr(nextjs_client, "_call", fake_call)
    nextjs_client.engagement_history("ws1", actor_id="u1", days=7)
    assert sent["url"].endswith("/api/internal/workspace/ws1/engagement-history")
    assert sent["payload"] == {"actorId": "u1", "days": 7}
    nextjs_client.engagement_history("ws1", actor_id="u1", days=None, post_id="p1")
    assert sent["payload"] == {"actorId": "u1", "days": None, "postId": "p1"}
