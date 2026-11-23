"""Unit tests for ensure_user_profile — email backfill from Firebase Auth
(get_db and get_firebase_user mocked)."""

from __future__ import annotations

from unittest.mock import MagicMock

from firebase_admin import auth as firebase_auth

from app.firestore import users


def _mock_db(exists: bool, data: dict | None):
    """Return (mock_db, doc_ref) where users/<uid>.get() yields a snapshot."""
    mock_db = MagicMock()
    snap = MagicMock()
    snap.exists = exists
    snap.to_dict.return_value = data
    doc_ref = mock_db.collection.return_value.document.return_value
    doc_ref.get.return_value = snap
    return mock_db, doc_ref


def _auth_user(uid="u1", email="a@b.com", display_name="Ann", created_ms=1_700_000_000_000):
    user = MagicMock()
    user.uid = uid
    user.email = email
    user.display_name = display_name
    user.photo_url = None
    user.user_metadata.creation_timestamp = created_ms
    return user


class TestEnsureUserProfile:
    def test_noop_when_email_present(self, monkeypatch):
        mock_db, doc_ref = _mock_db(True, {"email": "x@y.com"})
        monkeypatch.setattr(users, "get_db", lambda: mock_db)
        lookup = MagicMock()
        monkeypatch.setattr(users, "get_firebase_user", lookup)

        assert users.ensure_user_profile("u1") == "has_email"
        lookup.assert_not_called()  # no Auth call when doc already has email
        doc_ref.set.assert_not_called()

    def test_backfills_skeleton_from_auth(self, monkeypatch):
        mock_db, doc_ref = _mock_db(True, {"defaultWorkspaceId": "w1"})
        monkeypatch.setattr(users, "get_db", lambda: mock_db)
        monkeypatch.setattr(users, "get_firebase_user", lambda uid: _auth_user(uid=uid))

        assert users.ensure_user_profile("u1") == "backfilled"
        doc_ref.set.assert_called_once()
        (written,), kwargs = doc_ref.set.call_args
        assert written["email"] == "a@b.com"
        assert written["displayName"] == "Ann"
        assert "createdAt" in written
        assert kwargs["merge"] is True

    def test_backfills_when_doc_absent(self, monkeypatch):
        mock_db, doc_ref = _mock_db(False, None)
        monkeypatch.setattr(users, "get_db", lambda: mock_db)
        monkeypatch.setattr(users, "get_firebase_user", lambda uid: _auth_user(uid=uid))

        assert users.ensure_user_profile("u1") == "backfilled"
        doc_ref.set.assert_called_once()

    def test_auth_user_without_email(self, monkeypatch):
        mock_db, doc_ref = _mock_db(True, {})
        monkeypatch.setattr(users, "get_db", lambda: mock_db)
        monkeypatch.setattr(users, "get_firebase_user", lambda uid: _auth_user(uid=uid, email=None))

        assert users.ensure_user_profile("u1") == "auth_no_email"
        doc_ref.set.assert_not_called()

    def test_no_auth_user(self, monkeypatch):
        mock_db, doc_ref = _mock_db(True, {})
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        def _raise(uid):
            raise firebase_auth.UserNotFoundError("nope")

        monkeypatch.setattr(users, "get_firebase_user", _raise)

        assert users.ensure_user_profile("u1") == "no_auth_user"
        doc_ref.set.assert_not_called()

    def test_never_raises_on_db_error(self, monkeypatch):
        def _boom():
            raise RuntimeError("firestore down")

        monkeypatch.setattr(users, "get_db", _boom)
        # Sits on the hot token-exchange path — must swallow and report "error".
        assert users.ensure_user_profile("u1") == "error"


def _provider(provider_id: str):
    p = MagicMock()
    p.provider_id = provider_id
    return p


class TestNormalizeAuthMethod:
    """Mirrors `test/unit/signup-capture.test.ts` on the web side.

    The two halves emit the same `sign_up` event into the same PostHog project,
    so a `method` label that drifts between them splits the funnel instead of
    failing loudly.
    """

    def test_maps_provider_ids_to_the_funnel_vocabulary(self):
        assert users.normalize_auth_method("google.com") == "google"
        assert users.normalize_auth_method("github.com") == "github"

    def test_reports_the_magic_link_as_email(self):
        # Firebase attaches the `password` provider to an email-link sign-in,
        # and email/password itself was removed in the passwordless pivot.
        assert users.normalize_auth_method("password") == "email"
        assert users.normalize_auth_method("emailLink") == "email"

    def test_never_returns_an_empty_method(self):
        # An unlabelled row in a method breakdown reads as a bug.
        assert users.normalize_auth_method(None) == "unknown"
        assert users.normalize_auth_method("") == "unknown"

    def test_passes_an_unknown_provider_through(self):
        assert users.normalize_auth_method("apple.com") == "apple.com"

    def test_auth_method_for_reads_the_first_provider(self):
        user = MagicMock()
        user.provider_data = [_provider("google.com")]
        assert users.auth_method_for(user) == ("google", "google.com")

    def test_auth_method_for_tolerates_no_providers(self):
        user = MagicMock()
        user.provider_data = []
        assert users.auth_method_for(user) == ("unknown", "unknown")


