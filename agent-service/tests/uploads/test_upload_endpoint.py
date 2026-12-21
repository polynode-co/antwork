"""`PUT /uploads/{token}`: one request stores a file and attaches it to posts.

The sandbox path used to be `request_upload_url` → PUT to
storage.googleapis.com → `register_uploaded_media` → `attach_media` per extra
post. These pin the one-request replacement (`add_media(upload=...)` mints the
ticket): the ticket is the only auth, an opaque id, and works once, the body streams (never held whole) under the per-type cap, the
type is read from the bytes, and every post on the ticket gets the file or is
listed with the reason it did not.
"""

from __future__ import annotations

import asyncio
import json
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from starlette.requests import ClientDisconnect

from app.main import app
from app.mcp import server
from app.mcp.connect_token import mint_connect_token
from app.storage import firebase_storage
from app.uploads import router as upload_router
from app.uploads import tickets

WID = "ws-1"
UID = "user-1"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 2000
MP4 = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 5000
STORED_URL = "https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws-1%2Fmedia%2Fupload-1.png?alt=media&token=t"


class FakeUpload:
    """Stands in for `StreamingMediaUpload`; records what reached storage."""

    instances: list[FakeUpload] = []

    def __init__(self, workspace_id, content_type, *, prefix="upload"):
        self.workspace_id = workspace_id
        self.content_type = content_type
        self.writes: list[bytes] = []
        self.finished = False
        self.aborted = False
        FakeUpload.instances.append(self)

    def write(self, data: bytes) -> None:
        assert not self.finished and not self.aborted
        self.writes.append(data)

    def finish(self) -> str:
        self.finished = True
        return STORED_URL

    def abort(self) -> None:
        self.aborted = True


POSTS = {
    "p1": {"id": "p1", "workspaceId": WID, "platform": "instagram", "status": "draft", "content": {"mediaUrls": []}},
    "p2": {"id": "p2", "workspaceId": WID, "platform": "linkedin", "status": "draft", "content": {"mediaUrls": ["https://x/a.jpg"]}},
    "p-live": {"id": "p-live", "workspaceId": WID, "platform": "x", "status": "published"},
    "p-other": {"id": "p-other", "workspaceId": "ws-other", "platform": "x", "status": "draft"},
}


class _Spent:
    """The ids of the tickets the fake collection holds as used."""

    def __init__(self, db):
        self._db = db

    def __eq__(self, other):
        return {k for k, v in self._db.docs.items() if v.get("used")} == other


@pytest.fixture
def env(monkeypatch, ticket_db, write_ticket):
    FakeUpload.instances = []
    appended: list[tuple[str, str, str]] = []
    registered: list[dict] = []

    def register(wid, **kw):
        registered.append({"wid": wid, **kw})
        return {"mediaId": "media-1", "type": "video" if kw["mime_type"].startswith("video/") else "image"}

    storage_checks: list[int] = []

    def check_storage(wid, *, actor_id, size):
        assert (wid, actor_id) == (WID, UID)
        storage_checks.append(size)

    monkeypatch.setattr(upload_router, "StreamingMediaUpload", FakeUpload)
    monkeypatch.setattr(upload_router.nextjs_client, "register_media", register)
    monkeypatch.setattr(upload_router.nextjs_client, "check_media_storage", check_storage)
    monkeypatch.setattr(server, "get_post_by_id", POSTS.get)
    def append(pid, urls, by):
        (url,) = urls  # one upload is one file
        appended.append((pid, url, by))

    def attach(wid, post_ids, media_urls, *, mode, actor_id):
        out = {"attached": [], "notAttached": [], "publishBlockers": {}}
        for pid in post_ids:
            post = POSTS.get(pid)
            if not post or post.get("workspaceId") != wid or post.get("status") == "published":
                reason = "post_already_published" if post and post.get("status") == "published" else "post_not_found"
                out["notAttached"].append({"postId": pid, "reason": reason, "message": reason})
            else:
                append(pid, media_urls, actor_id)
                out["attached"].append(pid)
        return out

    monkeypatch.setattr(server.nextjs_client, "attach_media", attach)

    async def no_probe(url, mime):
        return None

    monkeypatch.setattr(server, "_measure_video_duration", no_probe)
    upload_router.upload_limiter._hits.clear()
    _WRITE[0] = write_ticket
    return {
        "appended": appended,
        "registered": registered,
        "spent": _Spent(ticket_db),
        "storage_checks": storage_checks,
    }


# The `write_ticket` fixture of the running test, for `_url`.
_WRITE: list = [None]


