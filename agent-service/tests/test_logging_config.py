"""The log line is a contract with Cloud Logging, not free text.

Before this existed, entries landed at DEFAULT severity, and the only ones
marked ERROR were third-party OpenTelemetry tracebacks. Alerting on severity
was therefore impossible.

These tests pin the parts that make severity mean something. The one that
matters most is `warning maps to WARNING` — a warning flattened to DEFAULT or
inflated to ERROR is exactly the state this replaced.
"""

from __future__ import annotations

import json
import logging

from app.logging_config import CloudLoggingFormatter, configure_logging


def _render(record: logging.LogRecord) -> dict:
    return json.loads(CloudLoggingFormatter().format(record))


def _record(level: int, msg: str = "hello", **kwargs) -> logging.LogRecord:
    record = logging.LogRecord(
        name=kwargs.pop("name", "app.mcp.server"),
        level=level,
        pathname="/app/app/mcp/server.py",
        lineno=42,
        msg=msg,
        args=kwargs.pop("args", ()),
        exc_info=kwargs.pop("exc_info", None),
        func="create_post",
    )
    for key, value in kwargs.items():
        setattr(record, key, value)
    return record


class TestSeverity:
    def test_warning_maps_to_warning(self):
        # The whole point. Previously indistinguishable from an info line.
        assert _render(_record(logging.WARNING))["severity"] == "WARNING"

    def test_each_level_maps_to_its_cloud_logging_name(self):
        for level, expected in [
            (logging.DEBUG, "DEBUG"),
            (logging.INFO, "INFO"),
            (logging.ERROR, "ERROR"),
            (logging.CRITICAL, "CRITICAL"),
        ]:
            assert _render(_record(level))["severity"] == expected

    def test_stdlib_aliases_are_translated(self):
        # stdlib accepts WARN/FATAL; Cloud Logging does not know them.
        record = _record(logging.WARNING)
        record.levelname = "WARN"
        assert _render(record)["severity"] == "WARNING"


class TestPayload:
    def test_message_is_interpolated_not_raw(self):
        record = _record(logging.INFO, "tool %s failed", args=("create_post",))
        assert _render(record)["message"] == "tool create_post failed"

    def test_logger_name_becomes_a_stable_scope(self):
        # Dotted and low-cardinality, so it is safe as a metric label — the same
        # rule the PostHog bridge and api-error.ts follow.
        assert _render(_record(logging.INFO))["scope"] == "app.mcp.server"

    def test_extra_fields_become_queryable(self):
        # logger.info(..., extra={"post_id": x}) -> jsonPayload.post_id
        out = _render(_record(logging.INFO, post_id="abc123", platform="linkedin"))
        assert out["post_id"] == "abc123"
        assert out["platform"] == "linkedin"

    def test_unserialisable_extras_do_not_lose_the_line(self):
        out = _render(_record(logging.INFO, thing=object()))
        assert out["message"] == "hello"
        assert isinstance(out["thing"], str)

    def test_traceback_rides_on_the_message(self):
        try:
            raise ValueError("boom")
        except ValueError:
            import sys

            out = _render(_record(logging.ERROR, exc_info=sys.exc_info()))
        assert "ValueError: boom" in out["message"]
        assert "Traceback" in out["message"]

    def test_exception_records_are_flagged_for_the_metric(self):
        # `server_error_count` in terraform/app/logging_metrics.tf selects on
        # this field. Matching the word "Traceback" inside `message` would work
        # today but keys an alert to a formatting detail; this is the same
        # predicate the PostHog bridge uses to decide what becomes an
        # `$exception`.
        try:
            raise ValueError("boom")
        except ValueError:
            import sys

            out = _render(_record(logging.ERROR, exc_info=sys.exc_info()))
        assert out["exception"] is True

    def test_plain_errors_are_not_flagged(self):
        # The discriminator that keeps the alert quiet. app.main logs a bare
        # `logger.error` for every MCP request that ends without a response,
        # and none of those is an exception.
        out = _render(_record(logging.ERROR))
        assert "exception" not in out

    def test_source_location_is_reported(self):
        out = _render(_record(logging.INFO))
        assert out["logging.googleapis.com/sourceLocation"]["function"] == "create_post"


class TestConfigure:
    def test_installs_exactly_one_handler(self):
        # Replaces rather than appends: a library calling basicConfig first must
        # not leave a second plain-text handler duplicating every line.
        configure_logging()
        configure_logging()
        assert len(logging.getLogger().handlers) == 1

    def test_uvicorn_loggers_propagate_to_the_json_handler(self):
        # uvicorn installs its own handlers, and its access log is the
        # highest-volume source in the service. Left alone it stays plain text.
        configure_logging()
        for name in ("uvicorn", "uvicorn.access", "uvicorn.error"):
            uvicorn_logger = logging.getLogger(name)
            assert uvicorn_logger.handlers == []
            assert uvicorn_logger.propagate is True
