"""Access tokens last an hour, and revoking their grant still stops them at once.

Clients that hold a connection open (Muse) refuse tokens shorter than an hour.
The lifetime must not become the revocation delay: every token names its grant
(`rt`), and each request checks the grant can still refresh.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

import pytest

from app.mcp.auth import verify_oauth_token
from app.oauth import jwt_utils, router, storage
from app.oauth.router import TokenRequest


class _Doc:
    def __init__(self, data):
        self._data = data
        self.exists = data is not None

    def to_dict(self):
        return dict(self._data) if self._data is not None else None


class _Ref:
    def __init__(self, store, key):
        self._store, self._key = store, key

    def get(self):
        return _Doc(self._store.get(self._key))

    def set(self, data):
        self._store[self._key] = dict(data)

    def update(self, data):
        doc = self._store[self._key]
        for k, v in data.items():
            if v is storage.DELETE_FIELD:
                doc.pop(k, None)
            else:
                doc[k] = v

    def delete(self):
        self._store.pop(self._key, None)


class _Collection:
    def __init__(self, store):
        self._store = store

    def document(self, key):
        return _Ref(self._store, key)


class _DB:
    def __init__(self):
        self.tokens: dict[str, dict] = {}
        self.clients: dict[str, dict] = {}
        self.reads = 0

    def collection(self, name):
        store = self.tokens if name == storage.REFRESH_TOKENS_COLLECTION else self.clients
        return _Collection(store)


@pytest.fixture
def db(monkeypatch):
    fake = _DB()
    monkeypatch.setattr(storage, "get_db", lambda: fake)
    monkeypatch.setattr(storage, "_grant_cache", {})
    monkeypatch.setattr(router, "_is_user_disabled", lambda _uid: False)
    monkeypatch.setattr(router.analytics, "capture", lambda **_kw: None)
    return fake


def _connect(db: _DB) -> dict:
    """A connected client: a stored grant and the first refresh's tokens."""
    storage.store_refresh_token("t0", "uid-1", "mcp_client", "read write")
    return _refresh("t0")


def _refresh(token: str) -> dict:
    return router._handle_refresh_token(
        TokenRequest(grant_type="refresh_token", refresh_token=token)
    )


def _expire_cache(monkeypatch) -> None:
    """Another instance's view: its cached answer is older than the window."""
    later = time.monotonic() + storage.GRANT_CACHE_SECONDS + 1
    monkeypatch.setattr(storage.time, "monotonic", lambda: later)