def _url(post_ids=("p1", "p2"), ttl=600) -> str:
    return f"/uploads/{_WRITE[0](UID, WID, list(post_ids), ttl_seconds=ttl)}"


def _put(path, body, **kw):
    return TestClient(app).put(path, content=body, **kw)


class TestStoresAndAttaches:
    def test_stores_registers_and_appends_to_every_post(self, env):
        res = _put(_url(), PNG)
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["success"] is True
        assert body["mediaId"] == "media-1" and body["url"] == STORED_URL and body["type"] == "image"
        assert body["attached"] == ["p1", "p2"]
        assert body["notAttached"] == []
        assert env["appended"] == [("p1", STORED_URL, UID), ("p2", STORED_URL, UID)]
        (reg,) = env["registered"]
        assert reg["wid"] == WID and reg["mime_type"] == "image/png"
        (upload,) = FakeUpload.instances
        assert upload.finished and b"".join(upload.writes) == PNG

    def test_post_works_too(self, env):
        # `curl --data-binary` without `-X PUT` sends a POST.
        res = TestClient(app).post(_url(), content=PNG)
        assert res.status_code == 200

    def test_needs_no_bearer_and_is_not_routed_to_mcp(self, env):
        res = _put(_url(), PNG)
        assert res.status_code == 200
        assert "WWW-Authenticate" not in res.headers

    def test_a_target_fails_alone(self, env):
        res = _put(_url(("p1", "p-live", "p-other")), PNG)
        body = res.json()
        assert body["attached"] == ["p1"]
        reasons = {n["postId"]: n["reason"] for n in body["notAttached"]}
        assert reasons == {"p-live": "post_already_published", "p-other": "post_not_found"}
        assert [a[0] for a in env["appended"]] == ["p1"]


    def test_no_posts_is_library_only(self, env):
        body = _put(_url(()), PNG).json()
        assert body["attached"] == [] and env["appended"] == []

    def test_the_type_comes_from_the_bytes(self, env):
        res = _put(_url(), MP4, headers={"Content-Type": "application/x-www-form-urlencoded"})
        assert res.status_code == 200
        assert FakeUpload.instances[0].content_type == "video/mp4"
        assert res.json()["type"] == "video"


class TestTicket:
    def test_reuse_is_410(self, env):
        path = _url()
        assert _put(path, PNG).status_code == 200
        again = _put(path, PNG)
        assert again.status_code == 410
        assert again.json()["error"] == "ticket_used"
        # Refused on arrival, before any byte goes to storage.
        assert len(FakeUpload.instances) == 1

    def test_a_racing_second_upload_loses_and_is_deleted(self, env):
        # Both PUTs read the ticket as unused; the transaction lets one spend it.
        ticket = tickets.get_upload_ticket(_url().rsplit("/", 1)[1])
        assert tickets.consume_upload_ticket(ticket.id) is True
        res = asyncio.run(upload_router._stream_and_store(ticket, _StreamingRequest(PNG), None))
        assert res.status_code == 410
        (upload,) = FakeUpload.instances
        assert upload.aborted and not upload.finished
        assert env["registered"] == [] and env["appended"] == []

    def test_expired_is_410(self, env):
        res = _put(_url(ttl=-1), PNG)
        assert res.status_code == 410
        assert res.json()["error"] == "ticket_expired"
        assert FakeUpload.instances == []

    def test_an_unknown_id_is_401(self, env):
        path = _url()
        guessed = path[:-2] + ("AA" if not path.endswith("AA") else "BB")
        res = _put(guessed, PNG)
        assert res.status_code == 401
        assert res.json()["error"] == "invalid_ticket"
        assert FakeUpload.instances == []

    def test_the_address_names_no_user_or_workspace(self, env):
        path = _url()
        assert UID not in path and WID not in path and "." not in path

    def test_a_ticket_store_failure_is_503(self, env, monkeypatch):
        def broken(_id):
            raise RuntimeError("firestore down")

        monkeypatch.setattr(upload_router, "get_upload_ticket", broken)
        res = _put(_url(), PNG)
        assert res.status_code == 503
        assert FakeUpload.instances == []

    def test_garbage_is_401(self, env):
        assert _put("/uploads/not-a-token", PNG).status_code == 401

    def test_a_signed_token_is_401(self, env):
        # The old ticket format: a signed payload, like a social-connect token.
        res = _put(f"/uploads/{mint_connect_token(UID, WID)}", PNG)
        assert res.status_code == 401

    def test_an_interrupted_upload_leaves_the_address_usable(self, env):
        path = _url()
        upload_router.UPLOAD_ENDPOINT_MAX_BYTES, saved = 1000, upload_router.UPLOAD_ENDPOINT_MAX_BYTES
        try:
            assert _put(path, PNG).status_code == 413
        finally:
            upload_router.UPLOAD_ENDPOINT_MAX_BYTES = saved
        assert env["spent"] == set()


