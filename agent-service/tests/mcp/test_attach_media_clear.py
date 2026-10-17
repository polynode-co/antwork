"""Clearing a post's media is `attach_media` with an empty list.

`attach_media` used to refuse `media_urls: []` with "At least one media URL is
required.". It is the only writer of `content.mediaUrls` — `update_post` takes
no media argument and there is no detach tool — so that refusal made removing a
post's last attachment impossible over MCP.

The post-card iframe computes removal as "attach the shorter list", so
unchecking the final image in the picker sent an empty list, got the refusal,
and filed a `UiError` ($exception fingerprint
`mcp_app:post-preview:post_card.attach_media`).
"""

import pytest

from app.mcp import server


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture
def stored(monkeypatch):
    """An Instagram post with one image, and a record of what got written."""
    post = {
        "id": "p1",
        "workspaceId": "ws1",
        "status": "draft",
        "platform": "instagram",
        "content": {"mediaUrls": ["https://example.com/a.jpg"]},
    }
    writes: list[list[str]] = []

    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_: post)
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    # Every URL here stands for a library file (attach_media takes no others).
    monkeypatch.setattr(server, "get_media_types_by_url", lambda _wid, urls: {u: "image" for u in urls})
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(
        server,
        "attach_media_to_post",
        lambda _pid, urls, _by: writes.append(list(urls)),
    )
    return post, writes


async def test_an_empty_list_clears_the_post_media(stored):
    _post, writes = stored

    result = await server.attach_media(post_id="p1", media_urls=[])

    assert result["success"] is True
    assert result["mediaCount"] == 0
    assert writes == [[]]


async def test_clearing_media_a_platform_requires_reports_a_publish_blocker(stored):
    """The write still happens — a draft is allowed to be incomplete — but the
    model is told the post can no longer publish."""
    _post, writes = stored

    result = await server.attach_media(post_id="p1", media_urls=[])

    assert writes == [[]]
    assert result["publishBlocker"]


async def test_a_non_empty_list_still_replaces(stored):
    _post, writes = stored

    result = await server.attach_media(
        post_id="p1", media_urls=["https://example.com/b.jpg"]
    )

    assert result["mediaCount"] == 1
    assert writes == [["https://example.com/b.jpg"]]
    assert "publishBlocker" not in result
