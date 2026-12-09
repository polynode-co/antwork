"""The stored API key's encryption, and its agreement with `src/lib/crypto/sealed.ts`."""

from __future__ import annotations

import base64
import json
from pathlib import Path

import pytest

from app.relay import sealed

LABEL = "self-hosted-api-key"
PLAIN = "ak_0123456789abcdef_" + "A" * 42 + "b"
DATA_KEY = base64.b64encode(bytes(range(32))).decode()

# Opened by `test/unit/sealed-python-twin.test.ts` with the TypeScript module.
FIXTURE = Path(__file__).resolve().parents[3] / "test" / "fixtures" / "sealed-python-twin.json"


@pytest.fixture
def no_data_keys(monkeypatch):
    monkeypatch.delenv("DATA_ENCRYPTION_KEYS", raising=False)


def test_legacy_round_trip(no_data_keys):
    value = sealed.seal(LABEL, PLAIN)
    assert value and not value.startswith("dek:")
    assert PLAIN not in value
    assert sealed.open_sealed(LABEL, value) == PLAIN


def test_data_key_round_trip_names_its_key(monkeypatch):
    monkeypatch.setenv("DATA_ENCRYPTION_KEYS", f"k1:{DATA_KEY}")
    value = sealed.seal(LABEL, PLAIN)
    assert value.startswith("dek:k1:")
    assert sealed.open_sealed(LABEL, value) == PLAIN


def test_an_older_listed_key_still_opens(monkeypatch):
    monkeypatch.setenv("DATA_ENCRYPTION_KEYS", f"k1:{DATA_KEY}")
    value = sealed.seal(LABEL, PLAIN)
    other = base64.b64encode(bytes(32)).decode()
    monkeypatch.setenv("DATA_ENCRYPTION_KEYS", f"k2:{other},k1:{DATA_KEY}")
    assert sealed.open_sealed(LABEL, value) == PLAIN
    monkeypatch.setenv("DATA_ENCRYPTION_KEYS", f"k2:{other}")
    assert sealed.open_sealed(LABEL, value) is None


def test_two_seals_differ(no_data_keys):
    assert sealed.seal(LABEL, PLAIN) != sealed.seal(LABEL, PLAIN)


@pytest.mark.parametrize("mutate", ["label", "tamper", "garbage", "empty", "none"])
def test_nothing_else_opens(no_data_keys, mutate):
    value = sealed.seal(LABEL, PLAIN)
    if mutate == "label":
        assert sealed.open_sealed("another-label", value) is None
    elif mutate == "tamper":
        flipped = value[:-2] + ("A" if value[-2] != "A" else "B") + value[-1]
        assert sealed.open_sealed(LABEL, flipped) is None
    elif mutate == "garbage":
        assert sealed.open_sealed(LABEL, "dek:k1:not-base64!") is None
    elif mutate == "empty":
        assert sealed.open_sealed(LABEL, "") is None
    else:
        assert sealed.open_sealed(LABEL, None) is None


def test_nothing_to_seal_with(monkeypatch):
    monkeypatch.delenv("DATA_ENCRYPTION_KEYS", raising=False)
    monkeypatch.setenv("MCP_CONNECT_SECRET", "")
    assert sealed.seal(LABEL, PLAIN) is None


def test_malformed_data_keys_are_skipped():
    assert sealed.data_keys("bad,k1:short,K2:" + DATA_KEY) == []
    assert [k for k, _ in sealed.data_keys(f"k1:{DATA_KEY},k1:{DATA_KEY}")] == ["k1"]


def test_the_typescript_twin_fixture_opens_here(monkeypatch):
    """The fixture `sealed-python-twin.test.ts` opens with `sealed.ts`."""
    data = json.loads(FIXTURE.read_text())
    monkeypatch.setenv("DATA_ENCRYPTION_KEYS", data["dataEncryptionKeys"])
    monkeypatch.setenv("MCP_CONNECT_SECRET", data["mcpConnectSecret"])
    assert sealed.open_sealed(data["label"], data["dataKeySealed"]) == data["plain"]
    assert sealed.open_sealed(data["label"], data["legacySealed"]) == data["plain"]
