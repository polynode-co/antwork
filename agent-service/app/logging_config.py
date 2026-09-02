"""Structured logging for Cloud Logging.

Without this, `logging.basicConfig` writes a plain-text line to stderr and Cloud
Run has nothing to go on: every entry lands at DEFAULT severity, and the only
entries marked ERROR are third-party OpenTelemetry Cloud Trace tracebacks.
Alerting on `severity=ERROR` would be all noise and no signal.

The 54 `logger.warning` calls were worse off still. They are the degradation
signals — a connection stamp that could not be read, a quota lookup that failed,
media processing falling back — and they were invisible twice over: flattened to
DEFAULT here, and below the ERROR threshold of the PostHog bridge in
`app/analytics/errors.py`, which only files records carrying `exc_info`.

Cloud Run assigns stderr a default severity, but a JSON line carrying an explicit
`severity` field overrides it. That is the same mechanism `src/lib/log.ts` uses
on the Next.js side, verified in prd. Python level names map onto Cloud Logging's
severities directly (DEBUG/INFO/WARNING/ERROR/CRITICAL), so no translation table
is needed — only `WARN` and `FATAL`, which stdlib allows as aliases.

Deliberately not a dependency: `structlog` and `python-json-logger` both do more
than this and neither is worth a new package here, especially given
`pyproject.toml` pins `google-api-core<2.35.0` and every added
dependency risks moving that pin.
"""

from __future__ import annotations

import json
import logging
import os
import sys

# stdlib permits these aliases; Cloud Logging does not know them.
_SEVERITY_ALIASES = {"WARN": "WARNING", "FATAL": "CRITICAL"}

# Fields already carried by the LogEntry itself or by the formatter's own
# output. Anything else on the record that is not standard becomes a structured
# field, which is how `logger.info("...", extra={"post_id": x})` reaches
# jsonPayload.post_id.
_RESERVED = frozenset(
    logging.LogRecord("", 0, "", 0, "", (), None).__dict__
) | {"message", "asctime", "taskName"}


class CloudLoggingFormatter(logging.Formatter):
    """Render a record as the single JSON line Cloud Logging expects."""

    def format(self, record: logging.LogRecord) -> str:
        level = record.levelname.upper()
        entry: dict[str, object] = {
            "severity": _SEVERITY_ALIASES.get(level, level),
            "message": record.getMessage(),
            # Dotted logger name, matching the `scope` convention used by the
            # PostHog bridge and by api-error.ts on the Next.js side. Stable and
            # low-cardinality, so it is safe as a log-based metric label.
            "scope": record.name,
            "app_env": os.environ.get("APP_ENV", "unknown"),
        }

        # Cloud Logging renders this inline on the entry rather than burying it
        # in the payload, which is what makes a traceback readable in the UI.
        if record.exc_info:
            entry["message"] = f"{entry['message']}\n{self.formatException(record.exc_info)}"
            # The same predicate the PostHog bridge uses to decide what becomes
            # an `$exception` (app/analytics/errors.py). Emitted as its own
            # field so a Cloud Logging filter can select exactly that
            # population: without it the only way to find a record carrying a
            # traceback is to match the word "Traceback" inside `message`,
            # which is a formatting detail rather than a fact about the record.
            entry["exception"] = True

        entry["logging.googleapis.com/sourceLocation"] = {
            "file": record.pathname,
            "line": str(record.lineno),
            "function": record.funcName,
        }

        for key, value in record.__dict__.items():
            if key in _RESERVED:
                continue
            try:
                json.dumps(value)
            except (TypeError, ValueError):
                # error-reporting: log-only — an extra field that will not
                # serialise must not cost us the line it rides on.
                value = repr(value)
            entry[key] = value

        try:
            return json.dumps(entry)
        except (TypeError, ValueError):
            # error-reporting: log-only — and it must stay that way: reporting a
            # logging failure needs logging. Fall back to the bare essentials so
            # the line survives.
            return json.dumps(
                {"severity": entry["severity"], "message": record.getMessage(), "scope": record.name}
            )


def configure_logging() -> None:
    """Install the JSON formatter as the process's only log handler.

    Called before anything else logs. Replaces handlers rather than adding one,
    so a re-import or a library that called `basicConfig` first cannot leave a
    second plain-text handler duplicating every line.
    """
    level = getattr(logging, os.environ.get("LOG_LEVEL", "INFO").upper(), logging.INFO)

    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(CloudLoggingFormatter())

    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level)

    # uvicorn installs its own handlers on these three, so without this its
    # access log — the highest-volume source in the service — keeps writing
    # plain text and stays at DEFAULT severity. Clearing the handlers lets the
    # records propagate to root and pick up the formatter above.
    for name in ("uvicorn", "uvicorn.access", "uvicorn.error"):
        uvicorn_logger = logging.getLogger(name)
        uvicorn_logger.handlers = []
        uvicorn_logger.propagate = True
