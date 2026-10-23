"""`list_media` / `delete_media` through the Next.js library routes give the same tool results.

`MEDIA_LIBRARY_VIA_NEXT` moves the reads and deletes of MCP `list_media` and
`delete_media` from `get_workspace_media` / `get_media_by_id` /
`find_posts_using_media` / `delete_media_item` here to `src/lib/media/library.ts`
in Next.js, the library the web media page and `/api/v1/media` use. It ships
OFF; this file proves flipping it changes nothing the model sees.

`test/fixtures/media-library-contract.json` holds a store and the calls.
`expected` (the tool result), `request` (what the tool sends the route) and
`writes` (what the call left in the store) are written here with
`MEDIA_LIBRARY_CONTRACT_WRITE=1`; `route` is written by
`test/unit/internal-media-library.test.ts`, which requires the route to answer
it on the same store and to leave the same `writes`. Every case runs twice:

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

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/media-library-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
ACTOR = FIXTURE["actorId"]
RECORD = os.environ.get("MEDIA_LIBRARY_CONTRACT_WRITE") == "1"
CASES = FIXTURE["cases"]
SERVER_TIME = "__server_timestamp__"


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


def _encode(value):
    if value is firestore_posts.SERVER_TIMESTAMP:
        return SERVER_TIME
    if isinstance(value, dt.datetime):
        return {"__ts": value.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")}
    return value


# ---------------------------------------------------------------------------
# In-memory Firestore: equality filters, one descending order with Firestore's
# implicit doc-id tiebreak, start_after(snapshot), limit, updates, deletes.
# ---------------------------------------------------------------------------


class _Snap:
    def __init__(self, coll, doc_id):
        self.id = doc_id
        self._coll = coll
        data = coll.docs.get(doc_id)
        self.exists = data is not None
        self._data = copy.deepcopy(data)
        self.reference = SimpleNamespace(update=lambda patch: coll.update(doc_id, patch))

    def to_dict(self):
        return copy.deepcopy(self._data)


class _Query:
    def __init__(self, coll, filters=(), order=None, after=None, limit=None):
        self._coll = coll
        self._filters = list(filters)
        self._order = order
        self._after = after
        self._limit = limit

    def _with(self, **kw):
        args = {"filters": self._filters, "order": self._order, "after": self._after, "limit": self._limit, **kw}
        return _Query(self._coll, **args)

    def where(self, *, filter):  # noqa: A002 — the Firestore keyword
        return self._with(filters=[*self._filters, (filter.field_path, filter.value)])

    def order_by(self, field, direction=None):
        assert direction == "DESCENDING"
        return self._with(order=field)

    def start_after(self, snapshot):
        return self._with(after=snapshot)

    def limit(self, n):
        return self._with(limit=n)

    def stream(self):
        rows = [
            (i, d) for i, d in sorted(self._coll.docs.items())
            if all(d.get(f) == v for f, v in self._filters)
        ]
        if self._order:
            rows = [r for r in rows if r[1].get(self._order) is not None]
            rows.sort(key=lambda r: (r[1][self._order], r[0]), reverse=True)
            if self._after is not None:
                key = (self._after.to_dict()[self._order], self._after.id)
                rows = [r for r in rows if (r[1][self._order], r[0]) < key]
        if self._limit is not None:
            rows = rows[: self._limit]
        return [_Snap(self._coll, i) for i, _ in rows]


class _Collection(_Query):
    def __init__(self, name, docs, log):
        self.name = name
        self.docs = docs
        self.log = log
        super().__init__(self)

    def document(self, doc_id):
        return SimpleNamespace(
            get=lambda: _Snap(self, doc_id),
            delete=lambda: self.delete(doc_id),
        )

    def update(self, doc_id, patch):
        self.docs[doc_id].update(patch)
        self.log.setdefault(self.name, {}).setdefault(doc_id, {}).update({k: _encode(v) for k, v in patch.items()})

    def delete(self, doc_id):
        self.docs.pop(doc_id, None)
        self.log.setdefault(self.name, {})[doc_id] = None


class _Db:
    def __init__(self):
        store = _decode(copy.deepcopy(FIXTURE["store"]))
        self.log: dict = {}
        self._collections = {name: _Collection(name, docs, self.log) for name, docs in store.items()}

    def collection(self, name):
        return self._collections[name]


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setattr("app.storage.firebase_storage.ensure_firebase_token", _sign)
    monkeypatch.setattr(server, "ensure_firebase_token", _sign)

    async def stamp(payload, _wid, **_kwargs):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", stamp)
    user = context._user_id.set(ACTOR)
    scopes = context._scopes.set(frozenset({"read", "write", "media"}))
    yield
    context._scopes.reset(scopes)
    context._user_id.reset(user)


async def _run(monkeypatch, case, *, via_next: bool, answer=None):
    db = _Db()
    monkeypatch.setattr(firestore_posts, "get_db", lambda: db)
    firestore_posts._media_uploaded_at_clean.clear()
    monkeypatch.setattr(server, "MEDIA_LIBRARY_VIA_NEXT", via_next)

    async def resolve(_w):
        return case["workspaceId"]

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    calls = []

    def route(kind):
        def call(wid, *, actor_id, **kwargs):
            # Recorded as the route's body, which the jest suite replays.
            body = (
                {"type": kwargs["media_type"], "limit": kwargs["limit"], "cursor": kwargs["cursor"]}
                if kind == "list"
                else {"mediaId": kwargs["media_id"]}
            )
            calls.append({"kind": kind, "wid": wid, "actor": actor_id, **body})
            if isinstance(answer, Exception):
                raise answer
            return copy.deepcopy(answer)

        return call

    monkeypatch.setattr(nextjs_client, "list_media", route("list"))
    monkeypatch.setattr(nextjs_client, "delete_media", route("delete"))
    tool = server.list_media if case["kind"] == "list" else server.delete_media
    return await tool(**case["args"]), calls, db


def _route_answer(case):
    route = case["route"]
    if route["status"] >= 400:
        return nextjs_client.InternalRefusal(route["body"])
    return route["body"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_same_result_with_the_switch_on_and_off(env, monkeypatch, case):
    off, calls, db = await _run(monkeypatch, case, via_next=False)
    assert calls == [], "the switch is off: Next.js must not be asked"
    if RECORD:
        case["expected"] = off
        case["writes"] = db.log
        _, calls, _ = await _run(monkeypatch, case, via_next=True, answer={"items": []})
        call = calls[0]
        case["request"] = {k: v for k, v in call.items() if k not in ("kind", "wid", "actor")}
        return
    assert off == case["expected"], "the Python no longer answers what the fixture recorded"
    assert db.log == case["writes"]
    assert "route" in case, "run MEDIA_LIBRARY_CONTRACT_WRITE=1 jest test/unit/internal-media-library.test.ts"

    on, calls, db = await _run(monkeypatch, case, via_next=True, answer=_route_answer(case))
    assert on == off
    assert calls == [{"kind": case["kind"], "wid": case["workspaceId"], "actor": ACTOR, **case["request"]}]
    assert db.log == {}, "with the switch on, the agent reads and writes nothing itself"


def test_fixture_written():
    if RECORD:
        FIXTURE_PATH.write_text(json.dumps(FIXTURE, indent=2, ensure_ascii=False) + "\n")
    assert all("expected" in c and "request" in c for c in CASES), "run with MEDIA_LIBRARY_CONTRACT_WRITE=1"


async def test_on_a_route_failure_reads_as_a_failure(env, monkeypatch):
    listing = {"kind": "list", "workspaceId": "ws-1", "args": {}}
    deletion = {"kind": "delete", "workspaceId": "ws-1", "args": {"media_id": "m03"}}
    for failure in (nextjs_client.InternalServerError("boom", 500), RuntimeError("connection reset")):
        out, _, _ = await _run(monkeypatch, listing, via_next=True, answer=failure)
        assert out == {"error": "Failed to list media."}
        out, _, _ = await _run(monkeypatch, deletion, via_next=True, answer=failure)
        assert out == {"error": "Failed to delete media m03."}


async def test_delete_without_a_workspace_is_not_found(env, monkeypatch):
    case = {"kind": "delete", "workspaceId": None, "args": {"media_id": "m03"}}
    out, calls, _ = await _run(monkeypatch, case, via_next=True, answer={"deletedMediaId": "m03"})
    assert out == {"error": "Media not found."}
    assert calls == []


def test_the_switch_ships_off():
    assert server.MEDIA_LIBRARY_VIA_NEXT is False


def test_the_client_posts_to_the_library_routes(monkeypatch):
    sent = []

    def fake_call(url, payload, *, timeout=30):
        sent.append((url, payload))
        return {}

    monkeypatch.setattr(nextjs_client, "_call", fake_call)
    nextjs_client.list_media("ws1", actor_id="u1", media_type="image", limit=30, cursor=None)
    nextjs_client.delete_media("ws1", actor_id="u1", media_id="m1")
    assert sent[0][0].endswith("/api/internal/workspace/ws1/list-media")
    assert sent[0][1] == {"actorId": "u1", "type": "image", "limit": 30, "cursor": None}
    assert sent[1][0].endswith("/api/internal/workspace/ws1/delete-media")
    assert sent[1][1] == {"actorId": "u1", "mediaId": "m1"}
