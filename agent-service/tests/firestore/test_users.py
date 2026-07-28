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
