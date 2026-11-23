"""`list_posts(attention=true)`: the one-call "what needs the user" check.

Agents checking the queue called list_posts once per status and get_post per
row (2026-11). The buckets are built in Next.js
(`agentAttention`, `test/unit/agent-attention.test.ts`); this pins the tool's
side: what it sends the route, that it adds the stamps, and that it does not
read `recentFailures` again beside its own `failed`.
"""

from unittest.mock import AsyncMock, patch

import pytest

from app.analytics import mcp_results
from app.mcp import context, nextjs_client, server

WID = "ws1"
ACTOR = "u1"

ANSWER = {
    "attentionCounts": {"failed": 1, "willFail": 1, "pendingApproval": 0, "drafts": 7, "upcoming": 12},
    "failed": [
        {
            "id": "p1",
            "accountId": "a1",
            "platform": "x",
            "status": "failed",
            "time": "2026-11-08T10:00:00+00:00",
            "text": "launch day",
            "advice": "Reconnect X.",
            "autoRetrying": True,
        }
    ],
    "willFail": [
        {"id": "s9", "accountId": "a3", "platform": "linkedin", "status": "scheduled", "time": "2026-11-11T09:00:00+00:00", "text": "hiring", "accountName": "Pizza LinkedIn"}
    ],
    "pendingApproval": [],
    "drafts": [
        {"id": "d1", "accountId": "a2", "platform": "tiktok", "status": "draft", "time": None, "text": "hi", "stale": True, "mediaRequired": True}
    ],
    "upcoming": [
        {"id": "s1", "accountId": "a1", "platform": "x", "status": "scheduled", "time": "2026-11-10T09:00:00+00:00", "text": "soon"}
    ],
}


@pytest.fixture(autouse=True)
def _ctx(monkeypatch):
    context.set_user_context(ACTOR, ["read"])

    async def _wid(_workspace_id=None):
        return WID

    monkeypatch.setattr(server, "_resolve_wid", _wid)


def _stamps():
    return (
        patch.object(server, "get_connections_modified_at", return_value=None),
        patch.object(server, "get_default_workspace_switched_at", new=AsyncMock(return_value=None)),
        patch.object(server, "get_user_workspaces", new=AsyncMock(return_value=[{"id": WID, "name": "W"}])),
    )


@pytest.mark.asyncio
async def test_one_call_answers_the_buckets_with_the_stamp(monkeypatch):
    seen = []

    def call(wid, *, actor_id, **body):
        seen.append({"wid": wid, "actor": actor_id, **body})
        return dict(ANSWER)

    monkeypatch.setattr(nextjs_client, "list_posts", call)
    monkeypatch.setattr(server, "get_recent_failed_posts", lambda _w: pytest.fail("failed is the bucket"))
    a, b, c = _stamps()
    with a, b, c:
        result = await server.list_posts(attention=True, status="draft")

    assert seen == [{"wid": WID, "actor": ACTOR, "limit": server.ATTENTION_PER_BUCKET, "attention": True}]
    assert result["attentionCounts"] == ANSWER["attentionCounts"]
    assert result["failed"][0]["advice"] == "Reconnect X."
    # Posts that fail at their time unless their account is reconnected (#3274), relayed as the route answers.
    assert result["willFail"] == ANSWER["willFail"]
    assert "recentFailures" not in result
    assert result["activeWorkspace"]["id"] == WID


@pytest.mark.asyncio
async def test_a_route_failure_is_an_error_not_a_raise(monkeypatch):
    def boom(*_a, **_k):
        raise nextjs_client.InternalServerError("500")

    monkeypatch.setattr(nextjs_client, "list_posts", boom)
    assert await server.list_posts(attention=True) == {"error": "Failed to list posts."}


def test_the_summary_shows_which_buckets_fired():
    summary = mcp_results.summarize_result(ANSWER)
    assert summary["attentionCounts"] == ANSWER["attentionCounts"]
    assert summary["failed[]"] == {"platform": {"x": 1}, "status": {"failed": 1}, "advice": 1, "autoRetrying": 1}
    assert summary["drafts[]"]["stale"] == 1 and summary["drafts[]"]["mediaRequired"] == 1


def test_the_parameter_is_described_and_the_instructions_point_at_it():
    tool = {t.name: t for t in server.mcp._tool_manager.list_tools()}["list_posts"]
    assert "attention" in tool.parameters["properties"]
    assert "list_posts(attention=true)" in server.mcp.instructions
