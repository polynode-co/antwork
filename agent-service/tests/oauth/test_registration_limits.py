"""Open OAuth registration and /authorize have a ceiling, and unused clients expire.

MCP clients register themselves, so both endpoints stay open to anyone; what
they get is a per-address and a global rate limit, and a registration that no
sign-in ever used stops working after `UNUSED_CLIENT_TTL` and is swept away.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.client_address import caller_ip
from app.mcp.rate_limit import SlidingWindowLimiter
from app.oauth import router, storage

# --- caller_ip -------------------------------------------------------------


def test_a_forwarded_for_the_caller_wrote_does_not_pick_the_bucket():
    # The caller sent "1.2.3.4"; the load balancer appended the real address and its own.
    assert caller_ip("1.2.3.4, 203.0.113.9, 35.244.176.104") == "203.0.113.9"


def test_google_proxy_and_private_hops_are_skipped():
    assert caller_ip("203.0.113.9, 130.211.0.5, 35.191.1.1, 10.0.0.4") == "203.0.113.9"
    assert caller_ip("::ffff:203.0.113.9, 127.0.0.1") == "::ffff:203.0.113.9"


def test_falls_back_to_the_peer_and_then_to_nothing():
    assert caller_ip(None, "198.51.100.7") == "198.51.100.7"
    assert caller_ip("", None) is None
    # Every hop is ours: the first is the best there is.
    assert caller_ip("10.0.0.1, 35.244.176.104") == "10.0.0.1"


# --- the limits, through the routes -----------------------------------------


@pytest.fixture
def limits(monkeypatch):
    """Small limits on fresh limiters, and no Firestore behind the routes."""
    fresh = {
        "_REGISTER_PER_ADDRESS": SlidingWindowLimiter(limit=3, window_seconds=600),
        "_REGISTER_GLOBAL": SlidingWindowLimiter(limit=5, window_seconds=600),
        "_AUTHORIZE_PER_ADDRESS": SlidingWindowLimiter(limit=3, window_seconds=600),
        "_AUTHORIZE_GLOBAL": SlidingWindowLimiter(limit=5, window_seconds=600),
    }
    for name, limiter in fresh.items():
        monkeypatch.setattr(router, name, limiter)
    created: list[str] = []
    monkeypatch.setattr(
        router,
        "create_client",
        lambda name, uris, logo_uri=None: created.append(name) or {"client_id": "mcp_x", "client_name": name, "redirect_uris": uris},
    )
    monkeypatch.setattr(router, "delete_unused_clients", lambda: 0)
    # /authorize refuses an unknown client after the limit is counted.
    monkeypatch.setattr(router, "get_client", lambda cid: None)
    app = FastAPI()
    app.include_router(router.router)
    return TestClient(app), created


def _register(client: TestClient, address: str):
    return client.post(
        "/oauth/register",
        json={"client_name": "probe", "redirect_uris": ["https://ok.example/cb"]},
        headers={"x-forwarded-for": address},
    )


def _authorize(client: TestClient, address: str):
    return client.get(
        "/oauth/authorize",
        params={"client_id": "mcp_x", "redirect_uri": "https://ok.example/cb", "code_challenge": "c"},
        headers={"x-forwarded-for": address},
        follow_redirects=False,
    )


def test_registration_is_limited_per_address(limits):
    client, created = limits
    assert [_register(client, "203.0.113.1").status_code for _ in range(3)] == [200, 200, 200]
    refused = _register(client, "203.0.113.1")
    assert refused.status_code == 429
    assert refused.json()["detail"]["error"] == "temporarily_unavailable"
    assert int(refused.headers["retry-after"]) >= 1
    assert len(created) == 3, "a refused registration must not write a client"
    # Another address is not affected.
    assert _register(client, "203.0.113.2").status_code == 200


def test_a_spoofed_forwarded_for_does_not_escape_the_per_address_limit(limits):
    client, _ = limits
    codes = [_register(client, f"10.9.9.{i}, 203.0.113.1").status_code for i in range(4)]
    assert codes == [200, 200, 200, 429]


def test_registration_is_limited_globally_across_addresses(limits):
    client, created = limits
    codes = [_register(client, f"203.0.113.{i}").status_code for i in range(7)]
    assert codes == [200] * 5 + [429, 429]
    assert len(created) == 5


def test_a_globally_refused_call_does_not_use_up_its_address(limits):
    client, _ = limits
    for i in range(5):
        _register(client, f"198.51.100.{i}")
    assert _register(client, "203.0.113.50").status_code == 429
    assert router._REGISTER_PER_ADDRESS.peek("203.0.113.50") == 0
    assert len(router._REGISTER_PER_ADDRESS._hits["203.0.113.50"]) == 0


def test_authorize_is_limited_per_address(limits):
    client, _ = limits
    # Counted before the client lookup, so an unknown client_id still costs a slot.
    assert [_authorize(client, "203.0.113.1").status_code for _ in range(3)] == [400, 400, 400]
    assert _authorize(client, "203.0.113.1").status_code == 429
    assert _authorize(client, "203.0.113.2").status_code == 400


def test_authorize_and_register_count_separately(limits):
    client, _ = limits
    for _ in range(3):
        _authorize(client, "203.0.113.1")
    assert _register(client, "203.0.113.1").status_code == 200


# --- unused clients ----------------------------------------------------------


class _Snap:
    def __init__(self, doc_id: str, data: dict | None):
        self.id = doc_id
        self._data = data
        self.exists = data is not None
        self.reference = doc_id

    def to_dict(self):
        return dict(self._data) if self._data is not None else None


class _FakeDb:
    """Just enough of the Firestore client for the client documents."""

    def __init__(self, docs: dict[str, dict]):
        self.docs = docs
        self.deleted: list[str] = []
        self.query: tuple | None = None

    def collection(self, name):
        assert name == storage.CLIENTS_COLLECTION
        return self

    def document(self, doc_id):
        db = self

        class _Ref:
            def get(self):
                return _Snap(doc_id, db.docs.get(doc_id))

            def set(self, data):
                db.docs[doc_id] = data

            def update(self, data):
                for key, value in data.items():
                    if value is storage.DELETE_FIELD:
                        db.docs[doc_id].pop(key, None)
                    else:
                        db.docs[doc_id][key] = value

        return _Ref()

    def where(self, field, op, value):
        self.query = (field, op, value)
        return self

    def limit(self, n):
        self.query = (*self.query, n)
        return self

    def stream(self):
        field, _op, value, n = self.query
        hits = [_Snap(k, v) for k, v in self.docs.items() if v.get(field) and v[field] <= value]
        return iter(hits[:n])

    def batch(self):
        db = self

        class _Batch:
            def __init__(self):
                self.pending: list[str] = []

            def delete(self, ref):
                self.pending.append(ref)

            def commit(self):
                for ref in self.pending:
                    db.docs.pop(ref, None)
                    db.deleted.append(ref)

        return _Batch()


NOW = datetime.now(timezone.utc)
PAST = NOW - timedelta(minutes=1)
FUTURE = NOW + timedelta(days=1)


@pytest.fixture
def db(monkeypatch):
    fake = _FakeDb({})
    monkeypatch.setattr(storage, "get_db", lambda: fake)
    return fake


def test_a_new_client_expires_unless_used(db):
    before = datetime.now(timezone.utc)
    client = storage.create_client("Claude", ["https://claude.ai/api/mcp/auth_callback"])
    after = datetime.now(timezone.utc)
    expires = db.docs[client["client_id"]]["unused_expires_at"]
    assert before + storage.UNUSED_CLIENT_TTL <= expires <= after + storage.UNUSED_CLIENT_TTL
    assert "unused_expires_at" not in client, "the registration response is unchanged"


def test_an_expired_unused_client_is_unknown(db):
    db.docs["mcp_old"] = {"client_name": "x", "redirect_uris": [], "unused_expires_at": PAST}
    db.docs["mcp_new"] = {"client_name": "x", "redirect_uris": [], "unused_expires_at": FUTURE}
    db.docs["mcp_legacy"] = {"client_name": "x", "redirect_uris": []}
    assert storage.get_client("mcp_old") is None
    assert storage.get_client("mcp_new")["client_id"] == "mcp_new"
    assert storage.get_client("mcp_legacy")["client_id"] == "mcp_legacy"


def test_a_sign_in_keeps_the_client(db):
    db.docs["mcp_a"] = {"client_name": "x", "redirect_uris": [], "unused_expires_at": PAST}
    storage.mark_client_used("mcp_a")
    assert "unused_expires_at" not in db.docs["mcp_a"]
    assert storage.get_client("mcp_a")["client_id"] == "mcp_a"


def test_the_sweep_deletes_only_expired_unused_clients(db):
    db.docs.update({
        "mcp_expired": {"unused_expires_at": PAST},
        "mcp_expired_but_active": {"unused_expires_at": PAST, "last_active_at": PAST},
        "mcp_pending": {"unused_expires_at": FUTURE},
        "mcp_used": {"client_name": "signed in"},
    })
    assert storage.delete_unused_clients() == 1
    assert db.deleted == ["mcp_expired"]
    assert set(db.docs) == {"mcp_expired_but_active", "mcp_pending", "mcp_used"}


def test_the_sweep_is_bounded(db):
    for i in range(storage.UNUSED_CLIENT_SWEEP_LIMIT + 5):
        db.docs[f"mcp_{i}"] = {"unused_expires_at": PAST}
    assert storage.delete_unused_clients() == storage.UNUSED_CLIENT_SWEEP_LIMIT
    assert len(db.docs) == 5


async def test_registration_sweeps_and_survives_a_failed_sweep(monkeypatch):
    monkeypatch.setattr(router, "create_client", lambda *a, **k: {"client_id": "mcp_x"})
    calls: list[int] = []

    def failing_sweep():
        calls.append(1)
        raise RuntimeError("firestore down")

    monkeypatch.setattr(router, "delete_unused_clients", failing_sweep)
    result = await router.oauth_register(
        router.RegisterRequest(client_name="Claude", redirect_uris=["https://claude.ai/api/mcp/auth_callback"])
    )
    assert result["client_id"] == "mcp_x"
    assert calls == [1]


def test_the_api_key_failure_limit_reads_the_same_address():
    from app.main import _client_address

    headers = {b"x-forwarded-for": b"1.2.3.4, 203.0.113.9, 35.244.176.104"}
    assert _client_address(headers, {"client": ("10.0.0.2", 0)}) == "203.0.113.9"
    assert _client_address({}, {}) == "unknown"