class TestRefusals:
    def test_unsupported_type_is_415(self, env):
        res = _put(_url(), b"just some text, not a file " * 20)
        assert res.status_code == 415
        assert res.json()["error"] == "unsupported_type"

    def test_a_web_page_is_415_not_a_file(self, env):
        res = _put(_url(), b"<!doctype html><html>" + b" " * 600)
        assert res.status_code == 415
        assert res.json()["error"] == "not_a_file"

    def test_svg_is_refused(self, env):
        res = _put(_url(), b'<svg xmlns="http://www.w3.org/2000/svg">' + b" " * 600)
        assert res.status_code == 415

    def test_empty_body_is_400(self, env):
        res = _put(_url(), b"")
        assert res.status_code == 400
        assert res.json()["error"] == "empty_file"

    def test_a_tiny_text_file_is_415_not_empty(self, env):
        # A 6-byte .txt is a file of the wrong type, not a truncated one. It
        # used to hear "no file, or a truncated one" because the minimum size
        # was checked before the bytes were sniffed.
        res = _put(_url(), b"hello\n")
        assert res.status_code == 415
        assert res.json()["error"] == "unsupported_type"
        assert FakeUpload.instances == []

    def test_a_tiny_web_page_is_not_a_file(self, env):
        res = _put(_url(), b"<html></html>")
        assert res.status_code == 415
        assert res.json()["error"] == "not_a_file"

    def test_a_truncated_media_header_is_400_empty_file(self, env):
        res = _put(_url(), b"\x89PNG\r\n\x1a\n" + b"\x00" * 42)
        assert res.status_code == 400
        assert res.json()["error"] == "empty_file"
        assert res.json()["size"] == 50
        assert FakeUpload.instances == []
        assert env["spent"] == set()

    def test_a_declared_length_over_the_image_cap_is_413_before_reading(self, env):
        cap = firebase_storage.upload_size_cap_for_mime("image/png")
        res = _put(_url(), PNG, headers={"Content-Length": str(cap + 1)})
        assert res.status_code == 413
        assert res.json()["maxBytes"] == cap
        assert FakeUpload.instances == []

    def test_a_declared_length_over_the_endpoint_cap_is_413(self, env):
        res = _put(_url(), PNG, headers={"Content-Length": str(upload_router.UPLOAD_ENDPOINT_MAX_BYTES + 1)})
        assert res.status_code == 413

    def test_stored_uploads_do_not_count_against_the_limit(self, env, monkeypatch):
        monkeypatch.setattr(upload_router.upload_limiter, "limit", 1)
        for _ in range(3):
            assert _put(_url(), PNG).status_code == 200

    def test_failed_uploads_are_rate_limited_per_user(self, env, monkeypatch):
        monkeypatch.setattr(upload_router.upload_limiter, "limit", 1)
        assert _put(_url(), b"<html></html>").status_code == 415
        res = _put(_url(), PNG)
        assert res.status_code == 429
        assert "Retry-After" in res.headers
        body = res.json()
        assert body["retryAfterSeconds"] >= 1
        assert "same address" in body["nextStep"]


class _StreamingRequest:
    """A request whose body arrives in the given pieces, as uvicorn delivers it.

    TestClient joins a streamed body into one message before the app sees it,
    so these drive the route's streaming loop directly.
    """

    def __init__(self, *parts: bytes, disconnect_after: bool = False):
        self.parts = parts
        self.disconnect_after = disconnect_after

    def stream(self):
        async def gen():
            for part in self.parts:
                yield part
            if self.disconnect_after:
                raise ClientDisconnect()
            yield b""

        return gen()


def _stream(*parts: bytes, disconnect_after: bool = False, post_ids=("p1", "p2")):
    ticket = tickets.get_upload_ticket(_url(post_ids).rsplit("/", 1)[1])
    req = _StreamingRequest(*parts, disconnect_after=disconnect_after)
    return asyncio.run(upload_router._stream_and_store(ticket, req, None))


