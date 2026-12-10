"""`GET /previews/{token}` (`app/previews/`): a post's preview image for an AI.

The route serves only what Next.js signed: the token format is pinned by
`test/fixtures/media-preview-contract.json` from both sides, and a valid
token still reads only a network image host or a library file of the
token's own workspace. Nothing here touches the network or the bucket.
"""

from __future__ import annotations

import io
import json
import time
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from app import config
from app.previews import router as previews
from app.previews.tokens import (
    PREVIEW_HOSTS,
    PreviewRefused,
    sign_preview_token,
    verify_preview_token,
)
from app.storage.safe_fetch import BlockedUrl, Fetched

CONTRACT = json.loads(
    (Path(__file__).resolve().parents[2] / "test/fixtures/media-preview-contract.json").read_text()
)
BUCKET = CONTRACT["bucket"]


@pytest.fixture(autouse=True)
def _contract_config(monkeypatch):
    monkeypatch.setattr(config, "MCP_CONNECT_SECRET", CONTRACT["secret"])
    monkeypatch.setattr(config, "FIREBASE_STORAGE_BUCKET", BUCKET)
    previews.preview_limiter._hits.clear()


def _lib(wid: str, name: str = "a.png", bucket: str = BUCKET) -> str:
    path = f"workspaces/{wid}/media/{name}".replace("/", "%2F")
    return f"https://firebasestorage.googleapis.com/v0/b/{bucket}/o/{path}?alt=media"


def _token(wid: str, source: str, ttl: int = 3600) -> str:
    return sign_preview_token(wid, source, int(time.time()) + ttl)


def _png(size: tuple[int, int] = (1200, 800), mode: str = "RGBA") -> bytes:
    out = io.BytesIO()
    Image.new(mode, size, (10, 120, 200, 255) if mode == "RGBA" else (10, 120, 200)).save(out, "PNG")
    return out.getvalue()


def _client() -> TestClient:
    app = FastAPI()
    app.include_router(previews.router)
    return TestClient(app)


# --- the token format ---------------------------------------------------------


@pytest.mark.parametrize("case", CONTRACT["cases"], ids=lambda c: c["name"])
def test_signs_and_accepts_the_contract_tokens(case):
    assert sign_preview_token(case["workspaceId"], case["source"], case["expiresAt"]) == case["token"]
    source = verify_preview_token(case["token"] + ".jpg", now=case["expiresAt"] - 10)
    assert (source.workspace_id, source.url) == (case["workspaceId"], case["source"])


def test_holds_the_same_host_list_as_next():
    assert list(PREVIEW_HOSTS) == CONTRACT["hosts"]


def test_a_library_token_names_the_bucket_and_path():
    source = verify_preview_token(_token("ws1", _lib("ws1", "clip.mp4")))
    assert (source.bucket, source.path) == (BUCKET, "workspaces/ws1/media/clip.mp4")


# --- refusals -------------------------------------------------------------------


def _refusal(token: str) -> PreviewRefused:
    with pytest.raises(PreviewRefused) as caught:
        verify_preview_token(token)
    return caught.value


def test_refuses_another_workspaces_file():
    """A token for ws1 naming ws2's library file is refused before any read."""
    refused = _refusal(_token("ws1", _lib("ws2")))
    assert (refused.status, refused.code) == (403, "not_this_workspace")


@pytest.mark.parametrize(
    "source",
    [
        _lib("ws1", bucket="someone-elses-bucket"),
        _lib("ws1", "../../ws2/media/a.png"),
        "https://firebasestorage.googleapis.com/v0/b/" + BUCKET + "/o/social-profiles%2Fa.png?alt=media",
    ],
)
def test_refuses_files_outside_the_workspace_library(source):
    assert _refusal(_token("ws1", source)).status == 403


@pytest.mark.parametrize(
    "source",
    [
        "https://evil.example/a.jpg",
        "https://ytimg.com.evil.example/a.jpg",
        "http://i.ytimg.com/vi/x/mqdefault.jpg",
        "https://i.ytimg.com:8443/vi/x/mqdefault.jpg",
        "https://user@i.ytimg.com/vi/x/mqdefault.jpg",
        "http://169.254.169.254/computeMetadata/v1/",
        "https://files.mastodon.social/a.jpg",
    ],
)
def test_refuses_hosts_off_the_list(source):
    refused = _refusal(_token("ws1", source))
    assert (refused.status, refused.code) == (403, "host_not_allowed")


