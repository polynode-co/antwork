"""The relay turned off (`app/relay/switch.py`), which is how it ships.

No new connection is made and no instance is called; a connection made earlier
is told what to do instead on every request, and its stored key is deleted on
the first one; disconnect and revoke still delete.
"""

from __future__ import annotations

import json

import pytest
from fastapi import HTTPException

from app import config
from app.oauth import router as oauth_router
from app.oauth import storage
from app.relay import connections, switch
from app.relay import router as relay_router
from app.relay.router import ConnectRequest, DisconnectRequest

from .conftest import API_KEY, ENDPOINT
from .test_proxy import BODY, _post, _token


@pytest.fixture(autouse=True)
def live_grants(monkeypatch):
    import app.mcp.auth as auth

    monkeypatch.setattr(auth, "grant_is_live", lambda _grant: True)


@pytest.fixture
def connection(db):
    """A connection made while the relay was on."""
    return connections.create_connection(ENDPOINT, API_KEY, "1.0.4")


@pytest.fixture
def off(monkeypatch):
    monkeypatch.setattr(config, "SELF_HOSTED_RELAY_ENABLED", False)


def test_the_relay_is_off_unless_configured(monkeypatch):
    monkeypatch.undo()
    assert switch.enabled() is False


async def test_a_new_connection_is_refused_before_the_instance_is_called(db, remote, events, off):
    storage.create_auth_request(
        request_id="req-1",
        client_id="client-1",
        scope="read write",
        code_challenge="c" * 43,
        code_challenge_method="S256",
        redirect_uri="https://claude.ai/api/mcp/auth_callback",
        state="st",
        locale="en",
    )
    with pytest.raises(HTTPException) as refused:
        await relay_router.connect_self_hosted(
            ConnectRequest(request="req-1", instance_url=ENDPOINT, api_key=API_KEY)
        )
    assert refused.value.status_code == 403
    assert refused.value.detail["error"] == "relay_off"
    assert "custom connector" in refused.value.detail["error_description"]
    assert remote.requests == []
    assert db.docs(connections.COLLECTION) == {}
    assert db.docs(storage.AUTH_REQUESTS_COLLECTION)["req-1"].get("code") is None
    assert [(e[1], e[2]["reason"]) for e in events] == [("self_hosted_relay_error", "relay_off")]


async def test_an_earlier_connection_is_told_what_to_do_and_its_key_is_deleted(connection, remote, events, db, off):
    token = _token(connections.subject_for(connection))

    status, _, answer = await _post(token)

    assert status == 200
    error = json.loads(answer)["error"]
    assert json.loads(answer)["id"] == 42
    assert error["data"]["reason"] == "relay_off"
    assert "custom connector" in error["message"]
    assert error["data"]["docs_url"].endswith("/docs/self-hosting#connect-your-instance")
    assert remote.requests == []
    doc = db.docs(connections.COLLECTION)[connection]
    assert "sealedKey" not in doc and "keyId" not in doc
    assert doc["instanceUrl"] == ENDPOINT and "endedAt" in doc
    assert [(e[1], e[2].get("via") or e[2].get("reason")) for e in events] == [
        ("self_hosted_relay_disconnected", "relay_off"),
        ("self_hosted_relay_error", "relay_off"),
    ]
    assert "private draft text" not in str(events) and "create_post" not in str(events)


async def test_every_later_request_gets_the_same_answer(connection, remote, events, db, off):
    token = _token(connections.subject_for(connection))
    await _post(token)
    events.clear()

    status, _, answer = await _post(token)

    assert status == 200
    assert json.loads(answer)["error"]["data"]["reason"] == "relay_off"
    # Ended once: the second request counts the refusal only.
    assert [e[1] for e in events] == ["self_hosted_relay_error"]


async def test_a_request_with_no_id_is_an_http_error_with_the_same_words(connection, remote, events, off):
    notification = json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}).encode()

    status, _, answer = await _post(_token(connections.subject_for(connection)), notification)

    assert status == 410
    assert json.loads(answer)["error"] == "relay_off"
    assert "custom connector" in json.loads(answer)["error_description"]


async def test_an_ended_connection_keeps_its_grant_so_the_answer_keeps_arriving(connection, remote, events, db, off):
    await _post(_token(connections.subject_for(connection)), BODY)
    assert oauth_router._is_user_disabled(connections.subject_for(connection)) is False


async def test_an_ended_connection_is_not_relayed_if_the_relay_comes_back(connection, remote, events, db, monkeypatch, off):
    token = _token(connections.subject_for(connection))
    await _post(token)
    monkeypatch.setattr(config, "SELF_HOSTED_RELAY_ENABLED", True)

    status, _, _ = await _post(token)

    # No key to forward with: unauthorized, so the client reconnects.
    assert status == 401
    assert remote.requests == []


async def test_disconnect_still_deletes_a_stored_key(connection, remote, events, db, off):
    result = await relay_router.disconnect_self_hosted(DisconnectRequest(instance_url=ENDPOINT, api_key=API_KEY))
    assert result == {"deleted": 1}
    assert db.docs(connections.COLLECTION) == {}
