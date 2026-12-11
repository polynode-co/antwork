"""Fixtures for the self-hosted relay: an in-memory Firestore, fake DNS, a fake instance."""

from __future__ import annotations

import json
import socket

import httpx
import pytest

from app.relay import connections, instance

API_KEY = "ak_0123456789abcdef_" + "A" * 42 + "b"
ENDPOINT = "https://antwork.example.org/mcp"

# Each host maps to the addresses a real resolver would return for the case.
DNS = {
    "antwork.example.org": ["93.184.216.34"],
    "metadata.google.internal": ["169.254.169.254"],
    "localhost": ["127.0.0.1", "::1"],
    "internal.example.org": ["10.8.0.3"],
    "cgnat.example.org": ["100.64.1.1"],
    "mixed.example.org": ["93.184.216.34", "192.168.1.1"],
    "mapped.example.org": ["::ffff:169.254.169.254"],
}


class _Snapshot:
    def __init__(self, store, doc_id):
        self.id = doc_id
        self._data = store.get(doc_id)
        self.exists = self._data is not None
        self.reference = _Ref(store, doc_id)
        self.update_time = None

    def to_dict(self):
        return dict(self._data) if self._data is not None else None


class _Ref:
    def __init__(self, store, doc_id):
        self._store, self.id = store, doc_id

    def get(self):
        return _Snapshot(self._store, self.id)

    def set(self, data):
        self._store[self.id] = dict(data)

    def update(self, data):
        from app.oauth.storage import DELETE_FIELD

        merged = {**self._store[self.id], **data}
        self._store[self.id] = {k: v for k, v in merged.items() if v is not DELETE_FIELD}

    def delete(self, option=None):
        self._store.pop(self.id, None)


class _Query:
    def __init__(self, store, field, value):
        self._store, self._field, self._value = store, field, value

    def limit(self, _n):
        return self

    def stream(self):
        return [
            _Snapshot(self._store, doc_id)
            for doc_id, data in list(self._store.items())
            if data.get(self._field) == self._value
        ]


class _Collection:
    def __init__(self, store):
        self._store = store

    def document(self, doc_id):
        return _Ref(self._store, doc_id)

    def where(self, field, op, value):
        assert op == "=="
        return _Query(self._store, field, value)


class FakeDb:
    def __init__(self):
        self.collections: dict[str, dict[str, dict]] = {}

    def collection(self, name):
        return _Collection(self.collections.setdefault(name, {}))

    def docs(self, name):
        return self.collections.setdefault(name, {})

    def write_option(self, **_kw):
        # Preconditions always hold here: nothing writes concurrently in a test.
        return None


@pytest.fixture
def db(monkeypatch):
    from app.oauth import storage

    fake = FakeDb()
    monkeypatch.setattr(connections, "get_db", lambda: fake)
    monkeypatch.setattr(storage, "get_db", lambda: fake)
    monkeypatch.setattr(storage, "_grant_cache", {})
    connections.clear_cache()
    yield fake
    connections.clear_cache()


@pytest.fixture(autouse=True)
def relay_on(monkeypatch):
    """The relay is off unless configured (`app/relay/switch.py`); these tests
    are of the relay itself. `test_switch.py` turns it back off."""
    from app import config

    monkeypatch.setattr(config, "SELF_HOSTED_RELAY_ENABLED", True)


@pytest.fixture(autouse=True)
def fake_dns(monkeypatch):
    def getaddrinfo(host, port, *args, **kwargs):
        if host in DNS:
            addrs = DNS[host]
        else:
            try:
                socket.inet_pton(socket.AF_INET6 if ":" in host else socket.AF_INET, host)
            except OSError:
                raise socket.gaierror("unknown host") from None
            addrs = [host]
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (a, port)) for a in addrs]

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)


@pytest.fixture
def events(monkeypatch):
    """Every analytics event the relay sends, as (distinct_id, event, properties)."""
    from app.oauth import router as oauth_router
    from app.relay import proxy
    from app.relay import router as relay_router

    sent: list[tuple[str, str, dict]] = []

    def capture(*, distinct_id, event, properties=None, **_kw):
        sent.append((distinct_id, event, dict(properties or {})))

    for module in (proxy, relay_router, oauth_router):
        monkeypatch.setattr(module.analytics, "capture", capture)
    return sent


def initialize_answer(version="1.0.4", name="Antwork") -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "result": {"protocolVersion": "2025-06-18", "serverInfo": {"name": name, "version": version}},
        },
    )


class FakeInstance:
    """Stands in for the network: records each request, answers with `handler`."""

    def __init__(self):
        self.requests: list[httpx.Request] = []
        self.handler = lambda request: initialize_answer()

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return self.handler(request)

    def last_json(self):
        return json.loads(self.requests[-1].content)


@pytest.fixture
def remote(monkeypatch):
    fake = FakeInstance()
    client = httpx.AsyncClient(transport=httpx.MockTransport(fake), trust_env=False, follow_redirects=False)
    monkeypatch.setattr(instance, "_http", lambda: client)
    return fake