def test_refuses_expired_forged_and_malformed_tokens():
    assert _refusal(_token("ws1", "https://i.ytimg.com/a.jpg", ttl=-5)).status == 410
    payload, sig = _token("ws1", "https://i.ytimg.com/a.jpg").split(".")
    forged = sign_preview_token("ws2", "https://i.ytimg.com/a.jpg", int(time.time()) + 60).split(".")[0]
    assert _refusal(f"{forged}.{sig}").status == 404
    for bad in ("", "abc", "a.b.c", f"{payload}.!!!", "x" * 9000):
        assert _refusal(bad).status == 404


def test_signs_nothing_without_the_secret(monkeypatch):
    token = _token("ws1", "https://i.ytimg.com/a.jpg")
    monkeypatch.setattr(config, "MCP_CONNECT_SECRET", "")
    assert _refusal(token).status == 404


# --- the route --------------------------------------------------------------------


def test_route_answers_a_small_jpeg_of_a_network_image(monkeypatch):
    seen = {}

    def fake_get(client, url, *, max_bytes, allow_host):
        seen.update(url=url, max_bytes=max_bytes, allowed=allow_host("i.ytimg.com"), other=allow_host("evil.example"))
        return Fetched(200, {}, _png())

    monkeypatch.setattr(previews, "safe_get", fake_get)
    res = _client().get(f"/previews/{_token('ws1', 'https://i.ytimg.com/vi/x/mqdefault.jpg')}.jpg")
    assert res.status_code == 200
    assert res.headers["content-type"] == "image/jpeg"
    image = Image.open(io.BytesIO(res.content))
    assert image.format == "JPEG" and max(image.size) == previews.PREVIEW_EDGE
    assert seen == {"url": "https://i.ytimg.com/vi/x/mqdefault.jpg", "max_bytes": previews.MAX_SOURCE_BYTES, "allowed": True, "other": False}


def test_route_refuses_another_workspaces_file_without_reading_it(monkeypatch):
    monkeypatch.setattr(previews, "_bucket", lambda *_: pytest.fail("the bucket was read"))
    res = _client().get(f"/previews/{_token('ws1', _lib('ws2'))}.jpg")
    assert res.status_code == 403
    assert res.json()["error"] == "not_this_workspace"


def test_route_reads_the_workspaces_own_library_image(monkeypatch):
    class Blob:
        content_type = "image/png"
        size = 1000

        def __init__(self, path):
            self.path = path

        def reload(self):
            pass

        def download_as_bytes(self):
            return _png((300, 200), "RGB")

    class Bucket:
        def blob(self, path):
            assert path == "workspaces/ws1/media/a.png"
            return Blob(path)

    monkeypatch.setattr(previews, "_bucket", lambda name: Bucket())
    res = _client().get(f"/previews/{_token('ws1', _lib('ws1'))}.jpg")
    assert res.status_code == 200
    assert Image.open(io.BytesIO(res.content)).size == (300, 200)


def test_route_answers_404_when_the_network_image_is_gone(monkeypatch):
    def fake_get(*_a, **_k):
        raise BlockedUrl("redirected off the list")

    monkeypatch.setattr(previews, "safe_get", fake_get)
    res = _client().get(f"/previews/{_token('ws1', 'https://i.ytimg.com/a.jpg')}")
    assert res.status_code == 404
    assert res.json()["error"] == "preview_unavailable"


def test_route_refuses_what_is_not_an_image(monkeypatch):
    monkeypatch.setattr(previews, "safe_get", lambda *_a, **_k: Fetched(200, {}, b"<html>login</html>"))
    assert _client().get(f"/previews/{_token('ws1', 'https://i.ytimg.com/a.jpg')}").status_code == 404


def test_route_limits_previews_per_workspace(monkeypatch):
    monkeypatch.setattr(previews, "preview_limiter", previews.SlidingWindowLimiter(limit=1, window_seconds=600))
    monkeypatch.setattr(previews, "safe_get", lambda *_a, **_k: Fetched(200, {}, _png()))
    client = _client()
    token = _token("ws1", "https://i.ytimg.com/a.jpg")
    assert client.get(f"/previews/{token}").status_code == 200
    assert client.get(f"/previews/{token}").status_code == 429
