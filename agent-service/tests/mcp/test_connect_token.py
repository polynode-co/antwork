"""Unit tests for HMAC-signed MCP connect tokens (mint/verify roundtrip)."""

from __future__ import annotations

import pytest

from app.mcp import connect_token


class TestConnectTokenRoundtrip:
    def test_mint_then_verify(self):
        tok = connect_token.mint_connect_token("uid-1", "wid-1")
        claims = connect_token.verify_mcp_connect_token(tok, "social-connect")
        assert claims is not None
        assert claims["uid"] == "uid-1"
        assert claims["wid"] == "wid-1"
        assert claims["intent"] == "social-connect"


class TestConnectTokenRejection:
    def test_intent_mismatch(self):
        tok = connect_token.mint_connect_token("u", "w")
        assert connect_token.verify_mcp_connect_token(tok, "media-upload") is None

    def test_tampered_signature(self):
        tok = connect_token.mint_connect_token("u", "w")
        payload_b64, _sig = tok.rsplit(".", 1)
        forged = f"{payload_b64}.{connect_token._b64url_encode(b'not-the-real-signature')}"
        assert connect_token.verify_mcp_connect_token(forged, "social-connect") is None

    def test_none_and_malformed(self):
        assert connect_token.verify_mcp_connect_token(None, "social-connect") is None
        assert connect_token.verify_mcp_connect_token("no-dot-here", "social-connect") is None
        assert connect_token.verify_mcp_connect_token(".", "social-connect") is None

    def test_expired(self, monkeypatch):
        base = 1_000_000
        monkeypatch.setattr(connect_token.time, "time", lambda: base)
        tok = connect_token.mint_connect_token("u", "w", ttl_seconds=300)
        monkeypatch.setattr(connect_token.time, "time", lambda: base + 301)
        assert connect_token.verify_mcp_connect_token(tok, "social-connect") is None


class TestConnectTokenSecret:
    def test_missing_secret_disables_mint_and_verify(self, monkeypatch):
        monkeypatch.setattr(connect_token, "MCP_CONNECT_SECRET", "")
        assert connect_token.verify_mcp_connect_token("x.y", "social-connect") is None
        with pytest.raises(RuntimeError):
            connect_token.mint_connect_token("u", "w")
