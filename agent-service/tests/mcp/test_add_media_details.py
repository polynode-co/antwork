"""`add_media(title=, description=, suggested_time=)`: text kept with one video in the library."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

from app.mcp import context, nextjs_client, server
from app.storage import firebase_storage
from app.uploads import router, tickets

WID = "ws-1"
VIDEO = "https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmedia%2Fb.mp4?alt=media&token=u"
GIVEN = {"title": " Hot honey ", "description": "From jar to slice", "suggested_time": "2027-01-14T17:00:00+01:00"}
STORED = {"title": "Hot honey", "description": "From jar to slice", "suggestedAt": "2027-01-14T16:00:00.000Z"}


@pytest.fixture
def app(monkeypatch):
    """The app's internal routes: what each was sent, and what it answers."""
    token = context._scopes.set(frozenset({"read", "write", "media"}))
    state = SimpleNamespace(calls=[], keeps=True, type="video", details={"details": STORED}, ingest={"url": VIDEO, "mediaId": "m1", "type": "video"})

    def _kept(payload, media_type):
        return {"details": payload["details"]} if state.keeps and "details" in payload and media_type == "video" else {}

    def _call(url, payload, *, timeout=30):
        route = url.rsplit("/", 1)[-1]
        state.calls.append((route, payload))
        if route == "media-register":
            return {"mediaId": "m1", "type": state.type, **_kept(payload, state.type)}
        if route == "upload-ticket":
            return {"ticketId": "T" * 43, **_kept(payload, "video")}
        if route == "media-ingest":
            return state.ingest
        if route == "media-details":
            if isinstance(state.details, Exception):
                raise state.details
            return state.details
        return {"attached": payload.get("postIds", []), "notAttached": [], "publishBlockers": {}}

    async def wid(_w):
        return WID

    async def no_probe(_url, _mime):
        return None

    monkeypatch.setattr(nextjs_client, "_call", _call)
    monkeypatch.setattr(server, "_resolve_wid", wid)
    monkeypatch.setattr(server, "_measure_video_duration", no_probe)
    monkeypatch.setattr(
        server, "stream_url_to_storage", lambda *a, **k: firebase_storage.StoredMedia(VIDEO, "video/mp4", 2048)
    )
    monkeypatch.setattr(
        server, "get_media_by_id", {"m1": {"id": "m1", "workspaceId": WID, "url": VIDEO}}.get
    )
    server.url_fetch_limiter._hits.clear()
    try:
        yield state
    finally:
        context._scopes.reset(token)


def _sent(app, route):
    return [payload for name, payload in app.calls if name == route]


def _file():
    return server.ChatGptFile(
        download_url="https://files.oaiusercontent.com/file-abc?sig=x", file_id="f", mime_type="video/mp4", file_name="a.mp4"
    )


async def test_a_new_file_is_recorded_with_them(app):
    out = await server.add_media(file=_file(), **GIVEN)
    assert _sent(app, "media-register")[0]["details"] == STORED
    assert out["details"] == STORED


async def test_an_upload_carries_them_on_its_ticket_to_the_record(app):
    out = await server.add_media(upload=server.UploadRequest(), **GIVEN)
    assert _sent(app, "upload-ticket")[0]["details"] == STORED
    assert out["details"] == STORED

    ticket = tickets._parse(
        "T" * 43, {"uid": "u1", "wid": WID, "post_ids": [], "expireAt": datetime.now(UTC), "details": STORED}
    )
    body = json.loads((await router._register_and_attach(ticket, VIDEO, "video/mp4", 9)).body)
    assert _sent(app, "media-register")[0]["details"] == STORED
    assert body["details"] == STORED


