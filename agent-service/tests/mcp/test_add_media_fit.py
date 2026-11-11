"""`add_media(fit=...)`: the source is stored unattached, then the app appends
it and swaps each image the post's platform refuses for its aspect ratio for a
fitted copy (`fitPostMedia`, internal post-media-fit route).

Agents met `image_aspect_ratio` on Instagram and re-cropped and re-uploaded
slides themselves.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from app.mcp import context, nextjs_client, server

ANSWER = {
    "attached": ["p1"],
    "notAttached": [],
    "publishBlockers": {},
    "fitted": [{"postId": "p1", "from": "https://f/a.png", "url": "https://f/fit.jpg", "mediaId": "m2", "width": 1080, "height": 1350}],
    "fitNotes": [],
}


@pytest.fixture(autouse=True)
def media_scope():
    token = context._scopes.set(frozenset({"read", "write", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


async def _identity(payload, _wid):
    return payload


def _env(**extra):
    calls: list[tuple] = []

    def fit(wid, post_ids, media_urls, *, mode, actor_id):
        calls.append((wid, post_ids, media_urls, mode, actor_id))
        return ANSWER

    patches = [
        patch.object(server, "_resolve_wid", side_effect=lambda _w: "ws"),
        patch.object(server, "get_user_id", return_value="u1"),
        patch.object(server, "_stamp_connections", side_effect=_identity),
        patch.object(nextjs_client, "fit_post_media", side_effect=fit),
        *[patch.object(server, name, side_effect=fn) for name, fn in extra.items()],
    ]
    return calls, patches


async def _run(patches, **kwargs):
    for p in patches:
        p.start()
    try:
        return await server.add_media(**kwargs)
    finally:
        for p in reversed(patches):
            p.stop()


async def test_no_source_fits_the_posts_current_media():
    calls, patches = _env()
    out = await _run(patches, attach_to_post_ids=["p1"], fit="Crop")
    assert calls == [("ws", ["p1"], [], "crop", "u1")]
    assert out == {"success": True, **ANSWER}


async def test_a_url_is_stored_unattached_then_fitted_onto_the_post():
    stored_for: list = []

    async def add_from_url(wid, url, post_ids):
        stored_for.append(post_ids)
        return {"success": True, "url": "https://f/a.png", "mediaId": "m1", "type": "image"}

    calls, patches = _env(_add_from_url=add_from_url)
    out = await _run(patches, url=" https://cdn.example.com/a.png ", attach_to_post_ids=["p1"], fit="pad")
    assert stored_for == [[]]
    assert calls == [("ws", ["p1"], ["https://f/a.png"], "pad", "u1")]
    assert out["mediaId"] == "m1" and out["fitted"] == ANSWER["fitted"]


async def test_library_items_are_resolved_and_passed_to_the_fit():
    async def resolve(wid, ids, urls):
        return ["https://f/lib.png"], ["missing"]

    calls, patches = _env(_resolve_library_items=resolve)
    out = await _run(patches, media_ids=["m1", "missing"], attach_to_post_ids=["p1"], fit="crop")
    assert calls[0][2] == ["https://f/lib.png"]
    assert out["notFound"] == ["missing"]


async def test_a_failed_store_answers_before_any_fit():
    async def add_from_url(wid, url, post_ids):
        return {"error": "That link is a web page, not a file.", "code": "not_a_file"}

    calls, patches = _env(_add_from_url=add_from_url)
    out = await _run(patches, url="https://example.com/page", attach_to_post_ids=["p1"], fit="crop")
    assert out["code"] == "not_a_file"
    assert calls == []


@pytest.mark.parametrize(
    ("kwargs", "words"),
    [
        ({"attach_to_post_ids": ["p1"], "fit": "stretch"}, '"crop" or "pad"'),
        ({"fit": "crop"}, "attach_to_post_ids"),
    ],
)
async def test_refusals(kwargs, words):
    calls, patches = _env()
    out = await _run(patches, **kwargs)
    assert out["error"] == "invalid_arguments"
    assert words in out["message"]
    assert calls == []


async def test_without_fit_a_source_is_still_required():
    calls, patches = _env()
    out = await _run(patches, attach_to_post_ids=["p1"])
    assert out["error"] == "no_file_received"
    assert calls == []


async def test_a_route_refusal_is_relayed_with_the_stored_files():
    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal({"error": "too_many_posts", "message": "At most 20."})

    async def add_from_url(wid, url, post_ids):
        return {"success": True, "url": "https://f/a.png", "mediaId": "m1"}

    _, patches = _env(_add_from_url=add_from_url)
    patches[3] = patch.object(nextjs_client, "fit_post_media", side_effect=refuse)
    out = await _run(patches, url="https://cdn.example.com/a.png", attach_to_post_ids=["p1"], fit="crop")
    assert out == {"error": "too_many_posts", "message": "At most 20.", "storedMediaUrls": ["https://f/a.png"]}


async def test_an_upload_with_fit_gets_its_address_and_the_fit_call():
    async def ticket(wid, upload, post_ids):
        return {"uploadUrl": "https://u/put", "attachTo": post_ids}

    calls, patches = _env(_add_upload_address=ticket)
    out = await _run(patches, upload={}, attach_to_post_ids=["p1"], fit="crop")
    assert out["uploadUrl"] == "https://u/put"
    assert "fit='crop'" in out["fitNext"] and "['p1']" in out["fitNext"]
    assert calls == []