class TestStreaming:
    def test_a_body_bigger_than_one_chunk_is_written_in_pieces(self, env, monkeypatch):
        monkeypatch.setattr(upload_router, "STREAM_CHUNK_BYTES", 1024)
        body = b"\x89PNG\r\n\x1a\n" + bytes(range(256)) * 20  # ~5 KB
        pieces = [body[i : i + 300] for i in range(0, len(body), 300)]
        res = _stream(*pieces)
        assert res.status_code == 200, res.body
        (upload,) = FakeUpload.instances
        assert len(upload.writes) > 1
        assert all(len(w) >= 1024 for w in upload.writes[:-1])
        assert max(len(w) for w in upload.writes) < 1024 + 300
        assert b"".join(upload.writes) == body
        assert upload.finished
        assert env["appended"] == [("p1", STORED_URL, UID), ("p2", STORED_URL, UID)]

    def test_overflow_mid_stream_aborts_and_deletes(self, env, monkeypatch):
        # No Content-Length, so only the running total can catch it.
        monkeypatch.setattr(upload_router, "UPLOAD_ENDPOINT_MAX_BYTES", 4096)
        monkeypatch.setattr(upload_router, "STREAM_CHUNK_BYTES", 1024)
        pieces = [b"\x89PNG\r\n\x1a\n" + b"\x00" * 1000] + [b"\x01" * 1000] * 6
        res = _stream(*pieces)
        assert res.status_code == 413
        (upload,) = FakeUpload.instances
        assert upload.writes  # some bytes had already gone to storage
        assert upload.aborted and not upload.finished
        assert env["registered"] == [] and env["appended"] == [] and env["spent"] == set()

    def test_a_disconnect_aborts(self, env):
        res = _stream(PNG, b"\x00" * 100, disconnect_after=True)
        assert res.status_code == 400
        (upload,) = FakeUpload.instances
        assert upload.aborted and not upload.finished
        assert env["spent"] == set() and env["registered"] == []
        # The same address works only inside its start window (#3537).
        message = json.loads(res.body)["message"]
        assert "Retry the same command within 10 minutes" in message
        assert "`add_media` with `upload` for a new address" in message

    def test_a_disconnect_before_any_bytes(self, env):
        res = _stream(disconnect_after=True)
        assert res.status_code == 400
        assert FakeUpload.instances == []


class TestStreamingMediaUpload:
    """The real writer: a resumable session, cancelled and deleted on abort."""

    class _Writer:
        def __init__(self):
            self.data = b""
            self.closed = False
            self.terminated = False

        def write(self, b):
            self.data += b

        def close(self):
            self.closed = True

        def terminate(self):
            self.terminated = True

    class _Blob:
        def __init__(self, path):
            self.path = path
            self.writer = TestStreamingMediaUpload._Writer()
            self.open_kwargs = None
            self.deleted = False
            self.metadata = None

        def open(self, mode, **kw):
            assert mode == "wb"
            self.open_kwargs = kw
            return self.writer

        def delete(self):
            self.deleted = True

        def patch(self):
            pass

    class _Bucket:
        name = "bkt"

        def __init__(self):
            self.blobs = []

        def blob(self, path):
            b = TestStreamingMediaUpload._Blob(path)
            self.blobs.append(b)
            return b

    def _make(self, monkeypatch):
        bucket = self._Bucket()
        with patch.object(firebase_storage.storage, "bucket", return_value=bucket):
            up = firebase_storage.StreamingMediaUpload(WID, "video/mp4")
        return up, bucket.blobs[0]

    def test_writes_through_a_chunked_resumable_upload(self, monkeypatch):
        up, blob = self._make(monkeypatch)
        assert blob.path.startswith(f"workspaces/{WID}/media/upload-") and blob.path.endswith(".mp4")
        assert blob.open_kwargs["chunk_size"] == firebase_storage.STREAM_CHUNK_BYTES
        assert blob.open_kwargs["content_type"] == "video/mp4"
        up.write(b"a" * 10)
        up.write(b"b" * 5)
        url = up.finish()
        assert blob.writer.closed and blob.writer.data == b"a" * 10 + b"b" * 5
        assert up.size == 15
        assert url.startswith("https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2F")
        assert "&token=" in url

    def test_abort_cancels_the_session_and_deletes(self, monkeypatch):
        up, blob = self._make(monkeypatch)
        up.write(b"a")
        up.abort()
        assert blob.writer.terminated and blob.deleted and not blob.writer.closed


class TestClassifyMediaBytes:
    """The whole-file path (`store_bytes`, link fetches) orders its checks the
    same way as the stream: nothing → empty, else sniff, else truncated."""

    def _classify(self, data: bytes):
        return firebase_storage.classify_media_bytes(data, max_video_pdf_bytes=10**9)

    def test_zero_bytes_is_empty_file(self):
        assert self._classify(b"").code == "empty_file"

    def test_a_tiny_text_file_is_unsupported_type(self):
        assert self._classify(b"hello\n").code == "unsupported_type"

    def test_a_tiny_web_page_is_not_a_file(self):
        assert self._classify(b"<html></html>").code == "not_a_file"

    def test_a_truncated_png_header_is_empty_file(self):
        result = self._classify(b"\x89PNG\r\n\x1a\n" + b"\x00" * 42)
        assert result.code == "empty_file"
        assert result.size == 50

    def test_a_whole_png_is_its_type(self):
        assert self._classify(PNG) == "image/png"

    def test_store_bytes_refuses_a_tiny_text_file_before_storage(self):
        with patch.object(firebase_storage.storage, "bucket") as bucket:
            result = firebase_storage.store_bytes(WID, b"hello\n")
        assert result.code == "unsupported_type"
        bucket.assert_not_called()


