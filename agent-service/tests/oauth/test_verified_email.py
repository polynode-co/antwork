"""An unverified email never authenticates the OAuth consent callback.

Firebase accepts email+password sign-ups through its REST API, unverified, which the web UI cannot produce; such an account must not be able to connect an MCP client.
"""

import pytest

from app.firestore import client


@pytest.fixture(autouse=True)
def _no_app(monkeypatch):
    monkeypatch.setattr(client, "_ensure_app", lambda: None)


def test_verified_token_passes(monkeypatch):
    monkeypatch.setattr(
        client.firebase_auth, "verify_id_token", lambda token, app=None, check_revoked=False: {"uid": "u1", "email_verified": True}
    )
    assert client.verify_firebase_id_token("t")["uid"] == "u1"


@pytest.mark.parametrize("claims", [{"uid": "u2", "email_verified": False}, {"uid": "u3"}])
def test_unverified_token_is_refused(monkeypatch, claims):
    monkeypatch.setattr(client.firebase_auth, "verify_id_token", lambda token, app=None, check_revoked=False: claims)
    with pytest.raises(ValueError):
        client.verify_firebase_id_token("t")


def test_a_revoked_session_is_refused(monkeypatch):
    """After "Sign out everywhere" an ID token still verifies on its signature;
    the consent callback asks Firebase whether its session was revoked."""
    asked = {}

    def verify(token, app=None, check_revoked=False):
        asked["check_revoked"] = check_revoked
        raise client.firebase_auth.RevokedIdTokenError("revoked")

    monkeypatch.setattr(client.firebase_auth, "verify_id_token", verify)
    with pytest.raises(client.firebase_auth.RevokedIdTokenError):
        client.verify_firebase_id_token("t")
    assert asked["check_revoked"] is True
