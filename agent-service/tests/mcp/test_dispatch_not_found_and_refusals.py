"""The single-post dispatch lookup names a sibling workspace, and a prose 4xx reaches the model.

`schedule_post` used to answer "Failed to schedule post X for T." for every
refusal Next.js wrote as a sentence (Pinterest's board-required among them),
which agents answered by retrying. And a post in the user's other workspace
was plain "Post not found.", so agents told the user it was gone.
"""

from __future__ import annotations

import httpx
import pytest

from app.mcp import nextjs_client, server


@pytest.fixture
def two_workspaces(monkeypatch):
    posts = {"p1": {"id": "p1", "workspaceId": "ws-b", "status": "draft"}}
    monkeypatch.setattr(server, "get_post_by_id", lambda pid: posts.get(pid))
    replaced = {"old-draft": [{"postId": "new-1", "platform": "x", "accountId": "acc", "status": "scheduled"}]}
    monkeypatch.setattr(
        server, "get_posts_replacing", lambda pid, wid: replaced.get(pid, []) if wid == "ws-a" else []
    )

    async def resolve(_w):
        return "ws-a"

    async def workspaces():
        return [{"id": "ws-a", "name": "Alpha"}, {"id": "ws-b", "name": "Bravo"}]

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "get_user_workspaces", workspaces)


async def test_single_target_names_the_workspace_holding_the_post(two_workspaces):
    out = await server._single_target("p1", None)
    assert out["error"] == "post_in_other_workspace"
    assert (out["workspaceId"], out["workspaceName"]) == ("ws-b", "Bravo")
    assert "workspace_id='ws-b'" in out["message"]


async def test_single_target_on_an_unknown_id_points_at_list_posts(two_workspaces):
    out = await server._single_target("nope", None)
    assert out["error"] == "Post not found."
    assert "list_posts" in out["hint"]


async def test_a_draft_sent_from_the_web_app_names_its_new_post(two_workspaces):
    # The composer sends a loaded draft as a fresh post and
    # deletes the draft, so the AI's get_post on the old id read "not found".
    out = await server._post_not_found("old-draft", "ws-a")
    assert out["error"] == "post_replaced"
    assert [r["postId"] for r in out["replacedBy"]] == ["new-1"]


async def test_update_post_names_the_workspace_holding_the_post(two_workspaces):
    out = await server.update_post_tool(post_id="p1", text="hi")
    assert out["error"] == "post_in_other_workspace"


def _respond(monkeypatch, status: int, body: dict) -> None:
    monkeypatch.setattr(nextjs_client, "_get_headers", lambda: {})
    monkeypatch.setattr(
        nextjs_client.httpx, "post", lambda *a, **k: httpx.Response(status, json=body)
    )


def test_a_code_beside_a_sentence_is_a_coded_refusal(monkeypatch):
    _respond(monkeypatch, 400, {"error": "Choose a Pinterest board first.", "code": "pinterest_board_required"})
    with pytest.raises(nextjs_client.InternalRefusal) as raised:
        nextjs_client._call("http://next/x", {})
    assert raised.value.payload["error"] == "pinterest_board_required"
    assert raised.value.payload["message"] == "Choose a Pinterest board first."


def test_a_5xx_with_a_code_stays_a_server_error(monkeypatch):
    _respond(monkeypatch, 500, {"error": "Something broke.", "code": "internal_error"})
    with pytest.raises(nextjs_client.InternalServerError):
        nextjs_client._call("http://next/x", {})


async def test_schedule_relays_a_prose_4xx(monkeypatch):
    async def queue(*_a, **_k):
        raise nextjs_client.InternalServerError("Post does not belong to this workspace", 403)

    monkeypatch.setattr(server, "_queue_schedule", queue)
    out = await server._schedule_single({"id": "p1"}, "ws-a", "2026-11-01T10:00:00Z")
    assert out == {"error": "Post does not belong to this workspace", "postId": "p1"}


async def test_schedule_keeps_the_generic_answer_for_a_5xx(monkeypatch):
    async def queue(*_a, **_k):
        raise nextjs_client.InternalServerError("boom", 500)

    monkeypatch.setattr(server, "_queue_schedule", queue)
    out = await server._schedule_single({"id": "p1"}, "ws-a", "2026-11-01T10:00:00Z")
    assert out == {"error": "Failed to schedule post p1 for 2026-11-01T10:00:00Z."}


# The next step on a published post (MCP intent review: a conversation that met
# `post_already_published` could end there).


def test_a_published_post_refusal_names_the_live_post_and_the_next_step():
    post = {
        "status": "published",
        "platformStatus": {"x": {"status": "success", "publishedUrl": "https://x.com/a/status/1"}},
    }
    out = server._published_post_refusal(post, "p9")
    assert out["error"] == "post_already_published"
    assert out["liveUrl"] == "https://x.com/a/status/1"
    assert "create a new post" in out["nextStep"]
    assert "delete_from_platforms" in out["nextStep"]


def test_a_published_post_refusal_without_a_recorded_url_still_answers():
    out = server._published_post_refusal({"status": "published"}, "p9")
    assert "liveUrl" not in out
    assert out["nextStep"]


def test_a_draft_is_not_refused_as_published():
    assert server._published_post_refusal({"status": "draft"}, "p9") is None


async def test_delete_post_on_an_unknown_id_points_at_list_posts(two_workspaces):
    out = await server.delete_post_tool(post_id="nope")
    assert out["error"] == "Post not found."
    assert "list_posts" in out["hint"]


async def test_delete_post_names_the_workspace_holding_the_post(two_workspaces):
    out = await server.delete_post_tool(post_id="p1")
    assert out["error"] == "post_in_other_workspace"
