"""`stream_url_to_storage`: a ChatGPT attachment goes to storage as it arrives.

`add_media(file=...)` used to read the whole file into memory, so it stopped at
the link-fetch cap. It now streams, like `PUT /uploads/{token}`, and takes
video and PDF up to `videoPdfBytes`. These pin the three things that make that
safe: the cap holds on the running total (not only a declared header), a
failure after storage opened cancels the upload so nothing partial is left,
and a large file goes through in bounded pieces.
"""

from __future__ import annotations

import time
from contextlib import contextmanager

import httpx
import pytest

from app.storage import firebase_storage
from app.storage.firebase_storage import (
    STREAM_CHUNK_BYTES,
    StoredMedia,
    UrlUploadFailure,
    stream_url_to_storage,
    upload_size_cap_for_mime,
)
from app.storage.safe_fetch import BlockedUrl

FILE_URL = "https://files.oaiusercontent.com/file-abc?sig=secret"
MP4_HEAD = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 500
PNG_HEAD = b"\x89PNG\r\n\x1a\n" + b"\x00" * 500
VIDEO_CAP = upload_size_cap_for_mime("video/mp4")
IMAGE_CAP = upload_size_cap_for_mime("image/png")
MB = 1024 * 1024


class FakeResponse:
    def __init__(self, chunks, *, status=200, length=None):
        self.status_code = status
        self.headers = httpx.Headers({"content-length": str(length)} if length is not None else {})
        self._chunks = chunks

    def iter_bytes(self):
        yield from self._chunks


class FakeUpload:
    """`StreamingMediaUpload` without GCS: records what reached storage."""

    instances: list[FakeUpload] = []

    def __init__(self, workspace_id, content_type, *, prefix="upload"):
        self.content_type = content_type
        self.writes: list[int] = []
        self.finished = False
        self.aborted = False
        self.fail_on_write = False
        FakeUpload.instances.append(self)

    def write(self, data: bytes) -> None:
        if self.fail_on_write:
            raise RuntimeError("storage unavailable")
        self.writes.append(len(data))

    def finish(self) -> str:
        self.finished = True
        return "https://firebasestorage.googleapis.com/v0/b/b/o/x?alt=media&token=t"

    def abort(self) -> None:
        self.aborted = True


@pytest.fixture(autouse=True)
def fake_storage(monkeypatch):
    FakeUpload.instances = []
    monkeypatch.setattr(firebase_storage, "StreamingMediaUpload", FakeUpload)
    return FakeUpload


def _serve(monkeypatch, response):
    @contextmanager
    def fake_stream(client, url):
        if isinstance(response, Exception):
            raise response
        yield response

    monkeypatch.setattr(firebase_storage, "safe_stream", fake_stream)


def _video(total: int, piece: int = MB):
    """A `total`-byte MP4 body, generated in `piece`-byte chunks (never held whole)."""

    def chunks():
        yield MP4_HEAD
        sent = len(MP4_HEAD)
        while sent < total:
            n = min(piece, total - sent)
            yield b"\x00" * n
            sent += n

    return chunks()


def _upload() -> FakeUpload:
    assert len(FakeUpload.instances) == 1
    return FakeUpload.instances[0]


# --- a large allowed file -------------------------------------------------------


def test_a_video_far_past_the_link_cap_is_streamed_in_bounded_pieces(monkeypatch):
    size = 300 * MB
    _serve(monkeypatch, FakeResponse(_video(size), length=size))
    stored = stream_url_to_storage("ws", FILE_URL)
    assert isinstance(stored, StoredMedia)
    assert stored.content_type == "video/mp4" and stored.size == size
    upload = _upload()
    assert upload.finished and not upload.aborted
    assert sum(upload.writes) == size
    # Never more than one storage chunk plus one network chunk in memory.
    assert max(upload.writes) < STREAM_CHUNK_BYTES + MB + len(MP4_HEAD)


def test_the_storage_check_is_asked_before_storage_opens_and_with_the_real_size(monkeypatch):
    _serve(monkeypatch, FakeResponse(_video(5 * MB)))  # no Content-Length
    asked: list[int] = []
    stored = stream_url_to_storage("ws", FILE_URL, admit=lambda n: asked.append(n) or True)
    assert isinstance(stored, StoredMedia)
    assert asked == [5 * MB]


# --- over the cap ---------------------------------------------------------------


