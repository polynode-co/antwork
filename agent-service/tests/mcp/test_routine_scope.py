"""`routine_id` reaches Next.js with the client running the routine, and never outlives its call.

Routines (`src/lib/routines/`) run in the user's own AI: a scheduled task calls
get_post_context(routine_id=…), then create_post / schedule_post / publish_post
with the same id. The tools set `nextjs_client.routine_scope` at entry; the
four Next.js calls that carry it add `routineId` and `client` to their payload,
where the routine's mode, accounts and post limit are enforced.
"""

from __future__ import annotations

import pytest

from app.mcp import context, nextjs_client, server


@pytest.fixture
def env(monkeypatch):
    async def resolve(_w=None):
        return "ws1"

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    context.set_user_context("u1", ["read", "write", "publish"])
    context.set_client_name("claude-ai")
    yield
    nextjs_client.routine_scope.set(None)


def _capture(monkeypatch):
    sent: list[dict] = []

    def fake_call(url, payload, *, timeout=30):
        sent.append({"url": url, "payload": payload})
        return {"result": {"workspace": {"name": "W"}}}

    monkeypatch.setattr(nextjs_client, "_call", fake_call)
    return sent


async def test_get_post_context_sends_the_routine_and_the_client(monkeypatch, env):
    sent = _capture(monkeypatch)
    await server.get_post_context(routine_id="r1")
    body = sent[-1]["payload"]
    assert sent[-1]["url"].endswith("/post-context")
    assert body["routineId"] == "r1"
    assert body["client"] == server.client_surface("claude-ai")
    # No account named: Next.js reads the routine's own accounts.
    assert "accountIds" not in body and "accountId" not in body


async def test_a_call_without_routine_id_clears_an_earlier_scope(monkeypatch, env):
    sent = _capture(monkeypatch)
    await server.get_post_context(routine_id="r1")
    await server.get_post_context(account_id="acc1")
    assert "routineId" not in sent[-1]["payload"]


def test_the_dispatch_and_draft_payloads_carry_the_scope(monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, **_k: sent.append(payload) or {})
    nextjs_client.routine_scope.set({"routineId": "r9", "client": "chatgpt"})
    try:
        nextjs_client.schedule_post("ws", "p1", "next_slot", actor_id="u1")
        nextjs_client.publish_post("ws", "p1", actor_id="u1")
        nextjs_client.create_drafts("ws", [{"accountId": "a", "text": "t"}], owner_id="u1", request_id="rq")
    finally:
        nextjs_client.routine_scope.set(None)
    assert all(p["routineId"] == "r9" and p["client"] == "chatgpt" for p in sent)
    nextjs_client.publish_post("ws", "p1", actor_id="u1")
    assert "routineId" not in sent[-1]


def test_routine_refusals_are_expected_outcomes():
    from app.analytics import mcp_results

    for code in ("routine_drafts_only", "routine_no_publish", "routine_run_full", "routine_paused"):
        assert code in mcp_results._EXPECTED_CODES, code


def test_a_routine_draft_follows_the_routine_instead_of_asking_the_user():
    def result():
        return server._draft_result_from_row(
            "ws1", {"postId": "p1", "platform": "linkedin", "text": "t", "accountId": "a1", "accountName": "A", "accountHandle": "a"}, spec={}, scheduled_for=None,
            campaign_id=None, media_urls=None, needs_reconnect=[],
        )

    assert result()["nextStep"] == server.DRAFT_SAVED_NEXT_STEP
    nextjs_client.routine_scope.set({"routineId": "r1", "client": "claude"})
    try:
        assert result()["nextStep"] == server.ROUTINE_DRAFT_NEXT_STEP
    finally:
        nextjs_client.routine_scope.set(None)


# --- the routine's workspace, not the default (#3033) ---------------------------


@pytest.fixture
def two_workspaces(monkeypatch):
    """A user in workspaces A (the default) and B; routine `rB` lives in B."""

    async def workspaces():
        return [{"id": "wsA", "name": "A"}, {"id": "wsB", "name": "B"}]

    async def default():
        return "wsA"

    routines = {"rB": "wsB", "rElsewhere": "wsOther"}
    monkeypatch.setattr(context, "get_user_workspaces", workspaces)
    monkeypatch.setattr(context, "get_user_default_workspace_id", default)
    monkeypatch.setattr(context, "_routine_workspace_sync", lambda routine_id: routines.get(routine_id))
    context.set_user_context("u1", ["read", "write", "publish"])
    context.set_client_name("claude-ai")
    yield
    nextjs_client.routine_scope.set(None)


async def test_get_post_context_reads_the_routines_workspace_not_the_default(monkeypatch, two_workspaces):
    sent = _capture(monkeypatch)
    await server.get_post_context(routine_id="rB")
    assert "/workspace/wsB/post-context" in sent[-1]["url"]
    assert sent[-1]["payload"]["routineId"] == "rB"


async def test_a_named_workspace_still_wins_over_the_routines(monkeypatch, two_workspaces):
    sent = _capture(monkeypatch)
    await server.get_post_context(routine_id="rB", workspace_id="wsA")
    assert "/workspace/wsA/post-context" in sent[-1]["url"]


async def test_a_routine_outside_the_users_workspaces_falls_back_to_the_default(two_workspaces):
    # Unknown, or in a workspace the user does not belong to: the default, and Next.js refuses it.
    assert await context.resolve_workspace_id(None, "rElsewhere") == "wsA"
    assert await context.resolve_workspace_id(None, "nope") == "wsA"
    assert await context.resolve_workspace_id(None, "a/b") == "wsA"
    # No routine named: the default, and no routine read.
    assert await context.resolve_workspace_id() == "wsA"


async def test_a_failed_routine_read_falls_back_to_the_default(monkeypatch, two_workspaces):
    def boom(_routine_id):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(context, "_routine_workspace_sync", boom)
    assert await context.resolve_workspace_id(None, "rB") == "wsA"


async def test_manage_routine_goes_to_the_routines_workspace(monkeypatch, two_workspaces):
    seen: list[str] = []

    def fake(wid, **kwargs):
        seen.append(wid)
        return {"routine": {"id": "rB"}}

    monkeypatch.setattr(nextjs_client, "manage_routine", fake)
    await server.manage_routine(action="get", routine_id="rB")
    await server.manage_routine(action="list")
    assert seen == ["wsB", "wsA"]
