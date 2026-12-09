"""The OAuth branch: a consent request answered by a self-hosted instance.

Connect checks the instance, seals the key and mints a code bound to the
connection; the token exchange skips everything an Antwork account needs; a
refresh is refused once the connection is gone; revoking the grant, or the
consent page's disconnect, deletes the stored key.
"""

from __future__ import annotations

import base64
import hashlib
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi import HTTPException

from app.mcp.auth import verify_oauth_token
from app.oauth import router as oauth_router
from app.oauth import storage
from app.oauth.router import TokenRequest
from app.relay import connections
from app.relay import router as relay_router
from app.relay.router import ConnectRequest, DisconnectRequest

from .conftest import API_KEY, ENDPOINT

REDIRECT = "https://claude.ai/api/mcp/auth_callback"
VERIFIER = "v" * 64
CHALLENGE = base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).rstrip(b"=").decode()


@pytest.fixture
def consent(db):
    """A live consent request, as /oauth/authorize leaves one."""
    storage.create_auth_request(
        request_id="req-1",
        client_id="client-1",
        scope="read write publish media",
        code_challenge=CHALLENGE,
        code_challenge_method="S256",
        redirect_uri=REDIRECT,
        state="st",
        locale="en",
    )
    db.docs(storage.CLIENTS_COLLECTION)["client-1"] = {"client_name": "Claude", "redirect_uris": [REDIRECT]}
    return "req-1"


@pytest.fixture
def untouched_account_paths(monkeypatch):
    """Anything only an Antwork account needs must not run for a connection."""

    def boom(*_a, **_kw):
        raise AssertionError("an account-only path ran for a self-hosted connection")

    for name in ("ensure_user_profile", "ensure_default_workspace", "claim_signup_event", "get_user_identity"):
        monkeypatch.setattr(oauth_router, name, boom)


async def _connect(consent_id: str, **over) -> dict:
    body = {"request": consent_id, "instance_url": "https://antwork.example.org", "api_key": API_KEY, **over}
    return await relay_router.connect_self_hosted(ConnectRequest(**body))


def _code_from(answer: dict) -> str:
    query = parse_qs(urlsplit(answer["redirect_uri"]).query)
    assert answer["redirect_uri"].startswith(REDIRECT)
    assert query["state"] == ["st"]
    return query["code"][0]


async def _exchange(code: str) -> dict:
    return oauth_router._handle_authorization_code(
        TokenRequest(grant_type="authorization_code", code=code, code_verifier=VERIFIER, client_id="client-1")
    )


class TestConnect:
    async def test_connect_stores_a_sealed_key_and_binds_the_code_to_the_connection(
        self, db, consent, remote, events, untouched_account_paths
    ):
        code = _code_from(await _connect(consent))

        [(connection_id, doc)] = db.docs(connections.COLLECTION).items()
        assert doc["instanceUrl"] == ENDPOINT
        assert API_KEY not in str(doc)
        assert doc["keyId"] == "0123456789abcdef"
        assert doc["instanceVersion"] == "1.0.4"

        tokens = await _exchange(code)
        verified = verify_oauth_token(tokens["access_token"])
        assert verified["userId"] == f"selfhosted:{connection_id}"
        assert [e[1] for e in events] == ["self_hosted_relay_connected"]
        assert events[0][0] == f"selfhosted:{connection_id}"
        assert "antwork.example.org" not in str(events)

    async def test_a_refused_instance_stores_nothing_and_issues_no_code(self, db, consent, remote, events):
        remote.handler = lambda request: httpx.Response(401)
        with pytest.raises(HTTPException) as err:
            await _connect(consent)
        assert err.value.status_code == 400
        assert err.value.detail["error"] == "key_rejected"
        assert "#connect-your-instance" in err.value.detail["docs_url"]
        assert db.docs(connections.COLLECTION) == {}
        assert storage.get_consent_request(consent) is not None
        assert events == [("selfhosted:connect", "self_hosted_relay_error", {"stage": "connect", "reason": "key_rejected"})]

    @pytest.mark.parametrize(
        "over, reason",
        [
            ({"api_key": "not-a-key"}, "invalid_key"),
            ({"api_key": "ak_short"}, "invalid_key"),
            ({"instance_url": "http://antwork.example.org"}, "invalid_url"),
            ({"instance_url": "https://169.254.169.254"}, "blocked_host"),
        ],
    )
    async def test_bad_input_is_refused_before_anything_is_stored(self, db, consent, remote, events, over, reason):
        with pytest.raises(HTTPException) as err:
            await _connect(consent, **over)
        assert err.value.detail["error"] == reason
        assert db.docs(connections.COLLECTION) == {}
        assert remote.requests == []

    async def test_an_expired_request_is_refused(self, db, remote, events):
        with pytest.raises(HTTPException) as err:
            await _connect("no-such-request")
        assert err.value.detail["error"] == "authorization_expired"
        assert remote.requests == []

    async def test_nothing_to_seal_with_is_a_503_and_no_code(self, db, consent, remote, events, monkeypatch):
        monkeypatch.delenv("DATA_ENCRYPTION_KEYS", raising=False)
        monkeypatch.setenv("MCP_CONNECT_SECRET", "")
        with pytest.raises(HTTPException) as err:
            await _connect(consent)
        assert err.value.status_code == 503
        assert db.docs(connections.COLLECTION) == {}


