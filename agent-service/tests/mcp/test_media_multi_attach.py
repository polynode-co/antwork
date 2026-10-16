"""Every upload tool attaches one file to any number of posts in one call.

Attaching a chat image to two posts took an upload, a finalize and then an
`attach_media` for the second post, because each upload tool took a single
`attach_to_post_id`. They take `attach_to_post_ids` now and answer in the shape
the upload endpoint does (`attached` / `notAttached` / `publishBlockers`). The
single-post `attach_to_post_id` is still accepted and merged into the list.
"""

from __future__ import annotations

import pytest

from app.mcp import context, server

WID = "ws-1"
URL = "https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmedia%2Fa.png?alt=media&token=t"
POSTS = {
    "p1": {"id": "p1", "workspaceId": WID, "platform": "linkedin", "status": "draft"},
    "p2": {"id": "p2", "workspaceId": WID, "platform": "instagram", "status": "scheduled"},
    "p-live": {"id": "p-live", "workspaceId": WID, "platform": "x", "status": "published"},
    "p-other": {"id": "p-other", "workspaceId": "ws-2", "platform": "x", "status": "draft"},
}


@pytest.fixture
def env(monkeypatch):
    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    appended: list[tuple[str, str]] = []

    async def wid(_w):
        return WID

    async def no_probe(url, mime):
        return None

    monkeypatch.setattr(server, "_resolve_wid", wid)
    monkeypatch.setattr(server, "get_post_by_id", POSTS.get)
    monkeypatch.setattr(server, "append_media_to_post", lambda pid, url, by: appended.append((pid, url)))
    monkeypatch.setattr(server, "register_media_record", lambda *a, **k: ("m1", "image"))
    monkeypatch.setattr(server, "_measure_video_duration", no_probe)
    monkeypatch.setattr(server, "upload_from_url", lambda *a, **k: URL)
    monkeypatch.setattr(server, "fetch_and_upload_from_url", lambda *a, **k: URL)
    monkeypatch.setattr(server, "finalize_signed_upload", lambda *a, **k: (URL, 1234))
    server.url_fetch_limiter._hits.clear()
    try:
        yield appended
    finally:
        context._scopes.reset(token)


def _chatgpt_file():
    return server.ChatGptFile(
        download_url="https://files.oaiusercontent.com/file-abc?sig=x",
        file_id="file-abc",
        mime_type="image/png",
        file_name="a.png",
    )


async def _chatgpt(**kw):
    return await server.attach_chatgpt_file(file=_chatgpt_file(), **kw)


async def _upload(**kw):
    return await server.upload_media(image_url="https://example.com/a.png", **kw)


async def _register(**kw):
    return await server.register_uploaded_media(
        gcs_path="workspaces/ws-1/media/x.png", mime_type="image/png", byte_size=1234, **kw
    )


PATHS = [_chatgpt, _upload, _register]


@pytest.mark.parametrize("call", PATHS)
async def test_appends_to_every_listed_post(env, call):
    result = await call(attach_to_post_ids=["p1", "p2"])
    assert result["success"] is True
    assert result["attached"] == ["p1", "p2"]
    assert result["notAttached"] == []
    assert env == [("p1", URL), ("p2", URL)]


@pytest.mark.parametrize("call", PATHS)
async def test_a_target_fails_alone(env, call):
    result = await call(attach_to_post_ids=["p-live", "p1", "p-other"])
    assert result["attached"] == ["p1"]
    reasons = {n["postId"]: n["reason"] for n in result["notAttached"]}
    assert reasons == {"p-live": "post_already_published", "p-other": "post_not_found"}
    assert env == [("p1", URL)]


@pytest.mark.parametrize("call", [_chatgpt, _register])
async def test_the_single_post_alias_still_works(env, call):
    result = await call(attach_to_post_id="p2", attach_to_post_ids=["p1", "p2"])
    assert result["attached"] == ["p1", "p2"]
    assert env == [("p1", URL), ("p2", URL)]

    env.clear()
    result = await call(attach_to_post_id="p1")
    assert result["attached"] == ["p1"]


@pytest.mark.parametrize("call", PATHS)
async def test_no_posts_stores_only(env, call):
    result = await call()
    assert result["success"] is True and result["mediaId"] == "m1"
    assert "attached" not in result and env == []


@pytest.mark.parametrize("call", PATHS)
async def test_too_many_posts_is_refused_before_anything_is_stored(env, call):
    result = await call(attach_to_post_ids=[f"p{i}" for i in range(server._MAX_ATTACH_POSTS + 1)])
    assert result["error"] == "too_many_posts"
    assert env == []


async def test_publish_blockers_name_the_posts_that_still_cannot_go_out(env, monkeypatch):
    posts = {**POSTS, "p-tt": {"id": "p-tt", "workspaceId": WID, "platform": "tiktok", "status": "draft"}}
    monkeypatch.setattr(server, "get_post_by_id", posts.get)
    result = await _upload(attach_to_post_ids=["p1", "p-tt"])
    assert set(result["publishBlockers"]) == {"p-tt"}


def test_the_tools_declare_the_list_parameter():
    tools = {t.name: t for t in server.mcp._tool_manager.list_tools()}
    for name in ("attach_chatgpt_file", "upload_media", "register_uploaded_media", "request_upload_url"):
        props = tools[name].parameters["properties"]
        assert "attach_to_post_ids" in props, name
    for name in ("attach_chatgpt_file", "register_uploaded_media"):
        assert "attach_to_post_id" in tools[name].parameters["properties"], name
