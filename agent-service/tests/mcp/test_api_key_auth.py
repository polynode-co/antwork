"""API keys as MCP Bearer tokens, for headless clients.

On 2026-10-09 and 2026-10-11 prd logs show `claude-code/2.1.296 (sdk-cli)` doing
OAuth discovery, getting a 401 on POST /mcp and never coming back: a client
driven by the Agent SDK has no browser for the consent screen. `/mcp` now also
accepts the REST API's `ak_` keys, verified the same way `src/lib/api-keys/
verify.ts` verifies them for REST.
"""

import hashlib
from types import SimpleNamespace

import pytest

import app.mcp.api_keys as api_keys

KEY_ID = "0123456789abcdef"
SECRET = "A" * 42 + "b"  # 43 chars of base64url
TOKEN = f"ak_{KEY_ID}_{SECRET}"
OWNER = "user-123"


def _doc(**over):
    base = {
        "ownerId": OWNER,
        "hash": hashlib.sha256(SECRET.encode()).hexdigest(),
        "scopes": ["write", "publish"],
    }
    base.update(over)
    return base


class _FakeDb:
    def __init__(self, docs):
        self.docs = docs
        self.reads = 0
        self.updates = []

    def collection(self, name):
        assert name == "api_keys"
        return self

    def document(self, doc_id):
        db = self

        class _Ref:
            def get(self_inner):
                db.reads += 1
                data = db.docs.get(doc_id)
                return SimpleNamespace(exists=data is not None, to_dict=lambda: dict(data or {}))

            def update(self_inner, fields):
                db.updates.append((doc_id, fields))

        return _Ref()


@pytest.fixture
def fake(monkeypatch):
    api_keys.clear_api_key_cache()
    db = _FakeDb({KEY_ID: _doc()})
    users = {OWNER: SimpleNamespace(disabled=False)}

    def get_user(uid):
        from firebase_admin import auth as firebase_auth

        if uid not in users:
            raise firebase_auth.UserNotFoundError("gone")
        return users[uid]

    monkeypatch.setattr(api_keys, "get_db", lambda: db)
    monkeypatch.setattr(api_keys, "get_firebase_user", get_user)
    # Usage stamps run on a thread; keep them synchronous and observable.
    monkeypatch.setattr(api_keys, "_spawn", lambda fn: fn())
    yield SimpleNamespace(db=db, users=users)
    api_keys.clear_api_key_cache()


class TestVerifyApiKey:
    def test_valid_key_returns_owner_scopes_and_a_synthetic_client(self, fake):
        p = api_keys.verify_api_key(TOKEN)
        assert p["userId"] == OWNER
        assert p["scopes"] == ["write", "publish"]
        assert p["clientId"] == f"apikey:{KEY_ID}"
        assert p["authMethod"] == "api_key"
        assert api_keys.is_api_key_client(p["clientId"])

    def test_the_secret_and_hash_never_leave_the_module(self, fake):
        p = api_keys.verify_api_key(TOKEN)
        assert SECRET not in repr(p)
        assert "hash" not in p

    @pytest.mark.parametrize(
        "token",
        ["", "ak_short", f"ak_{KEY_ID}_tooshort", f"ak_ZZZZZZZZZZZZZZZZ_{SECRET}", "eyJhbGciOi.jwt.token"],
    )
    def test_malformed_tokens_are_refused_without_a_read(self, fake, token):
        assert api_keys.verify_api_key(token) is None
        assert fake.db.reads == 0

    def test_unknown_key_is_refused_and_cached_negative(self, fake):
        other = f"ak_ffffffffffffffff_{SECRET}"
        assert api_keys.verify_api_key(other) is None
        assert api_keys.verify_api_key(other) is None
        assert fake.db.reads == 1

    def test_wrong_secret_is_refused_but_not_cached_against_the_holder(self, fake):
        wrong = f"ak_{KEY_ID}_{'B' * 43}"
        assert api_keys.verify_api_key(wrong) is None
        # One wrong guess must not lock the real holder out for a minute.
        assert api_keys.verify_api_key(TOKEN) is not None

    def test_cached_record_still_checks_the_secret(self, fake):
        assert api_keys.verify_api_key(TOKEN) is not None
        reads = fake.db.reads
        assert api_keys.verify_api_key(f"ak_{KEY_ID}_{'C' * 43}") is None
        assert fake.db.reads == reads

    def test_revoked_key_is_refused(self, fake):
        fake.db.docs[KEY_ID] = _doc(revokedAt="2026-10-13T00:00:00Z")
        assert api_keys.verify_api_key(TOKEN) is None

    def test_disabled_owner_is_refused(self, fake):
        fake.users[OWNER] = SimpleNamespace(disabled=True)
        assert api_keys.verify_api_key(TOKEN) is None

    def test_deleted_owner_is_refused(self, fake):
        fake.users.clear()
        assert api_keys.verify_api_key(TOKEN) is None

    def test_auth_outage_fails_open_like_the_rest_path(self, fake, monkeypatch):
        def boom(uid):
            raise RuntimeError("auth down")

        monkeypatch.setattr(api_keys, "get_firebase_user", boom)
        assert api_keys.verify_api_key(TOKEN) is not None

    def test_unknown_scopes_are_dropped(self, fake):
        fake.db.docs[KEY_ID] = _doc(scopes=["read", "admin"])
        assert api_keys.verify_api_key(TOKEN)["scopes"] == ["read"]

    def test_usage_is_stamped_at_most_once_per_interval(self, fake):
        for _ in range(5):
            api_keys.verify_api_key(TOKEN)
        assert len(fake.db.updates) == 1
        assert "lastUsedAt" in fake.db.updates[0][1]


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def _get_mcp(token: str, ip: str = "203.0.113.7") -> int:
    """GET /mcp: an authenticated client gets 405, an unauthenticated one 401.

    That makes GET a cheap probe of the auth decision without running a tool.
    """
    from app.main import MCPRoutingMiddleware

    async def _unreachable_app(scope, receive, send):  # pragma: no cover
        raise AssertionError("the middleware must answer this request itself")

    scope = {
        "type": "http",
        "method": "GET",
        "path": "/mcp",
        "headers": [
            (b"authorization", f"Bearer {token}".encode()),
            (b"x-forwarded-for", ip.encode()),
        ],
    }
    captured: dict[str, int] = {}

    async def send(message):
        if message["type"] == "http.response.start":
            captured["status"] = message["status"]

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    await MCPRoutingMiddleware(_unreachable_app)(scope, receive, send)
    return captured["status"]


