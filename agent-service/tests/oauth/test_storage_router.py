"""Unit tests for OAuth token hashing, expiry coercion and logo sanitization."""

from __future__ import annotations

import hashlib
import logging
from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException
from google.api_core.exceptions import InvalidArgument, RetryError

from app.oauth import router, storage
from app.oauth.router import TokenRequest


class TestHash:
    def test_matches_sha256_hexdigest(self):
        assert storage._hash("abc") == hashlib.sha256(b"abc").hexdigest()

    def test_deterministic_and_distinct(self):
        assert storage._hash("token-a") == storage._hash("token-a")
        assert storage._hash("token-a") != storage._hash("token-b")

    def test_hex_length_is_64(self):
        assert len(storage._hash("anything")) == 64


class TestSanitizeLogoUri:
    def test_https_passes_through(self):
        url = "https://cdn.example.com/logo.png"
        assert router._sanitize_logo_uri(url) == url

    @pytest.mark.parametrize(
        "uri",
        [
            "http://example.com/logo.png",
            "data:image/png;base64,AAAA",
            "javascript:alert(1)",
            "ftp://example.com/logo.png",
            "https://",  # scheme ok but no netloc
        ],
    )
    def test_non_https_or_no_host_rejected(self, uri):
        assert router._sanitize_logo_uri(uri) is None

    def test_none_and_empty(self):
        assert router._sanitize_logo_uri(None) is None
        assert router._sanitize_logo_uri("") is None


class TestAsDatetime:
    """Expiries moved from ISO strings to real Firestore Timestamps so that a
    native TTL policy can act on them — TTL silently ignores string fields.
    Documents written before that change still carry strings, so reads must
    handle both until the TTL sweeps the last of them.
    """

    def test_naive_iso_string_is_treated_as_utc(self):
        got = storage._as_datetime("2026-07-08T15:00:24.699146")
        assert got == datetime(2026, 7, 8, 15, 0, 24, 699146, tzinfo=timezone.utc)
        assert got.tzinfo is not None

    def test_tz_aware_iso_string_keeps_its_offset(self):
        got = storage._as_datetime("2026-07-08T15:00:24+00:00")
        assert got == datetime(2026, 7, 8, 15, 0, 24, tzinfo=timezone.utc)

    def test_aware_datetime_passes_through(self):
        dt = datetime(2026, 7, 8, 15, 0, 24, tzinfo=timezone.utc)
        assert storage._as_datetime(dt) is dt

    def test_naive_datetime_is_assumed_utc(self):
        got = storage._as_datetime(datetime(2026, 7, 8, 15, 0, 24))
        assert got.tzinfo is timezone.utc

    def test_both_shapes_compare_against_now_identically(self):
        """The comparison in verify_refresh_token must not blow up on either."""
        now = datetime.now(timezone.utc)
        as_str = storage._as_datetime(now.isoformat())
        as_dt = storage._as_datetime(now)
        assert (now > as_str) == (now > as_dt)


