"""`report_issue` and the call trail it attaches (`app/mcp/recent_calls.py`).

The engine is `src/lib/issue-reports.ts` behind the internal `issue-report`
route (`test/unit/issue-reports.test.ts` holds it). Here: the trail every
wrapped tool call leaves, what the tool sends, and that a failure to send
comes back as `{"error": ...}` with a way to reach a person.
"""

from __future__ import annotations

import pytest

from app.mcp import context, nextjs_client, recent_calls, server

USER = "user-1"


@pytest.fixture(autouse=True)
def _ctx(monkeypatch):
    context.set_user_context(USER, ["read", "write", "publish"])
    recent_calls.clear()

    async def resolve(_w=None):
        return "ws-1"

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    yield
    recent_calls.clear()


def test_a_tool_error_lands_in_the_trail_with_its_code():
    server._note_call("publish_post", {"post_id": "p1"}, result={"error": "media_required"})
    server._note_call("list_posts", {}, result={"posts": []})
    trail = recent_calls.trail_for(USER)
    assert [c["tool"] for c in trail] == ["publish_post", "list_posts"]
    assert trail[0]["ok"] is False and trail[0]["code"] == "media_required"
    assert trail[1]["ok"] is True and trail[1]["code"] is None
    assert "_ts" not in trail[0]


def test_a_raise_lands_as_is_error():
    server._note_call("get_post", {"post_id": "p1"}, raised=ValueError("boom"))
    (call,) = recent_calls.trail_for(USER)
    assert call["ok"] is False and call["code"] == "is_error" and call["message"] == "ValueError"


def test_the_report_itself_is_not_part_of_the_trail():
    server._note_call("report_issue", {"what_happened": "x"}, result={"reported": True})
    assert recent_calls.trail_for(USER) == []


def test_credentials_are_scrubbed_and_the_trail_is_bounded():
    for i in range(recent_calls.PER_USER + 5):
        server._note_call("list_posts", {"api_key": "sk_live_secret", "n": i}, result={})
    trail = recent_calls.trail_for(USER)
    assert len(trail) == recent_calls.PER_USER
    assert all("sk_live_secret" not in (c["args"] or "") for c in trail)


async def test_report_sends_the_description_and_the_trail(monkeypatch):
    server._note_call("publish_post", {"post_id": "p1"}, result={"error": "platform_error"})
    sent = {}

    def route(user_id, **kwargs):
        sent.update({"user_id": user_id, **kwargs})
        return {"ok": True, "reference": "r_1", "emailed": True}

    monkeypatch.setattr(nextjs_client, "report_issue", route)
    out = await server.report_issue(
        "publish_post said published but the post is not on Instagram",
        expected="The post on Instagram",
        tool_name="publish_post",
        post_id="p1",
    )
    assert out["reported"] is True and out["reference"] == "r_1"
    assert sent["user_id"] == USER
    assert sent["workspace_id"] == "ws-1"
    assert sent["tool_name"] == "publish_post"
    assert [c["code"] for c in sent["trail"]] == ["platform_error"]


async def test_a_filed_report_returns_the_tracker_reference_and_what_happens_next(monkeypatch):
    def route(_user_id, **_kwargs):
        return {
            "ok": True,
            "reference": "AW-42",
            "filed": True,
            "message": "Reported to the Antwork team as AW-42. Tell the user: we'll look at it, "
            "and they will get an email when it is fixed.",
        }

    monkeypatch.setattr(nextjs_client, "report_issue", route)
    out = await server.report_issue("publish_post said published but nothing is there")
    assert out["reference"] == "AW-42"
    assert "email when it is fixed" in out["message"]


def test_the_route_call_carries_the_agent_revision(monkeypatch):
    sent = {}

    def call(url, payload, timeout):
        sent.update(payload)
        return {"ok": True}

    monkeypatch.setenv("COMMIT_SHA", "abc123")
    monkeypatch.setattr(nextjs_client, "_call", call)
    nextjs_client.report_issue(
        USER, what_happened="x", expected=None, tool_name=None, post_id=None,
        workspace_id=None, client_name=None, client_surface=None, trail=[],
    )
    assert sent["agentRevision"] == "abc123"


async def test_a_failed_send_points_at_a_person(monkeypatch):
    def route(*_a, **_k):
        raise nextjs_client.InternalServerError("500")

    monkeypatch.setattr(nextjs_client, "report_issue", route)
    out = await server.report_issue("something broke")
    assert "iker.gonzalez@antwork.io" in out["error"]


def test_the_tool_is_registered_and_not_read_only():
    tool = {t.name: t for t in server.mcp._tool_manager.list_tools()}["report_issue"]
    hints = tool.annotations.model_dump(by_alias=True)
    assert hints["readOnlyHint"] is False
    assert hints["destructiveHint"] is False
