"""Refresh-token rotation when the client never kept the new token.

Codex refreshes, gets a new refresh token, and does not persist it (openai/codex
#40267, #45944). Its next process presents the old one minutes later. Past the
30s grace that used to be `rotated`: the token was deleted and the user had to
re-add the connector. These tests pin the rule that replaced it: a rotated
token stays usable while the token it rotated into has never been used.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

from app.mcp.auth import verify_oauth_token
from app.oauth import router, storage
from app.oauth.jwt_utils import create_access_token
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

    def collection(self, name):
        return _Collection(self.tokens if name == storage.REFRESH_TOKENS_COLLECTION else self.clients)


@pytest.fixture
def db(monkeypatch):
    fake = _DB()
    monkeypatch.setattr(storage, "get_db", lambda: fake)
    monkeypatch.setattr(router, "_is_user_disabled", lambda _uid: False)
    monkeypatch.setattr(router.analytics, "capture", lambda **_kw: None)
    return fake


def _refresh(token: str) -> dict:
    return router._handle_refresh_token(
        TokenRequest(grant_type="refresh_token", refresh_token=token)
    )


def _age_rotation(db: _DB, token: str, seconds: int = 240) -> None:
    """Move a token's rotation `seconds` into the past, beyond the grace."""
    doc = db.tokens[storage._hash(token)]
    doc["revoked_at"] = datetime.now(timezone.utc) - timedelta(seconds=seconds)


def _issue(db: _DB) -> str:
    storage.store_refresh_token("t0", "uid-1", "mcp_codex", "read write")
    return "t0"


class TestUndeliveredSuccessor:
    def test_old_token_works_while_the_new_one_was_never_used(self, db):
        """The prd case: refresh at 03:02 (200), old token again at 03:06."""
        t0 = _issue(db)
        t1 = _refresh(t0)["refresh_token"]
        _age_rotation(db, t0)

        result = _refresh(t0)

        assert result["token_type"] == "Bearer"
        t2 = result["refresh_token"]
        # The undelivered t1 is retired, t2 is the live one, and t0 points at it.
        assert storage._hash(t1) not in db.tokens
        assert db.tokens[storage._hash(t0)]["rotated_to"] == storage._hash(t2)

    def test_grace_keeps_counting_from_the_first_rotation(self, db):
        t0 = _issue(db)
        _refresh(t0)
        _age_rotation(db, t0, seconds=600)
        first = db.tokens[storage._hash(t0)]["revoked_at"]

        _refresh(t0)

        assert db.tokens[storage._hash(t0)]["revoked_at"] == first

    def test_a_client_that_never_persists_keeps_working(self, db):
        """Every new process reads t0 from disk; each refresh must succeed."""
        t0 = _issue(db)
        _refresh(t0)
        for _ in range(3):
            _age_rotation(db, t0)
            assert _refresh(t0)["token_type"] == "Bearer"
        live = [d for d in db.tokens.values() if not d.get("revoked_at")]
        assert len(live) == 1


class TestReuseDetectionStillHolds:
    def test_old_token_is_refused_once_the_new_one_was_used(self, db):
        """Two parties provably hold the grant: the old token is dead."""
        t0 = _issue(db)
        t1 = _refresh(t0)["refresh_token"]
        _refresh(t1)  # the successor reached a client and was used
        _age_rotation(db, t0)

        with pytest.raises(HTTPException) as exc:
            _refresh(t0)

        assert exc.value.status_code == 400
        assert exc.value.error == "invalid_grant"
        assert storage._hash(t0) not in db.tokens

    def test_rotation_reason_is_reported(self, db):
        t0 = _issue(db)
        t1 = _refresh(t0)["refresh_token"]
        _refresh(t1)
        _age_rotation(db, t0)

        verification = storage.verify_refresh_token_detailed(t0)

        assert verification.reason == "rotated"
        assert verification.user_id == "uid-1"

    def test_token_rotated_before_this_change_is_refused(self, db):
        """No `rotated_to` link: nothing proves the successor went undelivered."""
        t0 = _issue(db)
        _age_rotation(db, t0)

        assert storage.verify_refresh_token_detailed(t0).reason == "rotated"

    def test_a_disconnect_cannot_be_revived(self, db):
        """/revoke on the live token marks it used, so the old one stays dead."""
        t0 = _issue(db)
        t1 = _refresh(t0)["refresh_token"]
        storage.revoke_refresh_token(t1, disconnect_client=True)
        _age_rotation(db, t0)

        assert storage.verify_refresh_token_detailed(t0).reason == "rotated"

    def test_a_disconnect_of_the_old_token_drops_its_link(self, db):
        t0 = _issue(db)
        _refresh(t0)
        storage.revoke_refresh_token(t0, disconnect_client=True)
        _age_rotation(db, t0)

        assert storage.verify_refresh_token_detailed(t0).reason == "rotated"


