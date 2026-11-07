"""Recurring posts and the evergreen queue over MCP (2026-11-07).

`update_post(repeat=…, evergreen=…)` and `list_posts(recurring=true)` go to
Next.js's internal recurrence route; refusals come back with their code.
"""

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws1"
ACTOR = "u1"


@pytest.fixture(autouse=True)
def _ctx(monkeypatch):
    context.set_user_context(ACTOR, ["read", "write", "publish"])

    async def _wid(_workspace_id=None):
        return WID

    monkeypatch.setattr(server, "resolve_workspace_id", _wid)
    monkeypatch.setattr(server, "_resolve_wid", _wid)


def _record(monkeypatch):
    seen = []

    def call(wid, *, actor_id, op, post_id=None, **fields):
        seen.append({"wid": wid, "actor": actor_id, "op": op, "post": post_id, **fields})
        if op == "list":
            return {"recurrences": [{"id": "p1", "kind": "repeat"}]}
        return {"recurrence": None if op == "stop" else {"id": post_id, "kind": "repeat", "status": "active"}}

    monkeypatch.setattr(nextjs_client, "recurrence", call)
    return seen


async def test_repeat_alone_sets_the_rule_without_touching_the_post(monkeypatch):
    seen = _record(monkeypatch)
    monkeypatch.setattr(server, "_update_one", lambda *_a, **_k: pytest.fail("no post fields"))
    result = await server.update_post_tool(post_id="p1", repeat={"every": 2, "unit": "week"}, variants=["B"])
    assert seen == [{"wid": WID, "actor": ACTOR, "op": "set", "post": "p1", "repeat": {"every": 2, "unit": "week"}, "variants": ["B"]}]
    assert result["success"] is True
    assert result["recurrence"]["kind"] == "repeat"


@pytest.mark.parametrize(("value", "op"), [("pause", "pause"), ("Resume", "resume"), ("stop", "stop")])
async def test_repeat_words_pause_resume_and_stop(monkeypatch, value, op):
    seen = _record(monkeypatch)
    await server.update_post_tool(post_id="p1", repeat=value)
    assert seen[0]["op"] == op


async def test_evergreen_false_stops_and_true_sets_the_pace(monkeypatch):
    seen = _record(monkeypatch)
    await server.update_post_tool(post_id="p1", evergreen=False)
    await server.update_post_tool(post_id="p1", evergreen=True, evergreen_per_week=5)
    assert [s["op"] for s in seen] == ["stop", "set"]
    assert seen[1]["evergreen"] is True and seen[1]["evergreenPerWeek"] == 5


async def test_a_refusal_comes_back_with_its_code(monkeypatch):
    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal({"error": "recurring_requires_upgrade", "message": "Paid plans.", "upgradeUrl": "u"})

    monkeypatch.setattr(nextjs_client, "recurrence", refuse)
    result = await server.update_post_tool(post_id="p1", evergreen=True)
    assert result["error"] == "recurring_requires_upgrade"
    assert result["upgradeUrl"] == "u"


async def test_one_post_at_a_time_and_only_known_words(monkeypatch):
    _record(monkeypatch)
    many = await server.update_post_tool(post_ids=["p1", "p2"], evergreen=True)
    assert many["error"] == "invalid_arguments"
    odd = await server.update_post_tool(post_id="p1", repeat="monthly")
    assert odd["error"] == "invalid_arguments"


async def test_list_posts_recurring_lists_them(monkeypatch):
    seen = _record(monkeypatch)
    result = await server.list_posts(recurring=True)
    assert seen[0]["op"] == "list"
    assert result == {"recurrences": [{"id": "p1", "kind": "repeat"}]}