def test_a_declared_length_over_the_video_cap_is_refused_before_storage_opens(monkeypatch):
    _serve(monkeypatch, FakeResponse([MP4_HEAD], length=VIDEO_CAP + 1))
    result = stream_url_to_storage("ws", FILE_URL)
    assert result == UrlUploadFailure("too_large", size=VIDEO_CAP + 1, max_size=VIDEO_CAP)
    assert FakeUpload.instances == []


def test_an_undeclared_stream_over_the_cap_is_cut_and_cancelled(monkeypatch):
    # No Content-Length, or a lying one: the running total holds the cap.
    monkeypatch.setattr(firebase_storage, "_MAX_BYTES_VIDEO_PDF", 20 * MB)
    _serve(monkeypatch, FakeResponse(_video(40 * MB), length=1000))
    result = stream_url_to_storage("ws", FILE_URL)
    assert isinstance(result, UrlUploadFailure) and result.code == "too_large"
    assert result.max_size == 20 * MB
    upload = _upload()
    assert upload.aborted and not upload.finished


def test_an_image_keeps_its_own_cap(monkeypatch):
    pieces = IMAGE_CAP // MB + 1
    big_image = [PNG_HEAD * 2] + [b"\x00" * MB] * pieces
    _serve(monkeypatch, FakeResponse(big_image))
    result = stream_url_to_storage("ws", FILE_URL)
    assert isinstance(result, UrlUploadFailure) and result.code == "too_large"
    assert result.max_size == IMAGE_CAP
    assert _upload().aborted


# --- a mid-stream failure -------------------------------------------------------


def test_a_download_dropped_mid_stream_cancels_the_upload(monkeypatch):
    def broken():
        yield MP4_HEAD
        yield b"\x00" * MB
        raise httpx.RemoteProtocolError("peer closed connection")

    _serve(monkeypatch, FakeResponse(broken()))
    result = stream_url_to_storage("ws", FILE_URL)
    assert result == UrlUploadFailure("fetch_failed")
    upload = _upload()
    assert upload.aborted and not upload.finished


def test_a_read_timeout_mid_stream_cancels_the_upload(monkeypatch):
    def slow():
        yield MP4_HEAD
        raise httpx.ReadTimeout("slow")

    _serve(monkeypatch, FakeResponse(slow()))
    assert stream_url_to_storage("ws", FILE_URL) == UrlUploadFailure("fetch_timeout")
    assert _upload().aborted


def test_a_storage_write_failure_cancels_and_is_reported(monkeypatch, caplog):
    original = FakeUpload.__init__

    def failing(self, *a, **k):
        original(self, *a, **k)
        self.fail_on_write = True

    monkeypatch.setattr(FakeUpload, "__init__", failing)
    _serve(monkeypatch, FakeResponse(_video(3 * STREAM_CHUNK_BYTES)))
    assert stream_url_to_storage("ws", FILE_URL) == UrlUploadFailure("storage_failed")
    assert _upload().aborted
    assert any(r.exc_info for r in caplog.records)


def test_past_the_deadline_the_transfer_stops_and_cancels(monkeypatch):
    _serve(monkeypatch, FakeResponse(_video(10 * MB)))
    result = stream_url_to_storage("ws", FILE_URL, deadline=time.monotonic() - 1)
    assert isinstance(result, UrlUploadFailure) and result.code == "transfer_timeout"
    upload = _upload()
    assert upload.aborted and not upload.finished


def test_a_storage_refusal_at_the_real_size_cancels(monkeypatch):
    _serve(monkeypatch, FakeResponse(_video(2 * MB)))
    result = stream_url_to_storage("ws", FILE_URL, admit=lambda n: False)
    assert result == UrlUploadFailure("storage_limit_reached", size=2 * MB)
    assert _upload().aborted


# --- refused before storage opens -----------------------------------------------


@pytest.mark.parametrize(
    "response,code",
    [
        (FakeResponse([b"<!doctype html><html>expired</html>"]), "not_a_file"),
        (FakeResponse([b'{"error": "nope"}' * 40]), "unsupported_type"),
        (FakeResponse([]), "empty_file"),
        (FakeResponse([b"\x89PNG\r\n\x1a\n"]), "empty_file"),
        (FakeResponse([PNG_HEAD], status=403), "remote_http_error"),
        (BlockedUrl("redirect to a private address"), "blocked_url"),
    ],
)
def test_refusals_never_open_storage(monkeypatch, response, code):
    _serve(monkeypatch, response)
    result = stream_url_to_storage("ws", FILE_URL)
    assert isinstance(result, UrlUploadFailure) and result.code == code
    assert FakeUpload.instances == []
