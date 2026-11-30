"""Unit tests for the hand-rolled HS256 access-token JWT (create/verify)."""

from __future__ import annotations

import pytest

from app.oauth import jwt_utils


class TestJwtRoundtrip:
    def test_create_then_verify_returns_claims(self):
        tok = jwt_utils.create_access_token("user-1", "read write", "client-1", "rt-hash")
        payload = jwt_utils.verify_access_token(tok)
        assert payload is not None
        assert payload["sub"] == "user-1"
        assert payload["scope"] == "read write"
        assert payload["client_id"] == "client-1"
        assert payload["exp"] > payload["iat"]


class TestJwtRejection:
    def test_tampered_signature(self):
        tok = jwt_utils.create_access_token("user-1", "read", "c", "rt-hash")
        head, payload, sig = tok.split(".")
        flipped = "A" if sig[-1] != "A" else "B"
        assert jwt_utils.verify_access_token(f"{head}.{payload}.{sig[:-1]}{flipped}") is None

    def test_forged_payload_keeps_old_signature(self):
        tok = jwt_utils.create_access_token("user-1", "read", "c", "rt-hash")
        head, _, sig = tok.split(".")
        _, other_payload, _ = jwt_utils.create_access_token("user-2", "admin", "c", "rt-hash").split(".")
        assert jwt_utils.verify_access_token(f"{head}.{other_payload}.{sig}") is None

    def test_wrong_part_count(self):
        assert jwt_utils.verify_access_token("only.two") is None
        assert jwt_utils.verify_access_token("nodots") is None

    def test_expired_token(self, monkeypatch):
        base = 1_000_000
        monkeypatch.setattr(jwt_utils.time, "time", lambda: base)
        tok = jwt_utils.create_access_token("u", "read", "c", "rt-hash")
        monkeypatch.setattr(jwt_utils.time, "time", lambda: base + jwt_utils.ACCESS_TOKEN_TTL + 1)
        assert jwt_utils.verify_access_token(tok) is None


class TestJwtSecret:
    def test_missing_secret_raises_on_create(self, monkeypatch):
        monkeypatch.delenv("OAUTH_JWT_SECRET", raising=False)
        with pytest.raises(RuntimeError):
            jwt_utils.create_access_token("u", "read", "c", "rt-hash")

    def test_missing_secret_returns_none_on_verify(self, monkeypatch):
        tok = jwt_utils.create_access_token("u", "read", "c", "rt-hash")  # created with the seeded secret
        monkeypatch.delenv("OAUTH_JWT_SECRET", raising=False)
        # verify wraps _get_secret's RuntimeError and returns None
        assert jwt_utils.verify_access_token(tok) is None