async def test_details_the_app_does_not_say_it_kept_are_not_reported_as_saved(app):
    # An app from before the details answers without them.
    app.keeps = False
    for out in (
        await server.add_media(file=_file(), **GIVEN),
        await server.add_media(upload=server.UploadRequest(), **GIVEN),
        json.loads((await router._register_and_attach(
            SimpleNamespace(uid="u1", wid=WID, post_ids=(), details=STORED), VIDEO, "video/mp4", 9
        )).body),
    ):
        assert "details" not in out
        assert "could not be saved" in out["detailsNotSaved"]


async def test_a_refusal_of_the_details_is_not_a_missing_video(app):
    app.details = nextjs_client.InternalRefusal({"error": "invalid_arguments"})
    out = await server.add_media(url="https://example.com/b.mp4", title="x")
    assert out["success"] is True and "could not be saved" in out["detailsNotSaved"]


async def test_characters_are_counted_as_the_app_counts_them(app):
    # `video-details.test.ts` holds the app to the same two texts.
    out = await server.add_media(url="https://example.com/b.mp4", title="😀" * 251)
    assert out["error"] == "invalid_arguments" and "got 502" in out["message"]
    assert app.calls == []
    assert "error" not in await server.add_media(url="https://example.com/b.mp4", title="😀" * 250)


@pytest.mark.parametrize("source", [{"url": "https://example.com/b.mp4"}, {"media_ids": ["m1"]}])
async def test_a_video_the_library_may_have_is_only_filled_in(app, source):
    app.details = {"details": {"description": "From jar to slice"}, "detailsKept": ["title"]}
    out = await server.add_media(**source, **GIVEN)
    assert _sent(app, "media-details") == [{"actorId": server.get_user_id(), "mediaId": "m1", "details": STORED}]
    assert out["success"] is True
    assert out["detailsKept"] == ["title"]


async def test_a_library_video_gets_them_and_the_post(app):
    out = await server.add_media(media_ids=["m1"], attach_to_post_ids=["p1"], **GIVEN)
    assert out["attached"] == ["p1"]
    assert out["details"] == STORED


async def test_the_file_counts_even_when_the_details_do_not(app):
    app.type = "image"
    assert "Only a video" in (await server.add_media(file=_file(), title="x"))["detailsNotSaved"]
    app.details = nextjs_client.InternalRefusal({"error": "not_a_video"})
    out = await server.add_media(url="https://example.com/a.png", title="x")
    assert out["success"] is True and "Only a video" in out["detailsNotSaved"]
    app.details = nextjs_client.InternalServerError("Timed out", 504)
    out = await server.add_media(url="https://example.com/b.mp4", title="x")
    assert out["success"] is True and "could not be saved" in out["detailsNotSaved"]


@pytest.mark.parametrize(
    "kwargs",
    [
        {"url": "https://example.com/b.mp4", "suggested_time": "2027-01-14T17:00:00"},
        {"url": "https://example.com/b.mp4", "suggested_time": "tomorrow"},
        {"url": "https://example.com/b.mp4", "title": "x" * 501},
        {"url": "https://example.com/b.mp4", "description": "x" * 5001},
        {"urls": ["https://example.com/a.mp4", "https://example.com/b.mp4"], "title": "x"},
        {"media_ids": ["m1", "m2"], "title": "x"},
        {"media_ids": ["m1"], "attach_to_post_ids": ["p1"], "fit": "crop", "title": "x"},
    ],
)
async def test_what_cannot_be_kept_is_refused_before_anything_moves(app, kwargs):
    assert (await server.add_media(**kwargs))["error"] == "invalid_arguments"
    assert app.calls == []


async def test_without_them_nothing_changes(app):
    await server.add_media(file=_file(), title="  ")
    await server.add_media(url="https://example.com/b.mp4")
    assert "details" not in _sent(app, "media-register")[0]
    assert _sent(app, "media-details") == []


def test_the_fields_name_no_network():
    tool = {t.name: t for t in server.mcp._tool_manager.list_tools()}["add_media"]
    text = json.dumps({k: tool.parameters["properties"][k] for k in ("title", "description", "suggested_time")})
    assert "youtube" not in text.lower()