class TestGetDocWithRetry:
    """A transient Firestore fault on the token path must become a retryable
    503, not a raw 500 that reads as a hard auth failure.
    """

    @pytest.fixture(autouse=True)
    def _clear_fault_latch(self):
        """The sustained-fault latch is module state; reset it around each test."""
        storage._read_fault_reported = False
        yield
        storage._read_fault_reported = False

    def test_returns_doc_on_first_success(self):
        doc = MagicMock()
        doc_ref = MagicMock()
        doc_ref.get.return_value = doc
        assert storage._get_doc_with_retry(doc_ref) is doc
        assert doc_ref.get.call_count == 1

    def test_retries_once_then_succeeds(self, monkeypatch):
        monkeypatch.setattr(storage.time, "sleep", lambda _s: None)
        doc = MagicMock()
        doc_ref = MagicMock()
        doc_ref.get.side_effect = [InvalidArgument("Invalid database id"), doc]
        assert storage._get_doc_with_retry(doc_ref) is doc
        assert doc_ref.get.call_count == 2

    def test_raises_storage_unavailable_after_exhausting_attempts(self, monkeypatch):
        monkeypatch.setattr(storage.time, "sleep", lambda _s: None)
        doc_ref = MagicMock()
        doc_ref.get.side_effect = InvalidArgument("Invalid database id")
        with pytest.raises(storage.StorageUnavailable):
            storage._get_doc_with_retry(doc_ref)
        assert doc_ref.get.call_count == storage._READ_RETRY_ATTEMPTS

    def test_recovered_retry_does_not_carry_exc_info(self, monkeypatch, caplog):
        """A retry that succeeds is the log tier, not the $exception tier.

        `app/analytics/errors.py` turns any `app.*` record carrying `exc_info`
        into an `$exception` with frames. Logging the first failed attempt with
        `logger.exception` would therefore file one for every transient fault
        that then recovered — CLAUDE.md names retries as the log tier and warns
        that reporting in the generous direction costs review time and PRs.
        """
        monkeypatch.setattr(storage.time, "sleep", lambda _s: None)
        doc = MagicMock()
        doc_ref = MagicMock()
        doc_ref.get.side_effect = [InvalidArgument("Invalid database id"), doc]

        with caplog.at_level(logging.WARNING, logger=storage.logger.name):
            assert storage._get_doc_with_retry(doc_ref) is doc

        assert caplog.records, "the recovered attempt should still be logged"
        assert all(r.exc_info is None for r in caplog.records)

    def test_final_failure_does_carry_exc_info(self, monkeypatch, caplog):
        """Giving up is the $exception tier: the caller's request fails and our
        code cannot explain why, so the record must carry frames."""
        monkeypatch.setattr(storage.time, "sleep", lambda _s: None)
        doc_ref = MagicMock()
        doc_ref.get.side_effect = InvalidArgument("Invalid database id")

        with caplog.at_level(logging.WARNING, logger=storage.logger.name):
            with pytest.raises(storage.StorageUnavailable):
                storage._get_doc_with_retry(doc_ref)

        assert any(r.exc_info is not None for r in caplog.records)

    def test_invalid_argument_resets_db_singleton(self, monkeypatch):
        """INVALID_ARGUMENT poisons the process-wide client, so the next request
        must build a clean one."""
        monkeypatch.setattr(storage.time, "sleep", lambda _s: None)
        calls = []
        monkeypatch.setattr(storage, "reset_db", lambda: calls.append(1))
        doc_ref = MagicMock()
        doc_ref.get.side_effect = InvalidArgument("Invalid database id")
        with pytest.raises(storage.StorageUnavailable):
            storage._get_doc_with_retry(doc_ref)
        assert calls, "reset_db must be called on INVALID_ARGUMENT"

    def test_other_fault_does_not_reset_db_singleton(self, monkeypatch):
        """A plain backend blip is not poisoned routing; leave the client be."""
        monkeypatch.setattr(storage.time, "sleep", lambda _s: None)
        calls = []
        monkeypatch.setattr(storage, "reset_db", lambda: calls.append(1))
        doc_ref = MagicMock()
        doc_ref.get.side_effect = RetryError("deadline", None)
        with pytest.raises(storage.StorageUnavailable):
            storage._get_doc_with_retry(doc_ref)
        assert not calls

    def test_sustained_fault_files_one_exception(self, monkeypatch, caplog):
        """Every request in a storm fails, but only the first carries frames."""
        monkeypatch.setattr(storage.time, "sleep", lambda _s: None)
        monkeypatch.setattr(storage, "reset_db", lambda: None)

        with caplog.at_level(logging.WARNING, logger=storage.logger.name):
            for _ in range(5):
                doc_ref = MagicMock()
                doc_ref.get.side_effect = InvalidArgument("Invalid database id")
                with pytest.raises(storage.StorageUnavailable):
                    storage._get_doc_with_retry(doc_ref)

        assert len([r for r in caplog.records if r.exc_info is not None]) == 1

    def test_fault_after_recovery_reports_again(self, monkeypatch, caplog):
        """A clean read clears the latch, so a later fault files a fresh issue."""
        monkeypatch.setattr(storage.time, "sleep", lambda _s: None)
        monkeypatch.setattr(storage, "reset_db", lambda: None)

        def _fail():
            doc_ref = MagicMock()
            doc_ref.get.side_effect = InvalidArgument("Invalid database id")
            with pytest.raises(storage.StorageUnavailable):
                storage._get_doc_with_retry(doc_ref)

        def _succeed():
            doc_ref = MagicMock()
            doc_ref.get.return_value = MagicMock()
            storage._get_doc_with_retry(doc_ref)

        with caplog.at_level(logging.WARNING, logger=storage.logger.name):
            _fail()
            _succeed()
            caplog.clear()
            _fail()

        assert any(r.exc_info is not None for r in caplog.records)