# --- The owner's media storage (`checkMediaStorage` in Next.js) ---------------

STORAGE_REFUSAL = {
    "error": "storage_limit_reached",
    "message": "A plan limit, not an error. The 1 GB of media storage included in the Free plan is full.",
    "userMessage": "Your Free plan includes 1 GB of media storage across your workspaces, and this file would go past it.",
    "upgradeUrl": "https://antwork.io/billing?ref=mcp_storage",
    "usedBytes": 1073741824,
    "limitBytes": 1073741824,
}


def _refuse_storage(monkeypatch, *, after: int = 0):
    """`check_media_storage` refuses from its (after+1)th call on."""
    calls: list[int] = []

    def check(wid, *, actor_id, size):
        calls.append(size)
        if len(calls) > after:
            raise upload_router.nextjs_client.InternalRefusal(STORAGE_REFUSAL)

    monkeypatch.setattr(upload_router.nextjs_client, "check_media_storage", check)
    return calls


class TestStorageLimit:
    def test_checks_the_declared_length_before_storing(self, env):
        res = _put(_url(), PNG)
        assert res.status_code == 200
        # The declared length, before the upload opened; the bytes matched it,
        # so no second ask.
        assert env["storage_checks"] == [len(PNG)]

    def test_a_full_library_is_refused_before_a_byte_is_stored(self, env, monkeypatch):
        assert _put(_url(), PNG).status_code == 200
        calls = _refuse_storage(monkeypatch)
        res = _put(_url(), PNG)
        assert res.status_code == 402
        body = res.json()
        assert body["error"] == "storage_limit_reached"
        assert body["userMessage"] == STORAGE_REFUSAL["userMessage"]
        assert body["upgradeUrl"] == STORAGE_REFUSAL["upgradeUrl"]
        assert calls == [len(PNG)]
        # Only the first upload ever opened storage.
        assert len(FakeUpload.instances) == 1
        assert len(env["registered"]) == 1

    def test_an_undeclared_length_is_checked_with_the_bytes_before_finalizing(self, env, monkeypatch):
        calls = _refuse_storage(monkeypatch, after=1)
        res = _stream(PNG)
        assert res.status_code == 402
        # First the "already full?" ask (no length), then the real size.
        assert calls == [0, len(PNG)]
        (upload,) = FakeUpload.instances
        assert upload.aborted and not upload.finished
        assert env["registered"] == [] and env["appended"] == []

    def test_a_check_that_fails_lets_the_upload_through(self, env, monkeypatch):
        def broken(wid, *, actor_id, size):
            raise RuntimeError("next.js down")

        monkeypatch.setattr(upload_router.nextjs_client, "check_media_storage", broken)
        assert _put(_url(), PNG).status_code == 200

    def test_a_refusal_at_register_removes_the_stored_file(self, env, monkeypatch):
        deleted: list[str] = []

        def register(wid, **kw):
            raise upload_router.nextjs_client.InternalRefusal(STORAGE_REFUSAL)

        monkeypatch.setattr(upload_router.nextjs_client, "register_media", register)
        monkeypatch.setattr(upload_router, "delete_stored_media", deleted.append)
        res = _put(_url(), PNG)
        assert res.status_code == 402
        assert res.json()["error"] == "storage_limit_reached"
        assert deleted == [STORED_URL]
        assert env["appended"] == []


def test_a_gateway_error_at_register_is_a_log_line_not_an_exception(env, monkeypatch, caplog):
    def register(wid, **kw):
        raise upload_router.nextjs_client.InternalServerError("Status 502 (non-JSON body)", 502)

    monkeypatch.setattr(upload_router.nextjs_client, "register_media", register)
    with caplog.at_level("INFO", logger=upload_router.__name__):
        res = _put(_url(), PNG)
    assert res.status_code == 500
    assert res.json()["error"] == "register_failed"
    assert env["appended"] == []
    failures = [r for r in caplog.records if "registering the media item failed" in r.getMessage()]
    assert failures and all(r.exc_info is None for r in failures)
