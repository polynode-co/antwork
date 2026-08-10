"""Guards the logging -> PostHog Error Tracking bridge.

The bridge exists because 40 `except` blocks in this service already logged a
traceback and none of them reached PostHog. Its value depends entirely on being
selective: capture everything and the issue list becomes third-party noise that
buries the real defects, which is worse than the silence it replaced.

So these tests are mostly about what it must NOT capture.
"""

from __future__ import annotations

import logging

import pytest

from app import analytics
from app.analytics import errors


@pytest.fixture
def captured(monkeypatch):
    """Install the bridge against a recording client, and remove it after."""
    monkeypatch.setenv("POSTHOG_API_KEY", "phc_test")
    analytics.reset_for_tests()

    sent: list[dict] = []

    class Recording:
        def capture_exception(self, exception, **kwargs):
            sent.append({"exception": exception, **kwargs})

    monkeypatch.setattr(analytics, "_get_client", lambda: Recording())
    # `_standard_properties` resolves this against Firestore. Left real, every
    # test in this file makes a network call on a path that must stay fast
    # enough to sit inside an exception handler.
    monkeypatch.setattr(analytics, "is_internal_user", lambda _uid: False)

    errors.uninstall_for_tests()
    errors.install()
    yield sent
    errors.uninstall_for_tests()
    analytics.reset_for_tests()


def _raise_and_log(logger: logging.Logger, exc: Exception) -> None:
    try:
        raise exc
    except Exception:
        logger.exception("something failed")


class TestWhatItCaptures:
    def test_logger_exception_under_app_is_reported(self, captured):
        _raise_and_log(logging.getLogger("app.mcp.server"), ValueError("boom"))

        assert len(captured) == 1
        assert isinstance(captured[0]["exception"], ValueError)

    def test_fingerprint_is_code_location_not_message(self, captured):
        log = logging.getLogger("app.mcp.server")
        _raise_and_log(log, ValueError("failed for user A"))
        _raise_and_log(log, ValueError("failed for user B"))

        prints = {c["properties"]["$exception_fingerprint"] for c in captured}
        # Two users, two messages, ONE issue. If this ever splits, the PR agent
        # sees a new issue per occurrence instead of one that accumulates.
        assert len(prints) == 1
        assert prints.pop() == "py:app.mcp.server:_raise_and_log:ValueError"

    def test_different_exception_types_group_separately(self, captured):
        log = logging.getLogger("app.mcp.server")
        _raise_and_log(log, ValueError("a"))
        _raise_and_log(log, KeyError("b"))

        assert len({c["properties"]["$exception_fingerprint"] for c in captured}) == 2

    def test_carries_standard_properties(self, captured):
        _raise_and_log(logging.getLogger("app.oauth.router"), RuntimeError("boom"))

        props = captured[0]["properties"]
        # Without these an exception cannot be filtered out of the same charts
        # as the events describing the same request.
        assert props["app_env"]
        assert "is_internal" in props
        assert props["scope"] == "app.oauth.router"


class TestWhatItMustNotCapture:
    def test_log_without_exc_info_is_ignored(self, captured):
        # No traceback, no type — an issue nobody could act on.
        logging.getLogger("app.mcp.server").error("that did not work")

        assert captured == []

    def test_third_party_loggers_are_ignored(self, captured):
        # `uvicorn.error` logs a traceback for every unhandled request, which
        # would double-file against the FastAPI handler in main.py.
        for name in ("uvicorn.error", "httpx", "google.cloud.firestore"):
            _raise_and_log(logging.getLogger(name), ValueError("noise"))

        assert captured == []

    def test_analytics_own_failures_are_ignored(self, captured):
        # `capture_exception` reports its own failures through this same tree.
        # Without the exclusion, a PostHog outage becomes an infinite loop.
        _raise_and_log(logging.getLogger("app.analytics"), ValueError("posthog down"))
        _raise_and_log(logging.getLogger("app.analytics.errors"), ValueError("again"))

        assert captured == []

    def test_warnings_are_ignored(self, captured):
        try:
            raise ValueError("recovered")
        except Exception:
            logging.getLogger("app.mcp.server").warning("retrying", exc_info=True)

        assert captured == []


class TestRateLimit:
    def test_a_hot_loop_cannot_flood_the_issue_list(self, captured):
        log = logging.getLogger("app.mcp.server")
        for _ in range(200):
            _raise_and_log(log, ValueError("same defect, over and over"))

        # Burst allowance only; the rest are dropped rather than filed.
        assert 0 < len(captured) <= errors._BUCKET_CAPACITY

    def test_the_limit_is_per_fingerprint(self, captured):
        log = logging.getLogger("app.mcp.server")
        for _ in range(200):
            _raise_and_log(log, ValueError("noisy"))
        before = len(captured)

        # A different defect must not be silenced by the noisy one's budget.
        _raise_and_log(log, KeyError("quiet but real"))

        assert len(captured) == before + 1


class TestNeverBreaksTheCaller:
    def test_a_failing_capture_does_not_propagate(self, monkeypatch, captured):
        def explode(*_a, **_kw):
            raise RuntimeError("posthog is down")

        monkeypatch.setattr(errors, "capture_exception", explode)

        # The service must keep serving even when reporting is broken.
        _raise_and_log(logging.getLogger("app.mcp.server"), ValueError("boom"))

    def test_reporting_does_not_recurse(self, monkeypatch, captured):
        """A capture that logs its own failure must not re-enter the handler."""
        calls: list[int] = []

        def log_and_fail(*_a, **_kw):
            calls.append(1)
            if len(calls) > 5:
                raise AssertionError("recursed")
            try:
                raise RuntimeError("capture failed")
            except Exception:
                logging.getLogger("app.mcp.server").exception("capture failed")

        monkeypatch.setattr(errors, "capture_exception", log_and_fail)
        _raise_and_log(logging.getLogger("app.mcp.server"), ValueError("boom"))

        assert len(calls) == 1


class TestDistinctId:
    def test_falls_back_to_a_service_identity(self, captured, monkeypatch):
        """Outside a request there is no UID, and `capture_exception` skips a
        falsy one — so without a synthetic id every background-thread defect
        would be silently dropped."""
        import app.mcp.context as context

        def unset():
            raise LookupError("no request context")

        # What a daemon thread or a process-level handler actually sees: the
        # ContextVar has no default, so this raises rather than returning None.
        monkeypatch.setattr(context, "get_user_id", unset)
        monkeypatch.setenv("APP_ENV", "dev")

        _raise_and_log(logging.getLogger("app.oauth.storage"), ValueError("boom"))

        assert captured[0]["distinct_id"] == "service:agent:dev"

    def test_uses_the_request_user_when_there_is_one(self, captured):
        from app.mcp.context import set_user_context

        set_user_context("uid-42", [])
        _raise_and_log(logging.getLogger("app.mcp.server"), ValueError("boom"))

        assert captured[0]["distinct_id"] == "uid-42"
