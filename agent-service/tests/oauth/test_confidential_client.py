"""Confidential OAuth clients (a partner app): the secret is checked, public clients are untouched."""

from __future__ import annotations

import base64

import pytest

from app.oauth import router, storage
from app.oauth.router import OAuthTokenError, _authenticate_client, _basic_credentials

SECRET = "s3cret/with+chars"
CLIENTS = {
    "partner-app": {"client_id": "partner-app", "client_secret_hash": storage._hash(SECRET)},
    "mcp_public": {"client_id": "mcp_public"},
}


@pytest.fixture(autouse=True)
def _clients(monkeypatch):
    monkeypatch.setattr(router, "get_client", lambda cid: CLIENTS.get(cid))


class _Req:
    def __init__(self, authorization: str | None):
        self.headers = {"authorization": authorization} if authorization else {}


def _basic(user: str, pw: str) -> str:
    return "Basic " + base64.b64encode(f"{user}:{pw}".encode()).decode()


def test_basic_header_is_parsed_and_unquoted():
    req = _Req(_basic("partner-app", "s3cret%2Fwith%2Bchars"))
    assert _basic_credentials(req) == ("partner-app", SECRET)


@pytest.mark.parametrize("header", [None, "Bearer abc", "Basic !!!", "Basic " + base64.b64encode(b"nocolon").decode()])
def test_unusable_basic_header_is_absent(header):
    assert _basic_credentials(_Req(header)) == (None, None)


def test_confidential_client_with_right_secret_passes():
    _authenticate_client("partner-app", SECRET)


@pytest.mark.parametrize("secret", [None, "", "wrong"])
def test_confidential_client_without_right_secret_is_refused(secret):
    with pytest.raises(OAuthTokenError) as exc:
        _authenticate_client("partner-app", secret)
    assert exc.value.error == "invalid_client"
    assert exc.value.status_code == 401


@pytest.mark.parametrize("secret", [None, "anything"])
def test_public_and_unknown_clients_are_not_checked(secret):
    _authenticate_client("mcp_public", secret)
    _authenticate_client("unknown", secret)
    _authenticate_client(None, secret)


def test_verify_client_secret_needs_a_stored_hash():
    assert storage.verify_client_secret(CLIENTS["partner-app"], SECRET)
    assert not storage.verify_client_secret(CLIENTS["mcp_public"], SECRET)
