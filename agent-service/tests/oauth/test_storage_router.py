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
        that then recovered — AGENTS.md names retries as the log tier and warns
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
        monkeypatch.setattr(router, "rotate_refresh_token", lambda *a, **k: None)
        monkeypatch.setattr(router, "store_refresh_token", lambda *a, **k: None)
        monkeypatch.setattr(router, "get_client", lambda _cid: None)
        monkeypatch.setattr(router, "_is_user_disabled", lambda _uid: False)

        result = router._handle_refresh_token(
            TokenRequest(grant_type="refresh_token", refresh_token="rt")
        )

        assert result["token_type"] == "Bearer"
        assert captured == []


class TestDisabledUserCannotRefresh:
    """Disabling the Firebase user must be enough to cut an AI client off."""

    def _good_token(self, monkeypatch):
        revoked: list[str] = []
        stored: list[tuple] = []
        monkeypatch.setattr(
            router,
            "verify_refresh_token_detailed",
            lambda _token: storage.RefreshVerification(
                data={"user_id": "uid-1", "client_id": "mcp_abc", "scope": "read write"}
            ),
        )
        monkeypatch.setattr(router, "revoke_refresh_token", lambda t: revoked.append(t) or True)
        monkeypatch.setattr(router, "rotate_refresh_token", lambda *a, **k: None)
        monkeypatch.setattr(router, "store_refresh_token", lambda *a, **k: stored.append(a))
        monkeypatch.setattr(router, "get_client", lambda _cid: None)
        return revoked, stored

    def _user(self, monkeypatch, *, disabled=False, missing=False, broken=False):
        from firebase_admin import auth as firebase_auth

        def lookup(uid):
            if missing:
                raise firebase_auth.UserNotFoundError("gone")
            if broken:
                raise RuntimeError("auth down")
            return MagicMock(disabled=disabled)

        monkeypatch.setattr(router, "get_firebase_user", lookup)

    def test_disabled_user_is_refused_and_token_revoked(self, monkeypatch):
        revoked, stored = self._good_token(monkeypatch)
        self._user(monkeypatch, disabled=True)
        with pytest.raises(HTTPException) as exc:
            router._handle_refresh_token(TokenRequest(grant_type="refresh_token", refresh_token="rt"))
        assert exc.value.status_code == 400
        assert revoked == ["rt"]
        assert stored == []

    def test_deleted_user_is_refused(self, monkeypatch):
        self._good_token(monkeypatch)
        self._user(monkeypatch, missing=True)
        with pytest.raises(HTTPException):
            router._handle_refresh_token(TokenRequest(grant_type="refresh_token", refresh_token="rt"))

    def test_auth_outage_fails_open(self, monkeypatch):
        _, stored = self._good_token(monkeypatch)
        self._user(monkeypatch, broken=True)
        result = router._handle_refresh_token(TokenRequest(grant_type="refresh_token", refresh_token="rt"))
        assert result["token_type"] == "Bearer"
        assert len(stored) == 1


class _FakeRequest:
    """The two bits of `Request` that `/oauth/revoke` touches."""

    def __init__(self, body: dict, content_type: str = "application/json"):
        self.headers = {"content-type": content_type}
        self._body = body

    async def json(self):
        return self._body


