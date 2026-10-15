"""`upload_media` says why a URL could not become a file.

It used to answer every failure with "Failed to download file from URL", so a
model retried the same link, call after call,
some passing chatgpt.com and claude.ai conversation pages,
which are web pages and can never be a file. Each cause now has a stable
`code` and a message that names the next step.
"""

from __future__ import annotations

import logging
from unittest.mock import patch

import httpx
import pytest

from app.mcp import server
from app.storage import firebase_storage, safe_fetch
from app.storage.firebase_storage import UrlUploadFailure

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
SIGNED = "https://files.example.com/a/b.png?X-Goog-Signature=secret-credential"


def _fake_get(status: int = 200, body: bytes = PNG):
    def fake_get(client, url, *, max_bytes):
        return safe_fetch.Fetched(status, httpx.Headers({"content-type": "image/png"}), body)

    return fake_get


def _raises(exc: Exception):
    def fake_get(client, url, *, max_bytes):
        raise exc

    return fake_get


@pytest.fixture
def no_store(monkeypatch):
    monkeypatch.setattr(firebase_storage.storage, "bucket", lambda *_: pytest.fail("must not store"))


# --- fetch_and_upload_from_url: one typed reason per cause --------------------


@pytest.mark.parametrize("status", [403, 404, 500])
def test_remote_status_is_reported(monkeypatch, no_store, status):
    monkeypatch.setattr(firebase_storage, "safe_get", _fake_get(status))
    result = firebase_storage.fetch_and_upload_from_url("ws", SIGNED)
    assert result == UrlUploadFailure("remote_http_error", status=status)


def test_html_page_is_not_a_file(monkeypatch, no_store):
    page = b"<!DOCTYPE html><html><head><title>ChatGPT</title></head>" + b" " * 200
    monkeypatch.setattr(firebase_storage, "safe_get", _fake_get(body=page))
    assert firebase_storage.fetch_and_upload_from_url("ws", SIGNED).code == "not_a_file"


def test_other_bytes_are_unsupported(monkeypatch, no_store):
    monkeypatch.setattr(firebase_storage, "safe_get", _fake_get(body=b'{"a": 1}' * 50))
    assert firebase_storage.fetch_and_upload_from_url("ws", SIGNED).code == "unsupported_type"


def test_oversized_image_names_its_cap(monkeypatch, no_store):
    big = PNG + b"\x00" * (10 * 1024 * 1024)
    monkeypatch.setattr(firebase_storage, "safe_get", _fake_get(body=big))
    result = firebase_storage.fetch_and_upload_from_url("ws", SIGNED)
    assert result.code == "too_large"
    assert result.max_size == 10 * 1024 * 1024
    assert result.size == len(big)


def test_stream_over_the_hard_cap_is_too_large(monkeypatch, no_store):
    monkeypatch.setattr(firebase_storage, "safe_get", _raises(safe_fetch.ResponseTooLarge("big")))
    assert firebase_storage.fetch_and_upload_from_url("ws", SIGNED).code == "too_large"


def test_tiny_body_is_empty(monkeypatch, no_store):
    monkeypatch.setattr(firebase_storage, "safe_get", _fake_get(body=b"\x89PNG\r\n\x1a\n"))
    assert firebase_storage.fetch_and_upload_from_url("ws", SIGNED).code == "empty_file"


def test_private_address_is_blocked_without_exception(caplog):
    with caplog.at_level(logging.WARNING):
        result = firebase_storage.fetch_and_upload_from_url("ws", "http://metadata.google.internal/x")
    assert result.code == "blocked_url"
    assert not any(r.exc_info for r in caplog.records)


def test_timeout_and_connect_errors_differ(monkeypatch, no_store):
    monkeypatch.setattr(firebase_storage, "safe_get", _raises(httpx.ReadTimeout("slow")))
    assert firebase_storage.fetch_and_upload_from_url("ws", SIGNED).code == "fetch_timeout"
    monkeypatch.setattr(firebase_storage, "safe_get", _raises(httpx.ConnectError("dns")))
    assert firebase_storage.fetch_and_upload_from_url("ws", SIGNED).code == "fetch_failed"


def test_logs_carry_the_host_never_the_signed_query(monkeypatch, no_store, caplog):
    monkeypatch.setattr(firebase_storage, "safe_get", _fake_get(403))
    with caplog.at_level(logging.WARNING):
        firebase_storage.fetch_and_upload_from_url("ws", SIGNED)
    text = " ".join(r.getMessage() for r in caplog.records)
    assert "files.example.com" in text
    assert "secret-credential" not in text and "/a/b.png" not in text


def test_upload_from_url_keeps_its_none_contract(monkeypatch, no_store):
    monkeypatch.setattr(firebase_storage, "safe_get", _fake_get(404))
    assert firebase_storage.upload_from_url("ws", SIGNED) is None


# --- upload_media: the reason reaches the model ------------------------------


@pytest.fixture
def media_scope():
    from app.mcp import context

    token = context._scopes.set(frozenset({"read", "write", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


async def _upload_with(failure: UrlUploadFailure) -> dict:
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: "ws"),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server.url_fetch_limiter, "retry_after", return_value=0),
        patch.object(server, "fetch_and_upload_from_url", return_value=failure),
        patch.object(server, "register_media_record", side_effect=AssertionError("must not register")),
    ):
        return await server.upload_media(image_url="https://chatgpt.com/c/abc")


@pytest.mark.parametrize(
    ("failure", "needle"),
    [
        (UrlUploadFailure("remote_http_error", status=403), "refused"),
        (UrlUploadFailure("remote_http_error", status=404), "does not exist"),
        (UrlUploadFailure("not_a_file"), "web page, not a file"),
        (UrlUploadFailure("unsupported_type"), "not a supported type"),
        (UrlUploadFailure("too_large", size=12 * 1024 * 1024, max_size=10 * 1024 * 1024), "10 MB"),
        (UrlUploadFailure("blocked_url"), "not a public internet address"),
        (UrlUploadFailure("fetch_timeout"), "too long"),
        (UrlUploadFailure("fetch_failed"), "Could not connect"),
    ],
)
async def test_upload_media_returns_code_and_actionable_message(media_scope, failure, needle):
    out = await _upload_with(failure)
    assert out["code"] == failure.code
    assert needle in out["error"]
    assert "Failed to download file from URL" not in out["error"]
    if failure.status is not None:
        assert out["httpStatus"] == failure.status