class TestGrant:
    async def test_a_refresh_works_while_the_connection_exists(self, db, consent, remote, events, untouched_account_paths):
        tokens = await _exchange(_code_from(await _connect(consent)))
        refreshed = oauth_router._handle_refresh_token(
            TokenRequest(grant_type="refresh_token", refresh_token=tokens["refresh_token"])
        )
        assert verify_oauth_token(refreshed["access_token"])["userId"].startswith("selfhosted:")

    async def test_a_refresh_is_refused_once_the_connection_is_gone(self, db, consent, remote, events, untouched_account_paths):
        tokens = await _exchange(_code_from(await _connect(consent)))
        [connection_id] = db.docs(connections.COLLECTION)
        connections.delete_connection(connection_id)
        with pytest.raises(oauth_router.OAuthTokenError) as err:
            oauth_router._handle_refresh_token(
                TokenRequest(grant_type="refresh_token", refresh_token=tokens["refresh_token"])
            )
        assert err.value.error == "invalid_grant"

    async def test_revoking_the_grant_deletes_the_stored_key(self, db, consent, remote, events, untouched_account_paths):
        tokens = await _exchange(_code_from(await _connect(consent)))

        class _Revoke:
            headers = {"content-type": "application/json"}

            async def json(self):
                return {"token": tokens["refresh_token"]}

        await oauth_router.oauth_revoke(_Revoke())
        assert db.docs(connections.COLLECTION) == {}
        assert events[-1][1] == "self_hosted_relay_disconnected"
        assert events[-1][2]["via"] == "oauth_revoke"


class TestDisconnect:
    async def test_the_key_and_url_delete_that_instances_connections_only(self, db, consent, remote, events):
        await _connect(consent)
        other = connections.create_connection("https://other.example.org/mcp", API_KEY, "1.0.4")
        answer = await relay_router.disconnect_self_hosted(
            DisconnectRequest(instance_url="https://antwork.example.org/mcp/", api_key=API_KEY)
        )
        assert answer == {"deleted": 1}
        assert list(db.docs(connections.COLLECTION)) == [other]
        assert events[-1][1] == "self_hosted_relay_disconnected"

    @pytest.mark.parametrize(
        "other_key",
        [
            "ak_fedcba9876543210_" + "B" * 43,
            # Same public half, another secret: found as a candidate, refused on compare.
            "ak_0123456789abcdef_" + "B" * 43,
        ],
    )
    async def test_another_key_deletes_nothing(self, db, consent, remote, events, other_key):
        await _connect(consent)
        answer = await relay_router.disconnect_self_hosted(
            DisconnectRequest(instance_url=ENDPOINT, api_key=other_key)
        )
        assert answer == {"deleted": 0}
        assert len(db.docs(connections.COLLECTION)) == 1

    async def test_no_hash_of_the_key_is_stored(self, db, consent, remote, events):
        await _connect(consent)
        [doc] = db.docs(connections.COLLECTION).values()
        assert set(doc) == {"instanceUrl", "sealedKey", "keyId", "instanceVersion", "createdAt"}


def test_the_consent_request_ttl_still_applies(db, consent, monkeypatch):
    """An expired consent request cannot be answered by an instance either."""
    doc = db.docs(storage.AUTH_REQUESTS_COLLECTION)[consent]
    doc["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=1)
    with pytest.raises(HTTPException):
        oauth_router._live_consent_request(consent)
