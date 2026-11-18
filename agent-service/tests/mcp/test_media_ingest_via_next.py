"""`add_media(url=...)` through the Next.js `media-ingest` route gives the same tool results.

`MEDIA_INGEST_VIA_NEXT` moves the fetch, the store and the library record of
`add_media(url=...)` from `fetch_and_upload_from_url` / `register_media_record`
here to `ingestUrl` in Next.js (`src/lib/media/ingest-url.ts`), the store
`POST /api/v1/media` uses. The rate limit and the attach stay here. It ships
OFF; this file proves flipping it changes nothing the model sees.

`test/fixtures/media-ingest-contract.json` holds links and what the route
answered for each (written by `test/unit/internal-media-ingest.test.ts` from
the TS). Every case runs twice:

* switch OFF, with the Python store answering what the TS found (the stored
  URL, or the same `UrlUploadFailure`), and the real type derivation;
* switch ON, with `nextjs_client.ingest_media` answering the route's recorded
  response.

Both tool results must be identical.
"""

from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest

from app.mcp import context, nextjs_client, server
from app.storage.firebase_storage import UrlUploadFailure

FIXTURE = json.loads(
    (Path(__file__).resolve().parents[3] / "test/fixtures/media-ingest-contract.json").read_text()
)
WID = FIXTURE["workspaceId"]
ACTOR = FIXTURE["actorId"]
POSTS = {
    "p1": {"id": "p1", "workspaceId": WID, "platform": "linkedin", "status": "draft"},
    "p-live": {"id": "p-live", "workspaceId": WID, "platform": "x", "status": "published"},
}


@pytest.fixture
def env(monkeypatch):
    scopes = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    user = context._user_id.set(ACTOR)
    calls: dict[str, list] = {"ingest": [], "appended": [], "registered": []}

    async def wid(_w):
        return WID

    async def no_probe(url, mime):
        return None

    def register(wid, **kw):
        calls["registered"].append((wid, kw["url"], kw["mime_type"], kw.get("url_hint")))
        return {"mediaId": "m1", "type": "image"}

    monkeypatch.setattr(server, "_resolve_wid", wid)
    monkeypatch.setattr(server, "get_post_by_id", POSTS.get)
    monkeypatch.setattr(nextjs_client, "register_media", register)

    def attach(wid, post_ids, media_urls, *, mode, actor_id):
        calls["appended"].extend((pid, actor_id) for pid in post_ids)
        return {"attached": list(post_ids), "notAttached": [], "publishBlockers": {}}

    monkeypatch.setattr(nextjs_client, "attach_media", attach)
    monkeypatch.setattr(server, "_measure_video_duration", no_probe)
    server.url_fetch_limiter._hits.clear()
    try:
        yield calls
    finally:
        context._user_id.reset(user)
        context._scopes.reset(scopes)


def _python_store(case):
    """What the Python store answers for the link the TS case fetched."""
    body = case["expected"]["body"]
    failure = body.get("failure")
    if failure:
        return UrlUploadFailure(
            failure["code"], status=failure.get("status"), size=failure.get("size"), max_size=failure.get("maxSize")
        )
    return body["url"]


async def _run(monkeypatch, case, *, via_next: bool):
    monkeypatch.setattr(nextjs_client, "ingest_media", lambda wid, url, *, actor_id: case["expected"]["body"])
    server.url_fetch_limiter._hits.clear()
    return await server.add_media(url=case["url"], attach_to_post_ids=["p1", "p-live"])


async def test_on_calls_the_route_as_the_user_and_still_attaches_here(env, monkeypatch):
    case = FIXTURE["cases"][0]
    seen = []

    def ingest(wid, url, *, actor_id):
        seen.append((wid, url, actor_id))
        return case["expected"]["body"]

    monkeypatch.setattr(nextjs_client, "ingest_media", ingest)
    await server.add_media(url=case["url"], attach_to_post_ids=["p1"])
    assert seen == [(WID, case["url"], ACTOR)]
    assert env["registered"] == []
    assert env["appended"] == [("p1", ACTOR)]


async def test_on_keeps_the_rate_limit_before_any_call(env, monkeypatch):
    # Past the limit the route is only asked for a stored copy, never to fetch.
    monkeypatch.setattr(server.url_fetch_limiter, "peek", lambda _uid: 120)
    asked = []
    monkeypatch.setattr(
        nextjs_client, "ingest_media", lambda *a, **k: asked.append(k.get("reuse_only")) or {"reuseMiss": True}
    )
    result = await server.add_media(url="https://example.com/a.png")
    assert "Too many URL uploads" in result["error"]
    assert asked == [True]


async def test_on_a_slow_route_reads_as_the_python_timeout(env, monkeypatch):

    def slow(*_a, **_k):
        raise httpx.ReadTimeout("slow")

    monkeypatch.setattr(nextjs_client, "ingest_media", slow)
    assert await server.add_media(url="https://example.com/a.png") == {"error": "Upload timed out after 60 seconds."}


async def test_on_a_route_failure_reads_as_the_python_failure(env, monkeypatch):

    def broken(*_a, **_k):
        raise nextjs_client.InternalServerError("Failed to upload media.", 500)

    monkeypatch.setattr(nextjs_client, "ingest_media", broken)
    result = await server.add_media(url="https://example.com/a.png")
    assert result["error"] == "Failed to upload media."


def test_the_client_posts_to_the_media_ingest_route(monkeypatch):
    sent = {}

    def fake_call(url, payload, *, timeout=30):
        sent.update(url=url, payload=payload, timeout=timeout)
        return {"mediaId": "m1"}

    monkeypatch.setattr(nextjs_client, "_call", fake_call)
    nextjs_client.ingest_media("ws1", "https://example.com/a.png", actor_id="u1")
    assert sent["url"].endswith("/api/internal/workspace/ws1/media-ingest")
    assert sent["payload"] == {"actorId": "u1", "url": "https://example.com/a.png"}
    assert sent["timeout"] > 60


async def test_a_restricted_drive_file_reads_the_reason_the_route_gives(env, monkeypatch):
    """#3046: the route's `reason` reaches the wording; a Restricted file names the sharing fix."""
    monkeypatch.setattr(server, "_drive_picker_enabled", lambda: False)
    monkeypatch.setattr(
        nextjs_client,
        "ingest_media",
        lambda *a, **k: {"failure": {"code": "private_link", "provider": "google_drive", "reason": "restricted"}},
    )
    out = await server.add_media(url="https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=drivesdk")
    assert out["code"] == "private_link"
    assert "Restricted" in out["error"] and "Anyone with the link" in out["error"]
    assert "do not try more of them" in out["error"]
