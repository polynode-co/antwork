"""A published post cannot be edited over MCP, as on the web.

`update_post` and `attach_media` used to write to a published post. The live
post kept its old text, our copy changed, and the model re-published the edit
into `post_already_published` three times (prd, 2026-10-12).
"""

import pytest

from app.mcp import server


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture
def published(monkeypatch):
    post = {
        "id": "p1",
        "workspaceId": "ws1",
        "status": "published",
        "platform": "instagram",
        "text": "live",
        "content": {"mediaUrls": ["https://example.com/a.jpg"]},
    }
    writes: list[object] = []
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_: post)
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    # Every URL here stands for a library file (attach_media takes no others).
    monkeypatch.setattr(server, "get_media_types_by_url", lambda _wid, urls: {u: "image" for u in urls})
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "update_post", lambda **kw: writes.append(kw) or True)
    monkeypatch.setattr(server, "attach_media_to_post", lambda *a: writes.append(a))
    return post, writes


async def test_update_post_refuses_a_published_post(published):
    post, writes = published

    result = await server.update_post_tool(post_id="p1", text="edited")

    assert result["error"] == "post_already_published"
    assert result["postId"] == "p1"
    assert writes == []


async def test_attach_media_refuses_a_published_post(published):
    _post, writes = published

    result = await server.attach_media(post_id="p1", media_urls=[])

    assert result["error"] == "post_already_published"
    assert writes == []


async def test_a_draft_is_still_editable(published):
    post, writes = published
    post["status"] = "draft"

    result = await server.attach_media(post_id="p1", media_urls=[])

    assert result["success"] is True
    assert writes
