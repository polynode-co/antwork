"""delete_post says plainly when a platform cannot delete the post.

Instagram (Instagram Login) and TikTok offer no delete, nor YouTube without
youtube.force-ssl. The cascade reports
them in `platformDeletionUnsupported` instead of queueing a task bound to
fail, and the tool turns that into a sentence the model can pass on: the
post is still live there.
"""

from unittest.mock import MagicMock

from app.mcp import server


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


async def test_unsupported_platform_gets_a_note(monkeypatch):
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_: {"id": "p1", "workspaceId": "ws1"})
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(
        server.nextjs_client,
        "delete_post",
        MagicMock(return_value={"softDeleted": True, "platformDeletionQueuedFor": [], "platformDeletionUnsupported": ["instagram"]}),
    )

    result = await server.delete_post_tool(post_id="p1", delete_from_platforms=True)

    assert result["success"] is True
    assert "Instagram" in result["platformDeletionNote"]
    assert "still live" in result["platformDeletionNote"]


async def test_no_note_when_everything_was_queued(monkeypatch):
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_: {"id": "p1", "workspaceId": "ws1"})
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(
        server.nextjs_client,
        "delete_post",
        MagicMock(return_value={"softDeleted": True, "platformDeletionQueuedFor": ["linkedin"], "platformDeletionUnsupported": []}),
    )

    result = await server.delete_post_tool(post_id="p1", delete_from_platforms=True)

    assert "platformDeletionNote" not in result


async def test_youtube_without_the_scope_points_to_the_video_in_studio(monkeypatch):
    # videos.delete needs youtube.force-ssl, which a channel's token may not hold (#3669).
    post = {"id": "p1", "workspaceId": "ws1", "platformStatus": {"youtube": {"status": "success", "postId": "vid-1"}}}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_: post)
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(
        server.nextjs_client,
        "delete_post",
        MagicMock(return_value={"softDeleted": True, "platformDeletionQueuedFor": [], "platformDeletionUnsupported": ["youtube"]}),
    )

    result = await server.delete_post_tool(post_id="p1", delete_from_platforms=["youtube"])

    note = result["platformDeletionNote"]
    assert "still live on YouTube" in note
    assert "https://studio.youtube.com/video/vid-1/edit" in note
