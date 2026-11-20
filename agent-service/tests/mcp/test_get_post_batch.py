"""get_post(post_ids=[...]): several posts read in one call.

Agents verifying approved drafts, or checking the queue, called get_post once per post.
"""

from __future__ import annotations

from app.mcp import server


def _wire(monkeypatch, wid: str | None = "ws1"):
    reads: list[tuple[str, str]] = []

    async def resolve(_wid=None):
        return wid

    async def read(post_id, user_wid):
        reads.append((post_id, user_wid))
        if post_id == "gone":
            return dict(server._NOT_FOUND)
        if post_id == "old":
            # Sent to two accounts: which one the AI meant is its call.
            return {"error": "post_replaced", "postId": "old", "replacedBy": [{"postId": "new-a"}, {"postId": "new-b"}]}
        if post_id == "sent":
            return {"error": "post_replaced", "postId": "sent", "replacedBy": [{"postId": "p9", "platform": "instagram"}]}
        if post_id == "sent-to-gone":
            return {"error": "post_replaced", "postId": "sent-to-gone", "replacedBy": [{"postId": "gone"}]}
        return {"id": post_id, "text": f"copy {post_id}", "status": "draft", "editUrl": f"https://antwork.io/e/{post_id}"}

    async def not_found(post_id, _wid, _post=None):
        return {"error": "post_in_other_workspace", "postId": post_id, "workspaceId": "ws2"}

    async def stamp(payload, wid, **_):
        return {**payload, "activeWorkspace": {"id": wid}}

    async def comments(*_a, **_k):
        raise AssertionError("no comments in a batch")

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "_read_post_in", read)
    monkeypatch.setattr(server, "_post_not_found", not_found)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_post_comments", comments)
    return reads


async def test_one_entry_per_id_in_order_with_its_own_error(monkeypatch):
    reads = _wire(monkeypatch)
    out = await server.get_post(post_ids=["p1", "gone", "old", "p1", "p2"])
    assert [r[0] for r in reads] == ["p1", "gone", "old", "p2"]
    assert [r.get("id") or r["postId"] for r in out["posts"]] == ["p1", "gone", "old", "p2"]
    assert out["posts"][0] == {"id": "p1", "text": "copy p1", "status": "draft", "editUrl": "https://antwork.io/e/p1"}
    assert out["posts"][1]["postId"] == "gone" and out["posts"][1]["error"] == "Post not found."
    assert [r["postId"] for r in out["posts"][2]["replacedBy"]] == ["new-a", "new-b"]
    assert (out["foundCount"], out["failedCount"]) == (2, 2)
    # Stamped once on the batch, not on each post.
    assert out["activeWorkspace"] == {"id": "ws1"}


async def test_one_id_in_post_ids_still_answers_a_list(monkeypatch):
    _wire(monkeypatch)
    out = await server.get_post(post_ids=["p1"])
    assert out["posts"][0]["id"] == "p1"


async def test_without_a_workspace_each_id_names_where_it_lives(monkeypatch):
    reads = _wire(monkeypatch, wid=None)
    out = await server.get_post(post_ids=["p1", "p2"])
    assert reads == []
    assert [r["error"] for r in out["posts"]] == ["post_in_other_workspace"] * 2
    assert "activeWorkspace" not in out


async def test_comments_the_bound_and_no_id_are_refused(monkeypatch):
    reads = _wire(monkeypatch)
    six = [f"p{i}" for i in range(6)]
    assert (await server.get_post(post_ids=six, include_comments=True))["error"] == "too_many_posts"
    many = [f"p{i}" for i in range(26)]
    assert (await server.get_post(post_ids=many))["error"] == "too_many_posts"
    assert (await server.get_post(post_ids=[]))["error"] == "invalid_arguments"
    assert (await server.get_post())["error"] == "invalid_arguments"
    assert reads == []


async def test_a_read_that_raises_fails_that_post_alone(monkeypatch):
    _wire(monkeypatch)
    real = server._read_post_in

    async def flaky(post_id, user_wid):
        if post_id == "boom":
            raise RuntimeError("reset")
        return await real(post_id, user_wid)

    monkeypatch.setattr(server, "_read_post_in", flaky)
    out = await server.get_post(post_ids=["boom", "p1"])
    assert out["posts"][0] == {"postId": "boom", "error": "Failed to read the post."}
    assert out["posts"][1]["id"] == "p1"


async def test_comments_for_a_few_posts_in_one_call_published_ones_only(monkeypatch):
    """Daily "anything to answer?" routines opened posts one get_post at a time."""
    _wire(monkeypatch)

    async def read(post_id, _wid):
        if post_id == "gone":
            return dict(server._NOT_FOUND)
        return {"id": post_id, "status": "draft" if post_id == "d1" else "published"}

    asked = []

    async def comments(post_id, workspace_id):
        asked.append(post_id)
        if post_id == "meta":
            return {"commentsUnavailable": {"error": "comments_unsupported", "reason": "coming_soon"}}
        return {"comments": [{"id": f"c-{post_id}"}], "commentReply": {"allowed": True}}

    monkeypatch.setattr(server, "_read_post_in", read)
    monkeypatch.setattr(server, "_post_comments", comments)
    out = await server.get_post(post_ids=["p1", "d1", "gone", "meta", "p2"], include_comments=True)
    assert sorted(asked) == ["meta", "p1", "p2"]
    by = {r.get("id") or r["postId"]: r for r in out["posts"]}
    assert by["p1"]["comments"] == [{"id": "c-p1"}]
    assert "comments" not in by["d1"] and "commentsUnavailable" not in by["d1"]
    assert by["gone"]["error"] == "Post not found."
    assert by["meta"]["commentsUnavailable"]["reason"] == "coming_soon"
    assert out["activeWorkspace"] == {"id": "ws1"}


# #2881: an AI holding a draft id the web composer replaced asked get_post for
# it and met post_replaced, one hop from the post it wanted.


async def test_a_draft_replaced_by_one_post_reads_as_that_post(monkeypatch):
    reads = _wire(monkeypatch)
    out = await server.get_post(post_id="sent")
    assert [r[0] for r in reads] == ["sent", "p9"]
    assert out["id"] == "p9" and out["text"] == "copy p9"
    assert out["replacedFrom"] == "sent"
    assert "sent" in out["replacedNote"] and "p9" in out["replacedNote"]
    assert out["activeWorkspace"] == {"id": "ws1"}


async def test_a_batch_entry_follows_a_single_replacement(monkeypatch):
    _wire(monkeypatch)
    out = await server.get_post(post_ids=["p1", "sent", "old"])
    assert [r.get("id") or r["postId"] for r in out["posts"]] == ["p1", "p9", "old"]
    assert out["posts"][1]["replacedFrom"] == "sent"
    assert out["posts"][2]["error"] == "post_replaced"
    assert (out["foundCount"], out["failedCount"]) == (2, 1)


async def test_a_replacement_that_cannot_be_read_keeps_the_refusal(monkeypatch):
    _wire(monkeypatch)
    out = await server.get_post(post_id="sent-to-gone")
    assert out["error"] == "post_replaced"
    assert out["replacedBy"] == [{"postId": "gone"}]