class TestRefreshTokenBackendFault:
    def test_backend_fault_maps_to_503(self, monkeypatch):
        def _raise(_token):
            raise storage.StorageUnavailable("boom")

        monkeypatch.setattr(router, "verify_refresh_token_detailed", _raise)
        with pytest.raises(HTTPException) as exc:
            router._handle_refresh_token(
                TokenRequest(grant_type="refresh_token", refresh_token="rt")
            )
        assert exc.value.status_code == 503

    def test_unknown_token_still_maps_to_400(self, monkeypatch):
        monkeypatch.setattr(
            router,
            "verify_refresh_token_detailed",
            lambda _token: storage.RefreshVerification(data=None, reason="unknown_token"),
        )
        with pytest.raises(HTTPException) as exc:
            router._handle_refresh_token(
                TokenRequest(grant_type="refresh_token", refresh_token="rt")
            )
        assert exc.value.status_code == 400


class TestRefreshRejectionIsCounted:
    """A rejected refresh is where a connected AI silently disconnects.

    The client's only move is to push the user back through consent, where
    `ai_client_connected` fires again and looks exactly like a voluntary
    reconnect. Without this event the two are indistinguishable.
    """

    def _capture_spy(self, monkeypatch):
        captured: list[dict] = []
        monkeypatch.setattr(
            router.analytics,
            "capture",
            lambda **kwargs: captured.append(kwargs),
        )
        return captured

    def test_expired_grant_is_attributed_to_its_user(self, monkeypatch):
        captured = self._capture_spy(monkeypatch)
        monkeypatch.setattr(
            router,
            "verify_refresh_token_detailed",
            lambda _token: storage.RefreshVerification(
                data=None, reason="expired", user_id="uid-1", client_id="mcp_abc"
            ),
        )
        with pytest.raises(HTTPException):
            router._handle_refresh_token(
                TokenRequest(grant_type="refresh_token", refresh_token="rt")
            )

        assert len(captured) == 1
        assert captured[0]["distinct_id"] == "uid-1"
        assert captured[0]["event"] == "ai_client_reconnect_required"
        assert captured[0]["properties"]["reason"] == "expired"
        assert captured[0]["properties"]["client_id"] == "mcp_abc"

    def test_unknown_token_invents_nobody(self, monkeypatch):
        """No document means no owner. Attributing it would fabricate a person."""
        captured = self._capture_spy(monkeypatch)
        monkeypatch.setattr(
            router,
            "verify_refresh_token_detailed",
            lambda _token: storage.RefreshVerification(data=None, reason="unknown_token"),
        )
        with pytest.raises(HTTPException):
            router._handle_refresh_token(
                TokenRequest(grant_type="refresh_token", refresh_token="rt")
            )

        assert captured == []

    def test_a_good_refresh_counts_nothing(self, monkeypatch):
        captured = self._capture_spy(monkeypatch)
        monkeypatch.setattr(
            router,
            "verify_refresh_token_detailed",
            lambda _token: storage.RefreshVerification(
                data={"user_id": "uid-1", "client_id": "mcp_abc", "scope": "read write"}
            ),
        )
        monkeypatch.setattr(router, "revoke_refresh_token", lambda _token: True)
        monkeypatch.setattr(router, "store_refresh_token", lambda *a, **k: None)

        result = router._handle_refresh_token(
            TokenRequest(grant_type="refresh_token", refresh_token="rt")
        )

        assert result["token_type"] == "Bearer"
        assert captured == []
