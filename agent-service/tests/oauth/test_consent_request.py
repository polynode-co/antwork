"""The authorization code exists only after the user approves.

/authorize stores a consent request under an opaque id and sends the browser
to the consent page with that id alone. The page reads the client's name, logo
and return host from GET /oauth/consent-request. /oauth/callback mints the code
on approval and returns it only joined to the registered `redirect_uri`; the
request id itself is never redeemable at /oauth/token."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from itertools import count
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import HTTPException
from google.api_core.exceptions import FailedPrecondition

from app.oauth import router, storage

REDIRECT = "https://claude.ai/api/mcp/auth_callback"


# --- a small in-memory Firestore ------------------------------------------

class _Snapshot:
    def __init__(self, data, update_time):
        self.exists = data is not None
        self._data = data
        self.update_time = update_time

    def to_dict(self):
        return dict(self._data) if self._data is not None else None


class _WriteOption:
    def __init__(self, last_update_time):
        self.last_update_time = last_update_time


class _Ref:
    def __init__(self, db, collection, doc_id):
        self._db, self._key = db, (collection, doc_id)

    def get(self):
        entry = self._db.docs.get(self._key)
        return _Snapshot(entry[0] if entry else None, entry[1] if entry else None)

    def set(self, data):
        self._db.docs[self._key] = (dict(data), next(self._db.clock))

    def update(self, data):
        current, _ = self._db.docs[self._key]
        self._db.docs[self._key] = ({**current, **data}, next(self._db.clock))

    def delete(self, option=None):
        entry = self._db.docs.get(self._key)
        if option is not None and (entry is None or entry[1] != option.last_update_time):
            raise FailedPrecondition("stale")
        self._db.docs.pop(self._key, None)


class _Collection:
    def __init__(self, db, name):
        self._db, self._name = db, name

    def document(self, doc_id):
        return _Ref(self._db, self._name, doc_id)


class FakeDb:
    def __init__(self):
        self.docs: dict = {}
        self.clock = count(1)

    def collection(self, name):
        return _Collection(self, name)

    @staticmethod
    def write_option(last_update_time):
        return _WriteOption(last_update_time)


@pytest.fixture
def db(monkeypatch):
    fake = FakeDb()
    monkeypatch.setattr(storage, "get_db", lambda: fake)
    return fake


def _store_request(request_id="req-1", **overrides):
    storage.create_auth_request(
        request_id=request_id,
        client_id="c1",
        scope="read write",
        code_challenge="x" * 43,
        code_challenge_method="S256",
        redirect_uri=overrides.get("redirect_uri", REDIRECT),
        state="st",
    )
    return request_id


# --- /authorize -----------------------------------------------------------

async def test_authorize_sends_only_an_opaque_request_id(monkeypatch):
    stored: dict = {}

    def _create(**kwargs):
        stored.update(kwargs)
        return datetime(2026, 12, 1, tzinfo=timezone.utc)

    monkeypatch.setattr(router, "create_auth_request", _create)
    monkeypatch.setattr(
        router,
        "get_client",
        lambda cid: {"redirect_uris": [REDIRECT], "client_name": "Claude", "logo_uri": "https://x.example/l.png"},
    )

    response = await router.oauth_authorize(client_id="c1", redirect_uri=REDIRECT, code_challenge="x" * 43)

    params = parse_qs(urlsplit(response.headers["location"]).query)
    # `client_name` stays for signup attribution; the page never displays it.
    assert set(params) == {"request", "client_name"}
    assert params["request"] == [stored["request_id"]]
    assert params["client_name"] == ["Claude"]
    assert "code" not in stored


# --- GET /oauth/consent-request -----------------------------------------------

async def test_consent_request_reads_the_client_from_the_server(db, monkeypatch):
    request_id = _store_request()
    monkeypatch.setattr(
        router,
        "get_client",
        lambda cid: {"client_name": "Claude", "logo_uri": "https://claude.ai/logo.png"},
    )

    info = await router.oauth_consent_request(request=request_id)

    assert info["client_id"] == "c1"
    assert info["client_name"] == "Claude"
    assert info["client_logo"] == "https://claude.ai/logo.png"
    assert info["redirect_host"] == "claude.ai"
    assert info["scope"] == "read write"
    assert isinstance(info["expires_at"], int)
    assert "code" not in info and "redirect_uri" not in info
    # Off unless configured: the page then does not offer a self-hosted instance.
    assert info["self_hosted_relay"] is False


async def test_consent_request_says_when_the_relay_is_on(db, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "SELF_HOSTED_RELAY_ENABLED", True)
    monkeypatch.setattr(router, "get_client", lambda cid: {"client_name": "Claude"})
    info = await router.oauth_consent_request(request=_store_request())
    assert info["self_hosted_relay"] is True


async def test_consent_request_drops_a_logo_that_is_not_https(db, monkeypatch):
    request_id = _store_request()
    monkeypatch.setattr(router, "get_client", lambda cid: {"client_name": "x", "logo_uri": "javascript:alert(1)"})
    info = await router.oauth_consent_request(request=request_id)
    assert info["client_logo"] is None


@pytest.mark.parametrize(
    ("uri", "host"),
    [
        ("https://chatgpt.com/connector_platform_oauth_redirect", "chatgpt.com"),
        ("http://127.0.0.1:33418/cb", "127.0.0.1:33418"),
        ("http://[::1]:8080/cb", "[::1]:8080"),
        ("cursor://anysphere.cursor-mcp/oauth/callback", "cursor://anysphere.cursor-mcp"),
        ("com.example.app:/oauth2redirect", "com.example.app:"),
    ],
)
def test_redirect_display_host(uri, host):
    from app.oauth.redirect_uri import redirect_display_host

    assert redirect_display_host(uri) == host


def test_no_answer_about_a_consent_request_is_cached(db, monkeypatch):
    # A cached live answer let a revisit show an approved request as live again.
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    monkeypatch.setattr(router, "get_client", lambda cid: {"client_name": "Claude"})
    app = FastAPI()
    app.include_router(router.router)
    client = TestClient(app)
    request_id = _store_request()

    live = client.get("/oauth/consent-request", params={"request": request_id})
    assert live.status_code == 200
    assert live.headers["cache-control"] == "no-store"

    storage.issue_code_for_request(request_id, "uid-1")
    gone = client.get("/oauth/consent-request", params={"request": request_id})
    assert gone.status_code == 400
    assert gone.json()["detail"]["error"] == "authorization_expired"
    assert gone.headers["cache-control"] == "no-store"


async def test_an_issued_code_is_not_a_consent_request(db, monkeypatch):
    code = storage.issue_code_for_request(_store_request(), "uid-1")
    monkeypatch.setattr(router, "get_client", lambda cid: {"client_name": "Claude"})
    with pytest.raises(HTTPException) as excinfo:
        await router.oauth_consent_request(request=code)
    assert excinfo.value.detail["error"] == "authorization_expired"


# --- POST /oauth/callback ---------------------------------------------------

async def test_approve_mints_a_new_code_for_the_registered_redirect(db, monkeypatch):
    request_id = _store_request()
    monkeypatch.setattr(router, "verify_firebase_id_token", lambda token: {"uid": "uid-1"})

    result = await router.oauth_callback(
        router.CallbackRequest(request=request_id, action="approve"), authorization="Bearer t"
    )

    parts = urlsplit(result["redirect_uri"])
    assert f"{parts.scheme}://{parts.netloc}{parts.path}" == REDIRECT
    query = parse_qs(parts.query)
    code = query["code"][0]
    assert code != request_id
    assert query["state"] == ["st"]
    # The request is spent; the code is bound to the verified user.
    assert storage.get_auth_request(request_id) is None
    redeemed = storage.consume_auth_request(code)
    assert redeemed["user_id"] == "uid-1"
    assert redeemed["redirect_uri"] == REDIRECT
    assert redeemed["code_challenge"] == "x" * 43


async def test_a_request_is_approved_once(db, monkeypatch):
    request_id = _store_request()
    monkeypatch.setattr(router, "verify_firebase_id_token", lambda token: {"uid": "uid-1"})
    await router.oauth_callback(router.CallbackRequest(request=request_id, action="approve"), authorization="Bearer t")

    with pytest.raises(HTTPException) as excinfo:
        await router.oauth_callback(
            router.CallbackRequest(request=request_id, action="approve"), authorization="Bearer t"
        )
    assert excinfo.value.detail["error"] == "authorization_expired"


async def test_a_code_cannot_be_replayed_through_the_callback(db, monkeypatch):
    code = storage.issue_code_for_request(_store_request(), "uid-1")
    monkeypatch.setattr(router, "verify_firebase_id_token", lambda token: {"uid": "uid-2"})
    with pytest.raises(HTTPException):
        await router.oauth_callback(router.CallbackRequest(request=code, action="approve"), authorization="Bearer t")
    assert storage.consume_auth_request(code)["user_id"] == "uid-1"


async def test_deny_spends_the_request_and_issues_no_code(db):
    request_id = _store_request()
    result = await router.oauth_callback(router.CallbackRequest(request=request_id, action="deny"))
    assert "code=" not in result["redirect_uri"]
    assert "error=access_denied" in result["redirect_uri"]
    assert db.docs == {}


async def test_a_page_loaded_before_the_rename_still_approves(db, monkeypatch):
    # An old consent page posts the id it was given as `code`; a request
    # stored before the split has no `kind`.
    db.collection(storage.AUTH_REQUESTS_COLLECTION).document("legacy").set({
        "client_id": "c1", "user_id": None, "scope": "read", "code_challenge": "x" * 43,
        "code_challenge_method": "S256", "redirect_uri": REDIRECT, "state": "",
        "created_at": datetime.now(timezone.utc),
        "expires_at": datetime.now(timezone.utc) + timedelta(minutes=5),
    })
    monkeypatch.setattr(router, "verify_firebase_id_token", lambda token: {"uid": "uid-1"})
    result = await router.oauth_callback(router.CallbackRequest(code="legacy", action="approve"), authorization="Bearer t")
    code = parse_qs(urlsplit(result["redirect_uri"]).query)["code"][0]
    assert code != "legacy"
    assert storage.consume_auth_request(code)["user_id"] == "uid-1"


async def test_redirect_with_its_own_query_keeps_it(db, monkeypatch):
    request_id = _store_request(redirect_uri="https://raycast.com/redirect?packageName=Extension")
    monkeypatch.setattr(router, "verify_firebase_id_token", lambda token: {"uid": "uid-1"})
    result = await router.oauth_callback(
        router.CallbackRequest(request=request_id, action="approve"), authorization="Bearer t"
    )
    query = parse_qs(urlsplit(result["redirect_uri"]).query)
    assert query["packageName"] == ["Extension"]
    assert "code" in query


# --- /oauth/token -------------------------------------------------------------

def test_a_consent_request_is_never_redeemable(db):
    request_id = _store_request()
    assert storage.consume_auth_request(request_id) is None
    # Even one carrying a user id, however it got there.
    db.collection(storage.AUTH_REQUESTS_COLLECTION).document(request_id).update({"user_id": "uid-1"})
    assert storage.consume_auth_request(request_id) is None


def test_an_expired_request_issues_no_code(db):
    request_id = _store_request()
    data, stamp = db.docs[(storage.AUTH_REQUESTS_COLLECTION, request_id)]
    data["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=1)
    db.docs[(storage.AUTH_REQUESTS_COLLECTION, request_id)] = (data, stamp)
    assert storage.issue_code_for_request(request_id, "uid-1") is None
