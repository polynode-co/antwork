"""`attach_media` takes only files Antwork holds.

2026-10-16: five CloudFront JPEGs were attached to an Instagram post. The
publish check classifies by extension, so the post dispatched, and every
attempt failed in the publisher with "Expected Firebase Storage URL". An
outside file goes in through `add_media(url=...)`, which downloads it.
"""

import pytest

from app.mcp import server

STORED = "https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws1%2Fmedia%2Fa.jpg?alt=media"
OTHER_WS = "https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws2%2Fmedia%2Fz.jpg?alt=media"
LIBRARY = "https://cdn.example.com/library-file.jpg"
OUTSIDE = "https://cdn.example.com/user_x/photo.jpg"
LEGACY = "https://example.com/already-on-the-post.jpg"


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture
def stored(monkeypatch):
    post = {
        "id": "p1",
        "workspaceId": "ws1",
        "status": "draft",
        "platform": "instagram",
        "content": {"mediaUrls": [LEGACY]},
    }
    writes: list[list[str]] = []
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_: post)
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(
        server, "get_media_types_by_url", lambda _wid, urls: {u: "image" for u in urls if u == LIBRARY}
    )
    monkeypatch.setattr(server, "attach_media_to_post", lambda _pid, urls, _by: writes.append(list(urls)))
    monkeypatch.setattr(server, "find_media_reuse_on_account", lambda *_a: [])
    monkeypatch.setattr(server, "_stamp_connections", lambda result, _wid: _async(result)())
    return writes


async def test_an_outside_url_is_refused_and_nothing_is_written(stored):
    result = await server.attach_media(post_id="p1", media_urls=[STORED, OUTSIDE])

    assert result["error"] == "media_not_in_library"
    assert result["notInLibrary"] == [OUTSIDE]
    assert "add_media(url=" in result["message"]
    assert stored == []


async def test_another_workspaces_storage_is_outside_too(stored):
    result = await server.attach_media(post_id="p1", media_urls=[OTHER_WS])

    assert result["notInLibrary"] == [OTHER_WS]
    assert stored == []


async def test_storage_library_and_the_posts_own_media_go_through(stored):
    result = await server.attach_media(post_id="p1", media_urls=[LIBRARY, STORED, LEGACY])

    assert result["success"] is True
    assert stored == [[LIBRARY, STORED, LEGACY]]


async def test_clearing_still_works(stored):
    result = await server.attach_media(post_id="p1", media_urls=[])

    assert result["success"] is True
    assert stored == [[]]


@pytest.fixture
def campaign(monkeypatch):
    drafted: list[list[str] | None] = []

    async def _draft(_wid, **kwargs):
        drafted.append(kwargs.get("media_urls"))
        return {"postId": "p1", "status": "created"}

    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(
        server, "get_media_types_by_url", lambda _wid, urls: {u: "image" for u in urls if u == LIBRARY}
    )
    monkeypatch.setattr(server, "_draft_one_post", _draft)
    monkeypatch.setattr(server, "_stamp_connections", lambda result, _wid: _async(result)())
    return drafted


async def test_create_campaign_refuses_outside_media_before_drafting(campaign):
    result = await server.create_campaign(
        variants=[{"account_id": "a1", "text": "hi"}], media_urls=[STORED, OUTSIDE]
    )

    assert result["error"] == "media_not_in_library"
    assert result["notInLibrary"] == [OUTSIDE]
    assert campaign == []


async def test_create_campaign_takes_storage_and_library_media(campaign):
    result = await server.create_campaign(
        variants=[{"account_id": "a1", "text": "hi"}], media_urls=[LIBRARY, STORED]
    )

    assert result["success"] is True
    assert campaign == [[LIBRARY, STORED]]
