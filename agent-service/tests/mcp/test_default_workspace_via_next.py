"""`set_default_workspace` and the auto-promotion write through Next.js and answer as before.

The account-wide default (`users/<uid>.defaultWorkspaceId` and
`defaultWorkspaceSwitchedAt`) is written by `setDefaultWorkspace` in
`src/lib/workspaces/default-workspace.ts`, through the internal
`user/[userId]/default-workspace` route. Until 2026-10-24 this service wrote
the user document itself, in the tool and in `resolve_workspace_id`.

`test/fixtures/default-workspace-contract.json` holds a store and the calls.
`expected` and `userAfter` were recorded here through that old Python write
before it was deleted; `route` and `routeUserAfter` by
`test/unit/internal-default-workspace.test.ts`, which requires the route to
leave the document the Python left. This file requires the tool, fed the
recorded `route`, to send `request` and answer `expected`, and to write
nothing itself.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from app.mcp import context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/default-workspace-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
CASES = FIXTURE["cases"]


class _Snap:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return copy.deepcopy(self._data)


class _Doc:
    def __init__(self, docs, doc_id):
        self._docs, self._id = docs, doc_id

    def get(self):
        return _Snap(self._id, self._docs.get(self._id))

    def set(self, *_a, **_k):
        raise AssertionError("the agent no longer writes the user document")


class _Collection:
    def __init__(self, docs, filters=()):
        self._docs, self._filters = docs, list(filters)

    def where(self, *, filter):  # noqa: A002 — the Firestore keyword
        return _Collection(self._docs, [*self._filters, (filter.field_path, filter.op_string, filter.value)])

    def stream(self):
        def ok(d):
            for f, op, v in self._filters:
                assert op == "array_contains"
                if v not in (d.get(f) or []):
                    return False
            return True

        return [_Snap(i, d) for i, d in sorted(self._docs.items()) if ok(d)]

    def document(self, doc_id):
        return _Doc(self._docs, doc_id)


class _Db:
    def __init__(self):
        self.store = copy.deepcopy(FIXTURE["store"])

    def collection(self, name):
        return _Collection(self.store.setdefault(name, {}))


@pytest.fixture
def db(monkeypatch):
    fake = _Db()
    monkeypatch.setattr(context, "get_db", lambda: fake)
    monkeypatch.setattr("app.firestore.client.get_db", lambda: fake)

    async def stamp(payload, _wid, **_kwargs):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", stamp)
    return fake


def _route_answer(case):
    route = case["route"]
    if route["status"] >= 400:
        return nextjs_client.InternalRefusal(route["body"])
    return route["body"]


async def _run(monkeypatch, case, answer):
    context.set_user_context(case["userId"], ["write"])
    calls = []

    def route(user_id, workspace_id, *, only_if_unset=False):
        calls.append({"userId": user_id, "workspaceId": workspace_id, "onlyIfUnset": only_if_unset})
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(nextjs_client, "set_default_workspace", route)
    if case["kind"] == "tool":
        return await server.set_default_workspace(**case["args"]), calls
    return await context.resolve_workspace_id(case["args"]["workspace_id"]), calls


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_the_tool_answers_the_recorded_result(db, monkeypatch, case):
    assert case["request"] is None or "route" in case, (
        "run DEFAULT_WORKSPACE_CONTRACT_WRITE=1 jest test/unit/internal-default-workspace.test.ts"
    )
    answer = _route_answer(case) if case["request"] is not None else AssertionError("no call expected")
    out, calls = await _run(monkeypatch, case, answer)
    assert out == case["expected"], "the tool no longer answers what the fixture recorded"
    if case["request"] is None:
        assert calls == []
    else:
        sent = [{"userId": case["userId"], **case["request"]}]
        if case.get("promotesFirst"):
            sent.insert(0, {**sent[0], "onlyIfUnset": True})
        assert calls == sent
    assert db.store == FIXTURE["store"], "the agent writes nothing itself"


async def test_a_failed_write_reads_as_before(db, monkeypatch):
    for failure in (nextjs_client.InternalServerError("boom", 500), RuntimeError("reset")):
        out, _ = await _run(monkeypatch, {"kind": "tool", "userId": "u1", "args": {"workspace_id": "ws-b"}}, failure)
        assert out == {"error": "Couldn't save default workspace. Please try again."}
        out, _ = await _run(monkeypatch, {"kind": "tool", "userId": "u1", "args": {"workspace_id": None}}, failure)
        assert out == {"error": "Couldn't clear default workspace. Please try again."}


async def test_a_workspace_the_route_does_not_find_is_not_found(db, monkeypatch):
    """A membership change between the agent's read and the write: the route's own check."""
    refusal = nextjs_client.InternalRefusal({"error": "workspace_not_found", "message": "Workspace not found or access denied."})
    out, _ = await _run(monkeypatch, {"kind": "tool", "userId": "u1", "args": {"workspace_id": "ws-b"}}, refusal)
    assert out["error"] == "Workspace not found or access denied."
    assert "'ws-b'" in out["hint"] and "`workspaces`" in out["hint"]
    assert {"id": "ws-a", "name": "Acme"} in out["workspaces"]


async def test_a_failed_auto_promotion_still_resolves(db, monkeypatch):
    out, calls = await _run(
        monkeypatch,
        {"kind": "promote", "userId": "u2", "args": {"workspace_id": "ws-d"}},
        RuntimeError("reset"),
    )
    assert out == "ws-d" and len(calls) == 1


def test_the_client_posts_to_the_default_workspace_route(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append((url, payload)) or {})
    nextjs_client.set_default_workspace("u1", "ws1")
    nextjs_client.set_default_workspace("u1", None)
    nextjs_client.set_default_workspace("u1", "ws2", only_if_unset=True)
    assert all(url.endswith("/api/internal/user/u1/default-workspace") for url, _ in sent)
    assert [p for _, p in sent] == [
        {"workspaceId": "ws1", "onlyIfUnset": False},
        {"workspaceId": None, "onlyIfUnset": False},
        {"workspaceId": "ws2", "onlyIfUnset": True},
    ]
