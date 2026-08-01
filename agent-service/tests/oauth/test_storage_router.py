"""Unit tests for OAuth token hashing and consent-screen logo sanitization."""

from __future__ import annotations

import hashlib

import pytest

from app.oauth import router, storage


class TestHash:
    def test_matches_sha256_hexdigest(self):
        assert storage._hash("abc") == hashlib.sha256(b"abc").hexdigest()

    def test_deterministic_and_distinct(self):
        assert storage._hash("token-a") == storage._hash("token-a")
        assert storage._hash("token-a") != storage._hash("token-b")

    def test_hex_length_is_64(self):
        assert len(storage._hash("anything")) == 64


class TestSanitizeLogoUri:
    def test_https_passes_through(self):
        url = "https://cdn.example.com/logo.png"
        assert router._sanitize_logo_uri(url) == url

    @pytest.mark.parametrize(
        "uri",
        [
            "http://example.com/logo.png",
            "data:image/png;base64,AAAA",
            "javascript:alert(1)",
            "ftp://example.com/logo.png",
            "https://",  # scheme ok but no netloc
        ],
    )
    def test_non_https_or_no_host_rejected(self, uri):
        assert router._sanitize_logo_uri(uri) is None

    def test_none_and_empty(self):
        assert router._sanitize_logo_uri(None) is None
        assert router._sanitize_logo_uri("") is None
