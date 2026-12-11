"""MCP `manage_routine`: Autopilot set up from the chat (`src/lib/routines/`).

The tool is transport: it checks the action and the scope, maps its
snake_case arguments to the engine's fields and relays the internal
`routines` route's answer or refusal. A Claude routine token passes through
to Next.js (sealed there) and never reaches a log or an analytics event.
"""

from __future__ import annotations

import json
import logging

import pytest
from mcp import MCPError

from app.mcp import context, nextjs_client, server

TOKEN = "sk-ant-oat01-SECRETTOKENVALUE1234"
FIRE_URL = "https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire"


@pytest.fixture
def calls(monkeypatch):
    sent: list[dict] = []

    async def resolve(_w=None, _routine_id=None):
        return "ws1"

    def fake(workspace_id, *, actor_id, op, routine_id=None, fields=None):
        sent.append({"wid": workspace_id, "actor": actor_id, "op": op, "routine_id": routine_id, "fields": fields})
        return {"routine": {"id": routine_id or "r-new", "sentence": "Every Monday at 09:00, Claude schedules up to 2 posts on LinkedIn."}}

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(nextjs_client, "manage_routine", fake)
    context.set_user_context("u1", ["read", "write", "publish"])
    return sent


async def test_an_unknown_action_is_refused_before_anything_is_sent(calls):
    out = await server.manage_routine(action="explode")
    assert out["error"] == "invalid_arguments"
    assert calls == []


async def test_actions_on_one_routine_need_its_id(calls):
    out = await server.manage_routine(action="pause")
    assert out["error"] == "invalid_arguments" and "list" in out["nextStep"]
    assert calls == []


async def test_create_maps_fields_to_the_engine(calls):
    out = await server.manage_routine(
        action="create",
        name="Weekly specials",
        brief="This week's special pizza",
        account_ids=["acc1"],
        cadence={"kind": "every_n_days", "every_days": 2, "time": "09:00", "timezone": "Europe/Madrid"},
        mode="schedule",
        trigger={"kind": "webhook"},
    )
    assert out["routine"]["id"] == "r-new"
    [call] = calls
    assert call["op"] == "create" and call["actor"] == "u1" and call["wid"] == "ws1"
    f = call["fields"]
    assert f["accountIds"] == ["acc1"]
    assert f["cadence"] == {"kind": "interval", "everyDays": 2, "time": "09:00", "timezone": "Europe/Madrid"}
    assert f["maxPostsPerRun"] == 3  # the default on create
    assert f["trigger"] == {"kind": "webhook"}


@pytest.mark.parametrize(
    "trigger",
    [
        {"kind": "claude_routine", "fire_url": FIRE_URL, "token": TOKEN},
        {"kind": "claude_routine"},
        {"kind": "own_scheduler", "token": TOKEN},
        {"kind": "webhook", "fireUrl": FIRE_URL},
    ],
)
async def test_a_claude_token_never_travels_through_the_tool(calls, trigger):
    # A Claude routine token is Anthropic's credential: the user pastes it on
    # the routine's page in Antwork, and the tool sends nothing on.
    for action, extra in (("create", {"name": "Weekly"}), ("update", {"routine_id": "r1"})):
        out = await server.manage_routine(action=action, trigger=trigger, **extra)
        assert out["error"] == "claude_trigger_set_in_antwork"
        assert "autopilotUrl" in out["nextStep"]
        assert TOKEN not in str(out)
    assert calls == []


def test_the_description_asks_for_no_token():
    tool = {t.name: t for t in server.mcp._tool_manager.list_tools()}["manage_routine"]
    text = tool.description or ""
    assert "fire_url" not in text and "Generate token" not in text
    assert "takes neither" in " ".join(text.split())


async def test_weekly_cadence_keeps_its_days(calls):
    await server.manage_routine(
        action="update", routine_id="r1", cadence={"kind": "weekly", "days": [1, 4], "time": "08:30", "timezone": "UTC"}
    )
    assert calls[0]["fields"] == {"cadence": {"kind": "weekly", "days": [1, 4], "time": "08:30", "timezone": "UTC"}}


async def test_pause_resume_delete_run_now_send_only_the_op(calls):
    for act in ("pause", "resume", "delete", "run_now", "get"):
        await server.manage_routine(action=act, routine_id="r1")
    assert [(c["op"], c["routine_id"], c["fields"]) for c in calls] == [
        (a, "r1", None) for a in ("pause", "resume", "delete", "run_now", "get")
    ]


async def test_writes_need_the_publish_scope_reads_do_not(calls):
    context.set_user_context("u1", ["read"])
    await server.manage_routine(action="list")
    with pytest.raises(MCPError):
        await server.manage_routine(action="create", name="x")
    assert [c["op"] for c in calls] == ["list"]


async def test_a_refusal_is_relayed_with_its_code(monkeypatch, calls):
    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal(
            {"error": "routine_limit_reached", "message": "The Free plan keeps 1 routine.", "upgradeUrl": "https://antwork.io/billing"}
        )

    monkeypatch.setattr(nextjs_client, "manage_routine", refuse)
    out = await server.manage_routine(action="create", name="x")
    assert out == {"error": "routine_limit_reached", "message": "The Free plan keeps 1 routine.", "upgradeUrl": "https://antwork.io/billing"}


async def test_a_failure_never_logs_the_arguments(monkeypatch, calls, caplog):
    def boom(*_a, **_k):
        raise RuntimeError("connection reset")

    monkeypatch.setattr(nextjs_client, "manage_routine", boom)
    with caplog.at_level(logging.DEBUG):
        out = await server.manage_routine(
            action="create", name="x", brief=TOKEN, trigger={"kind": "webhook"}
        )
    assert out == {"error": "Failed to manage the routine."}
    assert TOKEN not in caplog.text
    assert TOKEN not in json.dumps(out)