class TestDeliberateDisconnectIsCounted:
    """`ai_client_reconnect_required` counts grants that broke. This counts the
    user who chose to remove us, which is the churn signal and, until now, only
    ever reached a log line.
    """

    def _capture_spy(self, monkeypatch):
        captured: list[dict] = []
        monkeypatch.setattr(
            router.analytics,
            "capture",
            lambda **kwargs: captured.append(kwargs),
        )
        return captured

    async def test_revoke_is_attributed_to_its_user(self, monkeypatch):
        captured = self._capture_spy(monkeypatch)
        monkeypatch.setattr(
            router,
            "revoke_refresh_token",
            lambda _token, **_kw: storage.RevokedGrant(
                user_id="uid-1", client_id="mcp_abc"
            ),
        )

        await router.oauth_revoke(_FakeRequest({"token": "rt"}))

        assert len(captured) == 1
        assert captured[0]["distinct_id"] == "uid-1"
        assert captured[0]["event"] == "ai_client_disconnected"
        assert captured[0]["properties"]["client_id"] == "mcp_abc"

    async def test_second_call_for_the_same_disconnect_counts_once(self, monkeypatch):
        """Claude.ai sends two /revoke calls per disconnect. The repeat finds a
        `revoked_at` already set, and is the same disconnect, not another one.
        """
        captured = self._capture_spy(monkeypatch)
        monkeypatch.setattr(
            router,
            "revoke_refresh_token",
            lambda _token, **_kw: storage.RevokedGrant(
                user_id="uid-1", client_id="mcp_abc", already_revoked=True
            ),
        )

        await router.oauth_revoke(_FakeRequest({"token": "rt"}))

        assert captured == []

    async def test_unknown_token_invents_nobody(self, monkeypatch):
        captured = self._capture_spy(monkeypatch)
        monkeypatch.setattr(router, "revoke_refresh_token", lambda _token, **_kw: None)

        await router.oauth_revoke(_FakeRequest({"token": "rt"}))

        assert captured == []

    async def test_access_token_hint_counts_nothing(self, monkeypatch):
        """The first of Claude.ai's two calls. Stateless JWT, nothing revoked."""
        captured = self._capture_spy(monkeypatch)
        monkeypatch.setattr(
            router,
            "revoke_refresh_token",
            lambda _token, **_kw: pytest.fail("access_token hint must not revoke"),
        )

        await router.oauth_revoke(
            _FakeRequest({"token": "at", "token_type_hint": "access_token"})
        )

        assert captured == []


class TestRevokeReturnsTheGrantOwner:
    """The router can only attribute a disconnect if storage hands back who owned
    the grant — the document is the only place that knows.
    """

    def _db(self, monkeypatch, token_doc):
        doc_ref = MagicMock()
        doc_ref.get.return_value = token_doc
        collection = MagicMock()
        collection.document.return_value = doc_ref
        db = MagicMock()
        db.collection.return_value = collection
        monkeypatch.setattr(storage, "get_db", lambda: db)
        return doc_ref

    def test_live_token_returns_its_owner(self, monkeypatch):
        doc = MagicMock()
        doc.exists = True
        doc.to_dict.return_value = {"user_id": "uid-1", "client_id": "mcp_abc"}
        doc_ref = self._db(monkeypatch, doc)

        grant = storage.revoke_refresh_token("rt")

        assert grant == storage.RevokedGrant(user_id="uid-1", client_id="mcp_abc")
        assert "revoked_at" in doc_ref.update.call_args[0][0]

    def test_already_revoked_says_so_and_writes_nothing(self, monkeypatch):
        doc = MagicMock()
        doc.exists = True
        doc.to_dict.return_value = {
            "user_id": "uid-1",
            "client_id": "mcp_abc",
            "revoked_at": datetime.now(timezone.utc),
        }
        doc_ref = self._db(monkeypatch, doc)

        grant = storage.revoke_refresh_token("rt")

        assert grant.already_revoked is True
        assert grant.user_id == "uid-1"
        doc_ref.update.assert_not_called()

    def test_missing_document_is_falsy(self, monkeypatch):
        doc = MagicMock()
        doc.exists = False
        self._db(monkeypatch, doc)

        assert storage.revoke_refresh_token("rt") is None


class TestCallbackExpiredCode:
    """The consent page dispatches on this exact refusal shape.

    A dead authorization code is the one `/oauth/callback` refusal with a
    recovery path: the page shows a restart screen and counts a product event
    instead of filing an `$exception`. It tells that branch apart by reading
    `detail["error"]`, so if this ever goes back to a bare string the page
    silently falls back to the generic failure and the user is told nothing
    useful again.
    """

    async def test_missing_auth_request_returns_machine_readable_error(self, monkeypatch):
        monkeypatch.setattr(router, "get_consent_request", lambda request_id: None)

        with pytest.raises(HTTPException) as excinfo:
            await router.oauth_callback(
                router.CallbackRequest(request="dead-request", action="approve"),
                authorization="Bearer irrelevant",
            )

        assert excinfo.value.status_code == 400
        assert excinfo.value.detail["error"] == "authorization_expired"
        assert excinfo.value.detail["error_description"]

    async def test_consent_request_read_uses_the_same_shape(self, monkeypatch):
        monkeypatch.setattr(router, "get_consent_request", lambda request_id: None)

        with pytest.raises(HTTPException) as excinfo:
            await router.oauth_consent_request(request="dead-request")

        assert excinfo.value.status_code == 400
        assert excinfo.value.detail["error"] == "authorization_expired"


