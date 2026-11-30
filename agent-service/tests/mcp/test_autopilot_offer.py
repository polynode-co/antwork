"""The offers that follow the workspace's first published post.

Autopilot (#2640, decided 2026-11-10) and, before it, the same post on a
second network (#3626, flagged; Next.js decides it, mocked here). Pinned: when
each rides on a publish result, their order, that they never overwrite a
tool's own `nextStep` or break the result, and that the AI acting on the
second-network offer is counted once.
"""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from app.firestore import posts as posts_fs
from app.mcp import server

WID = "ws1"
UID = "user-1"

DRAFT_OFFER = {
    "kind": "draft",
    "publishedPlatform": "linkedin",
    "variant": "test",
    "accountId": "acc-x",
    "platform": "x",
    "accountName": "Acme on X",
    "sourcePostId": "p1",
}
CONNECT_OFFER = {"kind": "connect", "publishedPlatform": "linkedin", "variant": "test"}


@pytest.fixture
def first(monkeypatch):
    """A first publish with no routine; Next.js offers nothing unless a test says so."""
    state = {"first": True, "routine": False, "offer": None, "calls": [], "next_calls": [], "captured": []}

    def _only(wid, ids):
        state["calls"].append((wid, list(ids)))
        return state["first"]

    def _offer(wid, *, actor_id, post_ids):
        state["next_calls"].append((wid, actor_id, list(post_ids)))
        if isinstance(state["offer"], Exception):
            raise state["offer"]
        return {"offer": state["offer"], "variant": "test" if state["offer"] else "control"}

    async def _capture(distinct_id, event, properties=None, **_kw):
        state["captured"].append((distinct_id, event, properties))

    monkeypatch.setattr(server, "only_published", _only)
    monkeypatch.setattr(server, "workspace_has_routine", lambda wid: state["routine"])
    monkeypatch.setattr(server.nextjs_client, "second_network_offer", _offer)
    monkeypatch.setattr(server, "get_user_id", lambda: UID)
    monkeypatch.setattr(server.analytics, "capture_async", _capture)
    server.nextjs_client.routine_scope.set(None)
    server._SECOND_NETWORK_PENDING.clear()
    yield state
    server._SECOND_NETWORK_PENDING.clear()


async def test_first_publish_adds_autopilot_offer(first):
    out = await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    assert out["nextStep"] == server.AUTOPILOT_OFFER_NEXT_STEP
    assert out["autopilotUrl"].endswith(f"/workspace/{WID}/routines")
    assert "secondNetworkOffer" not in out
    assert first["calls"] == [(WID, ["p1"])]
    assert first["next_calls"] == [(WID, UID, ["p1"])]


async def test_later_publish_has_no_offer(first):
    first["first"] = False
    first["offer"] = DRAFT_OFFER
    out = await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    assert "nextStep" not in out and "autopilotUrl" not in out and "secondNetworkOffer" not in out
    assert first["next_calls"] == []


async def test_draft_offer_comes_before_autopilot(first):
    """Two networks connected, posted on one: draft it for the other, then Autopilot."""
    first["offer"] = DRAFT_OFFER
    out = await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    step = out["nextStep"]
    assert step.startswith("This is the workspace's first published post.")
    assert 'create_post(account_id="acc-x")' in step and "Acme on X (x)" in step
    assert step.index("create_post") < step.index("Autopilot")
    assert server.AUTOPILOT_AFTER_SECOND_NETWORK_STEP in step
    assert out["secondNetworkOffer"] == {
        "kind": "draft",
        "accountId": "acc-x",
        "platform": "x",
        "accountName": "Acme on X",
    }
    assert out["autopilotUrl"].endswith(f"/workspace/{WID}/routines")


async def test_connect_offer_on_one_network(first):
    first["offer"] = CONNECT_OFFER
    out = await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    assert out["nextStep"].startswith(
        server.SECOND_NETWORK_CONNECT_NEXT_STEP.format(platform="linkedin")
    )
    assert "get_connection_urls" in out["nextStep"]
    assert out["secondNetworkOffer"] == {"kind": "connect", "publishedPlatform": "linkedin"}


