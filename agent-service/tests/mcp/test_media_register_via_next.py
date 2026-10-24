"""Files this service moves itself get their library record and their upload ticket from Next.js.

`add_media(file=...)` (a ChatGPT attachment) and `PUT /uploads/{ticket}` store
the bytes here, and until 2026-10-24 wrote the library record here too
(`register_media_record`); `add_media(upload=...)` minted its ticket here
(`mint_upload_ticket`). The record is `registerMedia` behind the internal
`media-register` route now, the one the web's upload and the URL ingest write,
and the ticket `mintUploadTicket` behind `upload-ticket`, the writer
`POST /api/v1/media` uses.

`test/fixtures/media-register-contract.json` holds what the old Python wrote
for each file; `test/unit/internal-media-register.test.ts` holds the route to
it. This requires the tools to send each case's `request` and answer the type
the Python answered.
"""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.mcp import context, nextjs_client, server
from app.uploads import router

FIXTURE = json.loads(
    (Path(__file__).resolve().parents[3] / "test/fixtures/media-register-contract.json").read_text()
)
CASES = FIXTURE["cases"]


@pytest.fixture
def sent(monkeypatch):
    calls: list[tuple[str, dict]] = []
    types = {c["request"]["url"]: c["expectedType"] for c in CASES}

    def _call(url, payload, *, timeout=30):
        calls.append((url.rsplit("/", 1)[-1], payload))
        if url.endswith("/media-register"):
            return {"mediaId": "m-new", "type": types.get(payload["url"], "image")}
        if url.endswith("/upload-ticket"):
            return {"ticketId": "T" * 43, "expiresAt": "2026-10-24T10:10:00.000Z"}
        return {"attached": [], "notAttached": [], "publishBlockers": {}}

    monkeypatch.setattr(nextjs_client, "_call", _call)
    context.set_user_context("u1", ["read", "write", "media"])
    return calls


def _with_duration(monkeypatch, seconds):
    async def measured(_url, _mime):
        return seconds

    monkeypatch.setattr(server, "_measure_video_duration", measured)


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_a_chatgpt_file_is_recorded_by_the_route(sent, monkeypatch, case):
    a = case["args"]
    _with_duration(monkeypatch, a.get("duration_seconds"))
    out = await server._stored_response("ws-a", a["url"], [], a["mime_type"], a.get("url_hint"))
    assert sent == [("media-register", case["request"])]
    assert out == {"success": True, "url": a["url"], "mediaId": "m-new", "type": case["expectedType"]}


async def test_an_upload_is_recorded_as_its_ticket_s_user_with_its_size(sent, monkeypatch):
    case = next(c for c in CASES if c["name"] == "a video with its measured length")
    _with_duration(monkeypatch, 42.5)
    ticket = SimpleNamespace(wid="ws-a", uid="u1", post_ids=())
    response = await router._register_and_attach(ticket, case["args"]["url"], "video/mp4", 2048)
    assert sent[0] == ("media-register", {**case["request"], "size": 2048})
    body = json.loads(response.body)
    assert (body["mediaId"], body["type"], body["byteSize"]) == ("m-new", "video", 2048)


async def test_an_upload_address_is_minted_by_the_route(sent, monkeypatch):
    async def wid(_w):
        return "ws-a"

    monkeypatch.setattr(server, "_resolve_wid", wid)
    out = await server.add_media(upload=server.UploadRequest())
    assert ("upload-ticket", {"actorId": "u1", "postIds": []}) in sent
    assert out["uploadUrl"].endswith("/uploads/" + "T" * 43)


def test_the_python_writers_are_gone():
    from app.firestore import posts
    from app.uploads import tickets

    assert not hasattr(posts, "register_media_record")
    assert not hasattr(tickets, "mint_upload_ticket")
