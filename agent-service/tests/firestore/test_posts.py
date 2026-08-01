"""Unit tests for pure posts helpers (timestamp + platformStatus normalization)."""

from __future__ import annotations

from datetime import datetime, timezone

from app.firestore import posts


class TestTimestampToIso:
    def test_none_returns_none(self):
        assert posts._timestamp_to_iso(None) is None

    def test_datetime_uses_isoformat(self):
        dt = datetime(2026, 1, 2, 3, 4, 5, tzinfo=timezone.utc)
        assert posts._timestamp_to_iso(dt) == dt.isoformat()

    def test_string_falls_through_to_str(self):
        assert posts._timestamp_to_iso("2026-01-01T00:00:00Z") == "2026-01-01T00:00:00Z"


class TestNormalizePlatformStatus:
    def test_empty_inputs(self):
        assert posts._normalize_platform_status(None) == {}
        assert posts._normalize_platform_status({}) == {}

    def test_dict_entry_keeps_known_truthy_fields(self):
        raw = {
            "x": {
                "status": "success",
                "postId": "p1",
                "publishedUrl": "https://x.com/p1",
                "errorMessage": "",   # falsy → dropped
                "junk": "ignored",    # not in allowlist → dropped
            }
        }
        assert posts._normalize_platform_status(raw) == {
            "x": {"status": "success", "postId": "p1", "publishedUrl": "https://x.com/p1"}
        }

    def test_legacy_bare_string_entry_is_wrapped(self):
        assert posts._normalize_platform_status({"linkedin": "success"}) == {
            "linkedin": {"status": "success"}
        }

    def test_drops_falsy_optional_fields(self):
        out = posts._normalize_platform_status(
            {"x": {"status": "failed", "postId": None, "errorMessage": "boom"}}
        )
        assert out["x"] == {"status": "failed", "errorMessage": "boom"}
