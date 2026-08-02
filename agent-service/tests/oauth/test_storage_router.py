"""Unit tests for OAuth token hashing, expiry coercion and logo sanitization."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone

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


class TestAsDatetime:
    """Expiries moved from ISO strings to real Firestore Timestamps so that a
    native TTL policy can act on them — TTL silently ignores string fields.
    Documents written before that change still carry strings, so reads must
    handle both until the TTL sweeps the last of them.
    """

    def test_naive_iso_string_is_treated_as_utc(self):
        got = storage._as_datetime("2026-07-08T15:00:24.699146")
        assert got == datetime(2026, 7, 8, 15, 0, 24, 699146, tzinfo=timezone.utc)
        assert got.tzinfo is not None

    def test_tz_aware_iso_string_keeps_its_offset(self):
        got = storage._as_datetime("2026-07-08T15:00:24+00:00")
        assert got == datetime(2026, 7, 8, 15, 0, 24, tzinfo=timezone.utc)

    def test_aware_datetime_passes_through(self):
        dt = datetime(2026, 7, 8, 15, 0, 24, tzinfo=timezone.utc)
        assert storage._as_datetime(dt) is dt

    def test_naive_datetime_is_assumed_utc(self):
        got = storage._as_datetime(datetime(2026, 7, 8, 15, 0, 24))
        assert got.tzinfo is timezone.utc

    def test_both_shapes_compare_against_now_identically(self):
        """The comparison in verify_refresh_token must not blow up on either."""
        now = datetime.now(timezone.utc)
        as_str = storage._as_datetime(now.isoformat())
        as_dt = storage._as_datetime(now)
        assert (now > as_str) == (now > as_dt)
