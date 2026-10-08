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
        client.firebase_auth, "verify_id_token", lambda token, app=None: {"uid": "u1", "email_verified": True}
    )
    assert client.verify_firebase_id_token("t")["uid"] == "u1"


@pytest.mark.parametrize("claims", [{"uid": "u2", "email_verified": False}, {"uid": "u3"}])
def test_unverified_token_is_refused(monkeypatch, claims):
    monkeypatch.setattr(client.firebase_auth, "verify_id_token", lambda token, app=None: claims)
    with pytest.raises(ValueError):
        client.verify_firebase_id_token("t")
