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
        # `hypercorn.error` logs a traceback for every unhandled request, which
        # would double-file against the FastAPI handler in main.py.
        for name in ("hypercorn.error", "httpx", "google.cloud.firestore"):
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

    def test_dropped_occurrences_are_counted_not_forgotten(self, captured):
        """The bucket caps volume; it must not erase it.

        Without this, a defect firing fifty thousand times a day and one firing
        eight thousand both arrive as ~20 occurrences, so anything ranking
        issues by volume — including the repair loop — ranks them wrong.
        """
        log = logging.getLogger("app.mcp.server")
        for _ in range(200):
            _raise_and_log(log, ValueError("same defect, over and over"))

        filed = len(captured)
        # While the bucket is empty the count has nowhere to ride out on yet,
        # so it accumulates as pending rather than being lost.
        assert errors.bridge_status()["rate_limited_pending"] == 200 - filed

        # Refill the bucket the way real elapsed time would, and the next
        # occurrence carries everything that was dropped in the meantime.
        handler = errors._handler
        assert handler is not None
        with handler._buckets_lock:
            key = next(iter(handler._buckets))
            handler._buckets[key] = (errors._BUCKET_CAPACITY, handler._buckets[key][1])

        _raise_and_log(log, ValueError("same defect, over and over"))

        assert captured[-1]["properties"]["suppressed_since_last"] == 200 - filed
        assert errors.bridge_status()["rate_limited_pending"] == 0

    def test_first_occurrence_reports_nothing_suppressed(self, captured):
        _raise_and_log(logging.getLogger("app.mcp.server"), ValueError("first"))

        assert captured[0]["properties"]["suppressed_since_last"] == 0


class TestBridgeStatus:
    """A dead bridge and a quiet week look identical from outside.

    That ambiguity is what let this service report nothing for its entire
    history without anyone being able to tell, so `/health` carries the counters
    that separate the two.
    """

    def test_reports_not_installed_before_install(self):
        errors.uninstall_for_tests()
        assert errors.bridge_status() == {"installed": False}

    def test_counts_what_it_has_filed(self, captured):
        _raise_and_log(logging.getLogger("app.mcp.server"), ValueError("boom"))

        status = errors.bridge_status()
        assert status["installed"] is True
        assert status["emitted"] == 1
        assert status["emit_failures"] == 0

    def test_counts_emit_failures(self, monkeypatch, captured):
        def explode(*_a, **_kw):
            raise RuntimeError("posthog is down")

        monkeypatch.setattr(errors, "capture_exception", explode)
        _raise_and_log(logging.getLogger("app.mcp.server"), ValueError("boom"))

        # Still silent to the caller, but no longer silent to an operator.
        assert errors.bridge_status()["emit_failures"] == 1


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


class TestOneDefectFilesOneIssue:
    """`MCPRoutingMiddleware` and the FastAPI handler both see the same failure.

    Starlette builds `ServerErrorMiddleware` — which owns the `Exception`
    handler — outermost, ahead of `user_middleware`. So an exception raised
    inside the MCP middleware propagates through both reporters, and before the
    scope flag existed it filed twice: once as `mcp_middleware:<T>` and once as
    `fastapi:unmatched:<T>`, because nothing routes `/mcp`. One defect, two
    issues, each carrying half the occurrences.
    """

    async def test_the_fastapi_handler_defers_when_already_reported(self, monkeypatch):
        from starlette.requests import Request

        from app import main

        filed: list[str] = []
        monkeypatch.setattr(
            main.errors,
            "report_error",
            lambda *a, **kw: filed.append(kw.get("fingerprint", "")),
        )

        scope = {
            "type": "http",
            "method": "POST",
            "path": "/mcp",
            "headers": [],
            main._REPORTED_FLAG: True,
        }
        response = await main.report_unhandled_exception(
            Request(scope), RuntimeError("boom")
        )

        assert filed == []
        assert response.status_code == 500

    async def test_the_fastapi_handler_still_reports_what_nobody_else_saw(
        self, monkeypatch
    ):
        from starlette.requests import Request

        from app import main

        filed: list[str] = []
        monkeypatch.setattr(
            main.errors,
            "report_error",
            lambda *a, **kw: filed.append(kw.get("fingerprint", "")),
        )

        scope = {"type": "http", "method": "POST", "path": "/oauth/token", "headers": []}
        await main.report_unhandled_exception(Request(scope), RuntimeError("boom"))

        assert filed == ["fastapi:unmatched:RuntimeError"]
