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

from app.firestore import posts as firestore_posts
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

    def register(wid, url, *, mime_type, url_hint=None, duration_seconds=None):
        calls["registered"].append((wid, url, mime_type, url_hint))
        return "m1", firestore_posts._derive_media_type(url_hint, mime_type)

    monkeypatch.setattr(server, "_resolve_wid", wid)
    monkeypatch.setattr(server, "get_post_by_id", POSTS.get)
    monkeypatch.setattr(server, "append_media_to_post", lambda pid, urls, by: calls["appended"].append((pid, by)))
    monkeypatch.setattr(server, "register_media_record", register)
    monkeypatch.setattr(server, "_measure_video_duration", no_probe)
    server.url_fetch_limiter._hits.clear()
    try:
        yield calls
    finally:
        monkeypatch.setattr(server, "MEDIA_INGEST_VIA_NEXT", False)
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
    monkeypatch.setattr(server, "MEDIA_INGEST_VIA_NEXT", via_next)
    monkeypatch.setattr(server, "fetch_and_upload_from_url", lambda *a, **k: _python_store(case))
    monkeypatch.setattr(nextjs_client, "ingest_media", lambda wid, url, *, actor_id: case["expected"]["body"])
    server.url_fetch_limiter._hits.clear()
    return await server.add_media(url=case["url"], attach_to_post_ids=["p1", "p-live"])


@pytest.mark.parametrize("case", FIXTURE["cases"], ids=[c["name"] for c in FIXTURE["cases"]])
async def test_same_result_with_the_switch_on_and_off(env, monkeypatch, case):
    off = await _run(monkeypatch, case, via_next=False)
    on = await _run(monkeypatch, case, via_next=True)
    assert on == off
    if "failure" in case["expected"]["body"]:
        assert on["code"] == case["expected"]["body"]["failure"]["code"]
    else:
        assert on["success"] is True and on["attached"] == ["p1"]
        assert on["type"] == case["expected"]["body"]["type"]


async def test_on_calls_the_route_as_the_user_and_still_attaches_here(env, monkeypatch):
    case = FIXTURE["cases"][0]
    monkeypatch.setattr(server, "MEDIA_INGEST_VIA_NEXT", True)
    seen = []

    def ingest(wid, url, *, actor_id):
        seen.append((wid, url, actor_id))
        return case["expected"]["body"]

    monkeypatch.setattr(nextjs_client, "ingest_media", ingest)
    monkeypatch.setattr(server, "fetch_and_upload_from_url", lambda *a, **k: pytest.fail("the Python store must not run"))
    await server.add_media(url=case["url"], attach_to_post_ids=["p1"])
    assert seen == [(WID, case["url"], ACTOR)]
    assert env["registered"] == []
    assert env["appended"] == [("p1", ACTOR)]


async def test_on_keeps_the_rate_limit_before_any_call(env, monkeypatch):
    monkeypatch.setattr(server, "MEDIA_INGEST_VIA_NEXT", True)
    monkeypatch.setattr(server.url_fetch_limiter, "retry_after", lambda _uid: 120)
    monkeypatch.setattr(nextjs_client, "ingest_media", lambda *a, **k: pytest.fail("must not call Next.js"))
    result = await server.add_media(url="https://example.com/a.png")
    assert "Too many URL uploads" in result["error"]


async def test_on_a_slow_route_reads_as_the_python_timeout(env, monkeypatch):
    monkeypatch.setattr(server, "MEDIA_INGEST_VIA_NEXT", True)

    def slow(*_a, **_k):
        raise httpx.ReadTimeout("slow")

    monkeypatch.setattr(nextjs_client, "ingest_media", slow)
    assert await server.add_media(url="https://example.com/a.png") == {"error": "Upload timed out after 60 seconds."}


async def test_on_a_route_failure_reads_as_the_python_failure(env, monkeypatch):
    monkeypatch.setattr(server, "MEDIA_INGEST_VIA_NEXT", True)

    def broken(*_a, **_k):
        raise nextjs_client.InternalServerError("Failed to upload media.", 500)

    monkeypatch.setattr(nextjs_client, "ingest_media", broken)
    result = await server.add_media(url="https://example.com/a.png")
    assert result["error"] == "Failed to upload media."


def test_the_switch_ships_off():
    assert server.MEDIA_INGEST_VIA_NEXT is False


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
