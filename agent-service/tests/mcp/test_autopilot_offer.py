"""Autopilot is first offered right after the workspace's first published post (#2640).

Decided 2026-11-10. Pinned here: when the offer rides on a publish result, and
that it never overwrites a tool's own `nextStep` or breaks the result.
"""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from app.firestore import posts as posts_fs
from app.mcp import server

WID = "ws1"


@pytest.fixture
def first(monkeypatch):
    state = {"first": True, "calls": []}

    def _check(wid, ids):
        state["calls"].append((wid, list(ids)))
        return state["first"]

    monkeypatch.setattr(server, "is_first_publish", _check)
    server.nextjs_client.routine_scope.set(None)
    return state


async def test_first_publish_adds_offer(first):
    out = await server._with_autopilot_offer({"postId": "p1"}, WID, ["p1"])
    assert out["nextStep"] == server.AUTOPILOT_OFFER_NEXT_STEP
    assert out["autopilotUrl"].endswith(f"/workspace/{WID}/routines")
    assert first["calls"] == [(WID, ["p1"])]


async def test_later_publish_has_no_offer(first):
    first["first"] = False
    out = await server._with_autopilot_offer({"postId": "p1"}, WID, ["p1"])
    assert "nextStep" not in out and "autopilotUrl" not in out


@pytest.mark.parametrize(
    "payload,ids",
    [
        ({"postId": "p1", "nextStep": "keep me"}, ["p1"]),
        ({"error": "nope"}, ["p1"]),
        ({"postId": "p1"}, []),
    ],
)
async def test_skips_without_reading(first, payload, ids):
    out = await server._with_autopilot_offer(dict(payload), WID, ids)
    assert out.get("nextStep") == payload.get("nextStep")
    assert first["calls"] == []


async def test_routine_run_has_no_offer(first):
    server.nextjs_client.routine_scope.set({"routineId": "r1", "client": "claude"})
    try:
        out = await server._with_autopilot_offer({"postId": "p1"}, WID, ["p1"])
    finally:
        server.nextjs_client.routine_scope.set(None)
    assert "nextStep" not in out
    assert first["calls"] == []


async def test_failed_read_ships_result(monkeypatch):
    def _boom(*_a):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(server, "is_first_publish", _boom)
    server.nextjs_client.routine_scope.set(None)
    out = await server._with_autopilot_offer({"postId": "p1"}, WID, ["p1"])
    assert out == {"postId": "p1"}


def _db(published_ids: list[str], routines: int):
    """A fake Firestore client: `posts` answers the published ids, `routines` N docs."""

    def _collection(name):
        query = MagicMock()
        query.where.return_value = query
        query.limit.return_value = query
        if name == "posts":
            query.stream.return_value = iter([MagicMock(id=i) for i in published_ids])
        else:
            query.stream.return_value = iter([MagicMock() for _ in range(routines)])
        return query

    db = MagicMock()
    db.collection.side_effect = _collection
    return db


@pytest.mark.parametrize(
    "published,routines,ids,expected",
    [
        (["p1"], 0, ["p1"], True),
        (["p1", "p2"], 0, ["p1", "p2"], True),
        (["old", "p1"], 0, ["p1"], False),
        (["p1"], 1, ["p1"], False),
        ([], 0, [], False),
    ],
)
def test_is_first_publish(monkeypatch, published, routines, ids, expected):
    monkeypatch.setattr(posts_fs, "get_db", lambda: _db(published, routines))
    assert posts_fs.is_first_publish(WID, ids) is expected