@pytest.fixture
def fresh_limiters(monkeypatch):
    import app.main as main
    from app.mcp.rate_limit import SlidingWindowLimiter

    monkeypatch.setattr(main, "_API_KEY_FAILURE_LIMITER", SlidingWindowLimiter(limit=3, window_seconds=600))
    monkeypatch.setattr(main, "_API_KEY_REQUEST_LIMITER", SlidingWindowLimiter(limit=2, window_seconds=60))


@pytest.mark.anyio
class TestMiddleware:
    async def test_valid_key_is_authenticated(self, fake, fresh_limiters):
        assert await _get_mcp(TOKEN) == 405

    async def test_invalid_key_gets_the_oauth_challenge(self, fake, fresh_limiters):
        assert await _get_mcp(f"ak_{KEY_ID}_{'B' * 43}") == 401

    async def test_revoked_key_gets_401(self, fake, fresh_limiters):
        fake.db.docs[KEY_ID] = _doc(revokedAt="2026-10-13T00:00:00Z")
        assert await _get_mcp(TOKEN) == 401

    async def test_repeated_failures_from_one_address_are_rate_limited(self, fake, fresh_limiters):
        bad = f"ak_ffffffffffffffff_{SECRET}"
        for _ in range(3):
            assert await _get_mcp(bad) == 401
        assert await _get_mcp(bad) == 429
        # Another address is unaffected.
        assert await _get_mcp(TOKEN, ip="198.51.100.9") == 405

    async def test_a_runaway_key_is_rate_limited(self, fake, fresh_limiters):
        assert await _get_mcp(TOKEN) == 405
        assert await _get_mcp(TOKEN) == 405
        assert await _get_mcp(TOKEN) == 429

    async def test_a_bad_jwt_still_takes_the_oauth_path(self, fake, fresh_limiters):
        # Not shaped like a key: no Firestore read, plain OAuth 401.
        assert await _get_mcp("not-a-key-and-not-a-jwt") == 401
        assert fake.db.reads == 0


def test_api_key_sessions_never_touch_oauth_clients(monkeypatch):
    import app.main as main

    def explode(_client_id):  # pragma: no cover
        raise AssertionError("oauth_clients must not be read for an API-key session")

    monkeypatch.setattr(main, "get_client", explode)
    assert main._canonical_client_name(f"apikey:{KEY_ID}") == "API key"
    assert main._handshake_client_name(f"apikey:{KEY_ID}") is None
