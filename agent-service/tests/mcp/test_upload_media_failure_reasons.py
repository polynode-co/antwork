"""`add_media(url=...)` says why a URL could not become a file.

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


# --- add_media(url=...): the reason reaches the model ------------------------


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
        patch.object(server.nextjs_client, "register_media", side_effect=AssertionError("must not register")),
    ):
        return await server.add_media(url="https://chatgpt.com/c/abc")




# --- drive share links (resolved in Next.js, `src/lib/media/share-links.ts`) ---


def test_private_drive_link_asks_for_anyone_with_the_link():
    out = server._url_upload_failure_response(UrlUploadFailure("private_link", status=404, provider="google_drive"))
    assert out["code"] == "private_link"
    assert out["httpStatus"] == 404
    assert "Anyone with the link" in out["error"]
    assert "the file" in out["error"]


def test_private_drive_link_sends_the_user_to_the_drive_picker():
    """With the picker live, the user picks the private files themselves (2026-11-18)."""
    with patch.object(server, "_drive_picker_enabled", return_value=True):
        out = server._url_upload_failure_response(
            UrlUploadFailure("private_link", provider="google_drive"), wid="ws1"
        )
    assert out["driveUrl"].endswith("/workspace/ws1/media?source=drive")
    assert "same links" in out["nextStep"]


def test_no_drive_picker_link_until_it_is_live_or_for_other_drives():
    with patch.object(server, "_drive_picker_enabled", return_value=False):
        off = server._url_upload_failure_response(UrlUploadFailure("private_link", provider="google_drive"), wid="ws1")
    with patch.object(server, "_drive_picker_enabled", return_value=True):
        dropbox = server._url_upload_failure_response(UrlUploadFailure("private_link", provider="dropbox"), wid="ws1")
        no_wid = server._url_upload_failure_response(UrlUploadFailure("private_link", provider="google_drive"))
    assert "driveUrl" not in off and "driveUrl" not in dropbox and "driveUrl" not in no_wid


def test_private_doc_is_called_a_document():
    out = server._url_upload_failure_response(UrlUploadFailure("private_link", provider="google_docs"))
    assert "the document" in out["error"]


def test_folder_link_asks_for_the_file_link():
    out = server._url_upload_failure_response(UrlUploadFailure("folder_link", provider="dropbox"))
    assert out == {"error": out["error"], "code": "folder_link"}
    assert "folder" in out["error"]


@pytest.mark.parametrize(
    ("provider", "who", "setting"),
    [
        ("dropbox", "Dropbox", "Anyone with this link can view"),
        ("onedrive", "OneDrive", "Anyone with the link can view"),
    ],
)
def test_private_link_names_the_drive_and_its_setting(provider, who, setting):
    out = server._url_upload_failure_response(UrlUploadFailure("private_link", provider=provider))
    assert out["error"].startswith(f"{who} did not hand over the file")
    assert setting in out["error"]


@pytest.mark.parametrize("provider,tool", [("canva", "Canva"), ("invideo", "InVideo")])
def test_design_link_asks_for_the_exported_file(provider, tool):
    out = server._url_upload_failure_response(UrlUploadFailure("design_link", provider=provider))
    assert out["code"] == "design_link"
    assert tool in out["error"]
    assert f"download the file from {tool}" in out["nextStep"]
    assert "add_media(file=...)" in out["nextStep"] and "upload" in out["nextStep"]


def test_restricted_drive_file_names_the_fix_and_the_other_ways_in():
    """#3046: a sign-in redirect is Restricted sharing; the AI hears the exact setting and stops."""
    with patch.object(server, "_drive_picker_enabled", return_value=False):
        out = server._url_upload_failure_response(
            UrlUploadFailure("private_link", provider="google_drive", reason="restricted"), wid="ws1"
        )
    err = out["error"]
    assert out["code"] == "private_link"
    assert err.startswith("Google did not hand over the file")
    assert "Share > General access > 'Anyone with the link'" in err
    assert "do not try more of them" in err
    assert "add_media(file=...)" in err and "`mediaUrl`" in err
    assert "tell the user" not in err.lower()


def test_quota_and_missing_drive_files_are_not_sent_to_the_sharing_setting():
    with patch.object(server, "_drive_picker_enabled", return_value=True):
        quota = server._url_upload_failure_response(
            UrlUploadFailure("private_link", provider="google_drive", reason="quota_exceeded"), wid="ws1"
        )
        gone = server._url_upload_failure_response(
            UrlUploadFailure("private_link", provider="google_drive", status=404, reason="not_found"), wid="ws1"
        )
    assert "sharing is fine" in quota["error"] and "Anyone with the link" not in quota["error"]
    assert "does not exist" in gone["error"] and "Anyone with the link" not in gone["error"]
    assert "driveUrl" not in quota and "driveUrl" not in gone


def test_restricted_drive_file_still_gets_the_picker_when_live():
    with patch.object(server, "_drive_picker_enabled", return_value=True):
        out = server._url_upload_failure_response(
            UrlUploadFailure("private_link", provider="google_drive", reason="restricted"), wid="ws1"
        )
    assert out["driveUrl"].endswith("/workspace/ws1/media?source=drive")
    assert out["error"].count("one Drive folder") == 0


def test_blocked_url_says_not_to_retry_and_points_at_the_upload_ticket():
    """#3064: two AIs sent 18 non-public links in 7 minutes, one into the rate limit."""
    out = server._url_upload_failure_response(UrlUploadFailure("blocked_url"))
    assert out["code"] == "blocked_url"
    assert "Do not retry this address" in out["error"]
    assert server._LOCAL_FILE_HINT in out["error"]
