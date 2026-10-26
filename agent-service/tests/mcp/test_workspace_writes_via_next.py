"""`update_workspace` through the Next.js `update-workspace` route gives the same tool results.

`WORKSPACE_WRITES_VIA_NEXT` moves the validation and the write of MCP
`update_workspace` from this file to `editWorkspace` in
`src/lib/workspaces/update-workspace.ts`, the function the web app and
`PATCH /api/v1/workspaces/{id}` call. It ships OFF; this file proves flipping it
changes nothing the model sees.

`test/fixtures/workspace-edit-contract.json` holds a workspace and the calls.
`expected` (the tool result) and `request` (what the tool sends the route) are
written here with `WORKSPACE_EDIT_CONTRACT_WRITE=1`; `route` (what the route
answers for `request`) is written by `test/unit/internal-update-workspace.test.ts`,
which then requires the route to keep answering it. Every case runs twice:

* switch OFF, through the real Python on an in-memory copy of the workspace;
* switch ON, with the route answering the recorded `route`.

Both tool results must be identical, and the OFF one must still be `expected`.
"""

from __future__ import annotations

import copy
import json
import os
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.firestore import workspace
from app.mcp import context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/workspace-edit-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
ACTOR = FIXTURE["actorId"]
WID = FIXTURE["workspaceId"]
RECORD = os.environ.get("WORKSPACE_EDIT_CONTRACT_WRITE") == "1"
CASES = FIXTURE["cases"]


class _Doc:
    def __init__(self, store, doc_id):
        self._store = store
        self._id = doc_id

    def get(self):
        data = self._store.get(self._id)
        return SimpleNamespace(id=self._id, exists=data is not None, to_dict=lambda: copy.deepcopy(data))

    def update(self, updates):
        data = self._store[self._id]
        for path, value in updates.items():
            *parents, leaf = path.split(".")
            target = data
            for key in parents:
                target = target.setdefault(key, {})
            if hasattr(value, "value") and type(value).__name__ == "Increment":
                target[leaf] = (target.get(leaf) or 0) + value.value
            else:
                target[leaf] = value


class _Db:
    def __init__(self):
        self.store = copy.deepcopy(FIXTURE["store"])

    def collection(self, name):
        assert name == "workspaces"
        return SimpleNamespace(document=lambda doc_id: _Doc(self.store, doc_id))


@pytest.fixture
def env(monkeypatch):
    async def resolve(_w):
        return WID

    async def stamp(payload, _wid, **_kwargs):
        return payload

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    user = context._user_id.set(ACTOR)
    yield
    context._user_id.reset(user)


async def _run(monkeypatch, case, *, via_next: bool, answer=None):
    db = _Db()
    monkeypatch.setattr(workspace, "get_db", lambda: db)
    calls = []

    def route(wid, *, actor_id, fields):
        calls.append({"wid": wid, "actor": actor_id, "fields": copy.deepcopy(fields)})
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(nextjs_client, "update_workspace", route)
    return await server.update_workspace_tool(**case["args"]), calls, db


def _route_answer(case):
    """The recorded route answer, as `_call` hands it over: a body, or a refusal."""
    route = case["route"]
    if route["status"] >= 400:
        return nextjs_client.InternalRefusal(route["body"])
    return route["body"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_the_tool_answers_the_recorded_result(env, monkeypatch, case):
    assert "route" in case, "run WORKSPACE_EDIT_CONTRACT_WRITE=1 jest test/unit/internal-update-workspace.test.ts"
    on, calls, db = await _run(monkeypatch, case, via_next=True, answer=_route_answer(case))
    assert on == case["expected"], "the tool no longer answers what the fixture recorded"
    assert calls == [{"wid": WID, "actor": ACTOR, "fields": case["request"]}]
    assert db.store == FIXTURE["store"], "with the switch on, the agent writes nothing itself"


def test_fixture_written():
    if RECORD:
        FIXTURE_PATH.write_text(json.dumps(FIXTURE, indent=2, ensure_ascii=False) + "\n")
    assert all("expected" in c and "request" in c for c in CASES), "run with WORKSPACE_EDIT_CONTRACT_WRITE=1"


async def test_an_unknown_timezone_is_refused(env, monkeypatch):
    """The one deliberate difference from the old Python path, which stored any string."""
    case = {"args": {"timezone": "Mars/Olympus"}}
    refusal = nextjs_client.InternalRefusal(
        {"error": "invalid_timezone", "param": "timezone", "value": "Mars/Olympus", "message": "..."}
    )
    on, _, _ = await _run(monkeypatch, case, via_next=True, answer=refusal)
    assert on == {"error": "Unknown timezone 'Mars/Olympus'. Use an IANA name, e.g. 'Europe/Madrid'."}


async def test_on_a_route_failure_reads_as_the_python_failure(env, monkeypatch):
    case = {"args": {"name": "Acme"}}
    for failure in (nextjs_client.InternalServerError("boom", 500), RuntimeError("connection reset")):
        out, _, _ = await _run(monkeypatch, case, via_next=True, answer=failure)
        assert out == {"error": "Failed to update the workspace."}


def test_the_client_posts_to_the_update_workspace_route(monkeypatch):
    sent = {}

    def fake_call(url, payload, *, timeout=30):
        sent.update(url=url, payload=payload, timeout=timeout)
        return {"updatedFields": []}

    monkeypatch.setattr(nextjs_client, "_call", fake_call)
    nextjs_client.update_workspace("ws1", actor_id="u1", fields={"name": "Acme", "tagOutboundLinks": False})
    assert sent["url"].endswith("/api/internal/workspace/ws1/update-workspace")
    assert sent["payload"] == {"actorId": "u1", "name": "Acme", "tagOutboundLinks": False}