def _disconnect_from_settings(db: _DB, user_id: str, client_id: str | None) -> None:
    """What `DELETE /api/user/mcp-clients/[clientId]` writes on every token of the grant.

    `client_id=None` is "Sign out everywhere" (`POST /api/user/sign-out-everywhere`):
    the same marks on the tokens of every client the user connected.
    """
    now = datetime.now(timezone.utc)
    for doc in db.tokens.values():
        if doc["user_id"] == user_id and client_id in (None, doc["client_id"]):
            doc.setdefault("revoked_at", now)
            doc["disconnected_at"] = now
            doc.pop("rotated_to", None)


class TestDisconnectedFromSettings:
    """Settings → Connected apps ends the grant at once: no rotation grace."""

    def test_refresh_is_refused_even_inside_the_grace(self, db):
        t0 = _issue(db)
        t1 = _refresh(t0)["refresh_token"]
        _disconnect_from_settings(db, "uid-1", "mcp_codex")

        for token in (t0, t1):
            verification = storage.verify_refresh_token_detailed(token)
            assert verification.reason == "disconnected"
            assert verification.user_id == "uid-1"
            with pytest.raises(HTTPException):
                _refresh(token)

    def test_access_tokens_of_the_grant_stop(self, db):
        t0 = _issue(db)
        t1 = _refresh(t0)["refresh_token"]
        assert storage.grant_is_live(storage.grant_id(t0))
        _disconnect_from_settings(db, "uid-1", "mcp_codex")
        storage._grant_cache.clear()

        assert not storage.grant_is_live(storage.grant_id(t0))
        assert not storage.grant_is_live(storage.grant_id(t1))

    def test_another_users_grant_on_the_same_client_is_untouched(self, db):
        t0 = _issue(db)
        storage.store_refresh_token("other", "uid-2", "mcp_codex", "read write")
        _disconnect_from_settings(db, "uid-1", "mcp_codex")

        assert storage.verify_refresh_token_detailed(t0).reason == "disconnected"
        assert storage.verify_refresh_token_detailed("other").ok


class TestSignedOutEverywhere:
    """Settings > Security "Sign out everywhere": every AI connection of the
    user has to sign in again. An old access token is refused on its next MCP
    request and an old refresh token cannot mint a new one, on every client."""

    @pytest.fixture(autouse=True)
    def _jwt_secret(self, monkeypatch):
        monkeypatch.setenv("OAUTH_JWT_SECRET", "test-secret")

    def _connect(self, token: str, user_id: str, client_id: str) -> str:
        """A sign-in: a refresh token and the access token issued with it."""
        storage.store_refresh_token(token, user_id, client_id, "read write")
        return create_access_token(user_id, "read write", client_id, storage.grant_id(token))

    def test_old_access_tokens_are_refused_on_every_client(self, db):
        codex = self._connect("codex", "uid-1", "mcp_codex")
        claude = self._connect("claude", "uid-1", "mcp_claude")
        assert verify_oauth_token(codex) and verify_oauth_token(claude)

        _disconnect_from_settings(db, "uid-1", None)
        storage._grant_cache.clear()

        assert verify_oauth_token(codex) is None
        assert verify_oauth_token(claude) is None

    def test_old_refresh_tokens_are_refused_on_every_client(self, db):
        self._connect("codex", "uid-1", "mcp_codex")
        self._connect("claude", "uid-1", "mcp_claude")
        rotated = _refresh("codex")["refresh_token"]

        _disconnect_from_settings(db, "uid-1", None)

        for token in ("codex", rotated, "claude"):
            assert storage.verify_refresh_token_detailed(token).reason == "disconnected"
            with pytest.raises(HTTPException):
                _refresh(token)

    def test_someone_elses_connection_keeps_working(self, db):
        self._connect("mine", "uid-1", "mcp_codex")
        theirs = self._connect("theirs", "uid-2", "mcp_codex")

        _disconnect_from_settings(db, "uid-1", None)
        storage._grant_cache.clear()

        assert verify_oauth_token(theirs)["userId"] == "uid-2"
        assert storage.verify_refresh_token_detailed("theirs").ok


class _FormRequest:
    def __init__(self, form: dict):
        self.headers = {"content-type": "application/x-www-form-urlencoded"}
        self._form = form

    async def form(self):
        return self._form


class TestTokenErrorShape:
    """RFC 6749 §5.2: a refused refresh says `invalid_grant`, which is what a
    client acts on to send the user back to sign in instead of retrying."""

    async def test_refused_refresh_is_invalid_grant(self, db):
        response = await router.oauth_token(
            _FormRequest({"grant_type": "refresh_token", "refresh_token": "nope"})
        )

        assert response.status_code == 400
        assert json.loads(response.body) == {
            "error": "invalid_grant",
            "error_description": "Invalid or expired refresh token",
        }
        assert response.headers["cache-control"] == "no-store"

    async def test_unknown_grant_type(self, db):
        response = await router.oauth_token(_FormRequest({"grant_type": "password"}))

        assert response.status_code == 400
        assert json.loads(response.body)["error"] == "unsupported_grant_type"