class TestClaimSignupEvent:
    """`sign_up` is the denominator of every funnel, and it has two emitters.

    `users/{uid}.signupEventCapturedAt` is the only thing stopping a web signup
    and an MCP-first signup from both counting the same account.
    """

    def _db_with(self, exists: bool, data: dict | None):
        mock_db = MagicMock()
        snap = MagicMock()
        snap.exists = exists
        snap.to_dict.return_value = data
        doc_ref = mock_db.collection.return_value.document.return_value
        doc_ref.get.return_value = snap
        # `@firestore.transactional` calls the wrapped function with the
        # transaction; the real begin/commit round-trip is not under test here.
        mock_db.transaction.return_value = MagicMock()
        return mock_db, doc_ref

    def test_returns_profile_and_latches_on_first_claim(self, monkeypatch):
        mock_db, doc_ref = self._db_with(
            True,
            {
                "email": "a@b.com",
                "displayName": "Ann",
            },
        )
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        claim = users.claim_signup_event("u1")

        assert claim is not None
        assert claim["email"] == "a@b.com"
        assert claim["displayName"] == "Ann"

    def test_returns_none_when_already_captured(self, monkeypatch):
        # The web half got there first. Firing again would double the funnel's
        # first step for this account.
        mock_db, _ = self._db_with(
            True, {"email": "a@b.com", "signupEventCapturedAt": "2026-08-19T00:00:00Z"}
        )
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        assert users.claim_signup_event("u1") is None

    def test_returns_none_when_document_missing(self, monkeypatch):
        mock_db, _ = self._db_with(False, None)
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        assert users.claim_signup_event("u1") is None

    def test_never_raises(self, monkeypatch):
        # Sits on the OAuth token-exchange path. Losing one analytics event is a
        # far better trade than failing token issuance.
        def boom():
            raise RuntimeError("firestore down")

        monkeypatch.setattr(users, "get_db", boom)
        assert users.claim_signup_event("u1") is None

    def test_claims_no_acquisition_fields(self, monkeypatch):
        # Acquisition is PostHog's now. Even a document that still carries a
        # legacy `attribution` map must not feed it back into the event.
        mock_db, _ = self._db_with(
            True, {"email": "a@b.com", "attribution": {"first": {"channel": "referral"}}}
        )
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        claim = users.claim_signup_event("u1")
        assert claim is not None
        assert "attribution" not in claim

    def test_writes_the_acquisition_with_the_claim(self, monkeypatch):
        # The account's channel (#3289) lands in the same write as the latch.
        mock_db, _ = self._db_with(True, {"email": "a@b.com"})
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        acquisition = {"source": "chatgpt", "medium": "ai_client", "locale": "en"}
        assert users.claim_signup_event("u1", acquisition) is not None

        tx = mock_db.transaction.return_value
        (_, updates), _ = tx.update.call_args
        assert updates["acquisition"]["source"] == "chatgpt"
        assert updates["acquisition"]["medium"] == "ai_client"
        assert "captured_at" in updates["acquisition"]

    def test_never_overwrites_an_existing_acquisition(self, monkeypatch):
        mock_db, _ = self._db_with(True, {"email": "a@b.com", "acquisition": {"source": "google.com"}})
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        users.claim_signup_event("u1", {"source": "claude", "medium": "ai_client", "locale": "en"})

        (_, updates), _ = mock_db.transaction.return_value.update.call_args
        assert "acquisition" not in updates


class TestGetUserIdentity:
    """The person properties an MCP-only user would otherwise never get.

    The browser is normally what puts an email on the PostHog person
    (`auth-context.tsx` -> identify). A user who connects an AI client and never
    loads the web app had a person record keyed by a bare Firebase UID, so these
    values are read server-side at token exchange instead.
    """

    def test_returns_email_and_name(self, monkeypatch):
        mock_db, _ = _mock_db(True, {"email": "a@b.com", "displayName": "Ann"})
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        assert users.get_user_identity("u1") == {"email": "a@b.com", "name": "Ann"}

    def test_omits_blank_values(self, monkeypatch):
        # An empty string sent as `$set` would blank a good value the browser
        # had already put on the person, which is worse than sending nothing.
        mock_db, _ = _mock_db(True, {"email": "a@b.com", "displayName": ""})
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        assert users.get_user_identity("u1") == {"email": "a@b.com"}

    def test_missing_doc_yields_nothing(self, monkeypatch):
        mock_db, _ = _mock_db(False, None)
        monkeypatch.setattr(users, "get_db", lambda: mock_db)

        assert users.get_user_identity("u1") == {}

    def test_never_raises(self, monkeypatch):
        # Sits on the OAuth token-exchange path: a Firestore blip must cost an
        # analytics label, never the user's connection.
        def boom():
            raise RuntimeError("firestore down")

        monkeypatch.setattr(users, "get_db", boom)

        assert users.get_user_identity("u1") == {}