class TestConsentRequestCarriesExpiry:
    """The consent page can only warn before the click if it knows the deadline.

    GET /oauth/consent-request hands it the `expires_at` the request was
    stored with. Without it the page falls back to learning on click, which is
    the error a user saw after leaving the tab open for fifteen minutes.
    """

    async def test_read_includes_the_stored_deadline(self, monkeypatch):
        deadline = datetime(2026, 9, 24, 12, 10, tzinfo=timezone.utc)
        monkeypatch.setattr(
            router,
            "get_consent_request",
            lambda request_id: {
                "client_id": "c1",
                "redirect_uri": "https://client.example/cb",
                "scope": "read write",
                "expires_at": deadline,
            },
        )
        monkeypatch.setattr(router, "get_client", lambda cid: {"client_name": "example-client"})

        info = await router.oauth_consent_request(request="r1")

        assert info["expires_at"] == int(deadline.timestamp())


class TestCursorCloudConsentName:
    """Grok Bot signs in through Cursor's cloud-agent callback and registers as
    "Cursor"; the consent screen names both instead of saying only "Cursor"."""

    def test_cloud_callback_names_grok_bot_or_cursor(self):
        assert (
            router._consent_client_name("Cursor", router.CURSOR_CLOUD_REDIRECT_URI)
            == router.CURSOR_CLOUD_CLIENT_NAME
        )

    def test_desktop_cursor_keeps_its_name(self):
        assert router._consent_client_name("Cursor", "cursor://anysphere.cursor-mcp/oauth/callback") == "Cursor"

    def test_other_client_on_that_callback_keeps_its_name(self):
        assert router._consent_client_name("Claude", router.CURSOR_CLOUD_REDIRECT_URI) == "Claude"

    def test_missing_name_falls_back(self):
        assert router._consent_client_name(None, "https://example.com/cb") == "Unknown App"


class TestMalformedAuthCode:
    """A code Firestore cannot use as a document id is a refused grant, not a 500."""

    @pytest.mark.parametrize("code", ["", "a/b", "/", "x/y/z"])
    def test_lookup_refuses_without_touching_firestore(self, code, monkeypatch):
        db = MagicMock()
        monkeypatch.setattr(storage, "get_db", lambda: db)
        assert storage.get_auth_request(code) is None
        assert storage.consume_auth_request(code) is None
        assert storage.get_consent_request(code) is None
        assert storage.issue_code_for_request(code, "uid") is None
        storage.delete_consent_request(code)
        db.collection.assert_not_called()


class TestPerplexityCallbackRegisters:
    """Perplexity's help center gives one fixed OAuth callback for custom
    connectors, plus its Enterprise-subdomain twin (read 2026-10-24,
    perplexity.ai/help-center/en/articles/13915507). Registration must take
    both, and /authorize must accept the one registered."""

    CALLBACKS = [
        "https://www.perplexity.ai/rest/connections/oauth_callback",
        "https://enterprise.perplexity.ai/rest/connections/oauth_callback",
    ]

    async def test_register_accepts_perplexity_callbacks(self, monkeypatch):
        captured = {}

        def fake_create_client(client_name, redirect_uris, logo_uri=None):
            captured["redirect_uris"] = redirect_uris
            return {"client_id": "c1", "client_name": client_name, "redirect_uris": redirect_uris}

        monkeypatch.setattr(router, "create_client", fake_create_client)

        client = await router.oauth_register(
            router.RegisterRequest(client_name="Perplexity", redirect_uris=self.CALLBACKS)
        )

        assert captured["redirect_uris"] == self.CALLBACKS
        assert client["redirect_uris"] == self.CALLBACKS
        assert client["token_endpoint_auth_method"] == "none"

    async def test_authorize_accepts_the_registered_callback(self, monkeypatch):
        monkeypatch.setattr(
            router,
            "get_client",
            lambda cid: {"redirect_uris": self.CALLBACKS, "client_name": "Perplexity"},
        )
        monkeypatch.setattr(
            router, "create_auth_request", lambda **kwargs: datetime(2026, 10, 24, tzinfo=timezone.utc)
        )

        response = await router.oauth_authorize(
            client_id="c1",
            redirect_uri=self.CALLBACKS[0],
            code_challenge="x" * 43,
        )

        assert response.status_code in (302, 307)