def _mint(claims: dict) -> str:
    secret = jwt_utils._get_secret()

    def enc(obj) -> str:
        return base64.urlsafe_b64encode(json.dumps(obj).encode()).rstrip(b"=").decode()

    head = enc({"alg": "HS256", "typ": "JWT"})
    body = enc(claims)
    sig = base64.urlsafe_b64encode(
        hmac.new(secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest()
    ).rstrip(b"=").decode()
    return f"{head}.{body}.{sig}"


class _RevokeRequest:
    def __init__(self, body: dict):
        self.headers = {"content-type": "application/json"}
        self._body = body

    async def json(self):
        return self._body


class TestLifetime:
    def test_refresh_answers_an_hour(self, db):
        result = _connect(db)
        assert result["expires_in"] == 3600
        payload = jwt_utils.verify_access_token(result["access_token"])
        assert payload["exp"] - payload["iat"] == 3600

    def test_the_response_shape_is_unchanged(self, db):
        """What ChatGPT and Claude read from the token endpoint."""
        result = _connect(db)
        assert set(result) == {"access_token", "token_type", "expires_in", "refresh_token", "scope"}
        assert result["token_type"] == "Bearer"
        assert result["scope"] == "read write"

    def test_the_token_names_the_refresh_token_issued_with_it(self, db):
        result = _connect(db)
        payload = jwt_utils.verify_access_token(result["access_token"])
        assert payload["rt"] == storage._hash(result["refresh_token"])


class TestRevocationIsImmediate:
    def test_a_live_grant_is_accepted(self, db):
        token = _connect(db)["access_token"]
        assert verify_oauth_token(token)["userId"] == "uid-1"

    def test_revoking_the_refresh_token_refuses_the_access_token(self, db):
        result = _connect(db)
        assert verify_oauth_token(result["access_token"])  # warms the cache

        storage.revoke_refresh_token(result["refresh_token"], disconnect_client=True)

        assert verify_oauth_token(result["access_token"]) is None

    def test_a_revocation_on_another_instance_lands_within_the_cache_window(self, db, monkeypatch):
        result = _connect(db)
        assert verify_oauth_token(result["access_token"])
        # Revoked behind this instance's back: its cache still holds "live".
        db.tokens[storage._hash(result["refresh_token"])]["revoked_at"] = storage.datetime.now(
            storage.timezone.utc
        )
        assert verify_oauth_token(result["access_token"])

        _expire_cache(monkeypatch)

        assert verify_oauth_token(result["access_token"]) is None

    def test_deleting_the_account_refuses_the_access_token(self, db, monkeypatch):
        token = _connect(db)["access_token"]
        db.tokens.clear()  # delete-account removes every grant of the user
        _expire_cache(monkeypatch)

        assert verify_oauth_token(token) is None

    def test_rotation_keeps_the_previous_access_token(self, db):
        """A client that refreshed early still holds a token of a live grant."""
        first = _connect(db)
        _refresh(first["refresh_token"])

        assert verify_oauth_token(first["access_token"])

    def test_revoking_the_newest_refresh_token_ends_the_older_access_tokens(self, db, monkeypatch):
        first = _connect(db)
        second = _refresh(first["refresh_token"])

        storage.revoke_refresh_token(second["refresh_token"], disconnect_client=True)
        _expire_cache(monkeypatch)

        assert verify_oauth_token(first["access_token"]) is None
        assert verify_oauth_token(second["access_token"]) is None


class TestRevokeEndpoint:
    @pytest.mark.parametrize("hint", ["access_token", None])
    async def test_revoking_an_access_token_ends_its_grant(self, db, hint):
        result = _connect(db)
        body = {"token": result["access_token"]}
        if hint:
            body["token_type_hint"] = hint

        response = await router.oauth_revoke(_RevokeRequest(body))

        assert response.status_code == 200
        assert verify_oauth_token(result["access_token"]) is None
        # The refresh token is revoked as a /revoke of it would revoke it.
        head = db.tokens[storage._hash(result["refresh_token"])]
        assert head["revoked_at"] and "rotated_to" not in head

    async def test_a_second_revoke_is_a_quiet_no_op(self, db):
        result = _connect(db)
        await router.oauth_revoke(_RevokeRequest({"token": result["refresh_token"]}))

        response = await router.oauth_revoke(_RevokeRequest({"token": result["access_token"]}))

        assert response.status_code == 200

    async def test_an_unverifiable_access_token_is_a_no_op(self, db):
        response = await router.oauth_revoke(_RevokeRequest({"token": "a.b.c"}))
        assert response.status_code == 200


class TestLegacyTokens:
    def test_a_five_minute_token_without_a_grant_still_works(self, db):
        now = int(time.time())
        token = _mint({"sub": "uid-1", "scope": "read", "client_id": "c", "iat": now, "exp": now + 300})
        assert verify_oauth_token(token)["userId"] == "uid-1"

    def test_a_long_token_without_a_grant_is_refused(self, db):
        now = int(time.time())
        token = _mint({"sub": "uid-1", "scope": "read", "client_id": "c", "iat": now, "exp": now + 3600})
        assert verify_oauth_token(token) is None


class TestFirestoreOutage:
    def test_fails_open(self, db, monkeypatch):
        token = _connect(db)["access_token"]
        _expire_cache(monkeypatch)

        def _down(_hash):
            raise storage.StorageUnavailable("down")

        monkeypatch.setattr(storage, "_live_head", _down)

        assert verify_oauth_token(token)