async def test_second_network_without_autopilot_when_a_routine_exists(first):
    first["offer"] = CONNECT_OFFER
    first["routine"] = True
    out = await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    assert "Autopilot" not in out["nextStep"] and "autopilotUrl" not in out
    assert out["secondNetworkOffer"]["kind"] == "connect"


async def test_flag_off_is_todays_behaviour(first):
    """The control group: Next.js answers no offer, the result is the Autopilot one alone."""
    first["offer"] = None
    out = await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    assert out["nextStep"] == server.AUTOPILOT_OFFER_NEXT_STEP
    assert "secondNetworkOffer" not in out
    assert server._SECOND_NETWORK_PENDING == {}


async def test_failed_offer_read_keeps_autopilot(first):
    first["offer"] = RuntimeError("next down")
    out = await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    assert out["nextStep"] == server.AUTOPILOT_OFFER_NEXT_STEP


@pytest.mark.parametrize(
    "payload,ids",
    [
        ({"postId": "p1", "nextStep": "keep me"}, ["p1"]),
        ({"error": "nope"}, ["p1"]),
        ({"postId": "p1"}, []),
    ],
)
async def test_skips_without_reading(first, payload, ids):
    out = await server._with_first_publish_offers(dict(payload), WID, ids)
    assert out.get("nextStep") == payload.get("nextStep")
    assert first["calls"] == [] and first["next_calls"] == []


async def test_routine_run_has_no_offer(first):
    server.nextjs_client.routine_scope.set({"routineId": "r1", "client": "claude"})
    try:
        out = await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    finally:
        server.nextjs_client.routine_scope.set(None)
    assert "nextStep" not in out
    assert first["calls"] == []


async def test_failed_read_ships_result(monkeypatch):
    def _boom(*_a):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(server, "only_published", _boom)
    server.nextjs_client.routine_scope.set(None)
    out = await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    assert out == {"postId": "p1"}


async def test_draft_offer_accepted_once_by_create_post_for_its_account(first):
    first["offer"] = DRAFT_OFFER
    await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    await server._second_network_accepted(WID, account_ids=["acc-other"])
    await server._second_network_accepted(WID, connect=True)
    assert first["captured"] == []
    await server._second_network_accepted(WID, account_ids=[None, "acc-x"])
    await server._second_network_accepted(WID, account_ids=["acc-x"])
    assert len(first["captured"]) == 1
    uid, event, props = first["captured"][0]
    assert (uid, event) == (UID, "second_network_offer_accepted")
    assert props["offer"] == "draft" and props["platform"] == "x"
    assert props["variant"] == "test" and props["$feature/second-network-offer"] == "test"


async def test_connect_offer_accepted_by_get_connection_urls(first):
    first["offer"] = CONNECT_OFFER
    await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    await server._second_network_accepted(WID, account_ids=["acc-x"])
    assert first["captured"] == []
    await server._second_network_accepted(WID, connect=True)
    assert [e for _, e, _ in first["captured"]] == ["second_network_offer_accepted"]
    assert first["captured"][0][2]["offer"] == "connect"


async def test_no_offer_nothing_to_accept(first):
    await server._with_first_publish_offers({"postId": "p1"}, WID, ["p1"])
    await server._second_network_accepted(WID, connect=True)
    await server._second_network_accepted(WID, account_ids=["acc-x"])
    assert first["captured"] == []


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


@pytest.mark.parametrize(
    "published,ids,expected",
    [
        (["p1"], ["p1"], True),
        (["old", "p1"], ["p1"], False),
        ([], [], False),
    ],
)
def test_only_published_ignores_routines(monkeypatch, published, ids, expected):
    """The second-network offer's "first publish" holds with a routine too."""
    monkeypatch.setattr(posts_fs, "get_db", lambda: _db(published, 3))
    assert posts_fs.only_published(WID, ids) is expected
