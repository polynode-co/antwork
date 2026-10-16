"""Bridge from this service's logging into PostHog Error Tracking.

The service had 40 ``except`` blocks that already carried a traceback into Cloud
Logging (``logger.exception``, or ``logger.error(..., exc_info=True)``) and not
one of them reached PostHog, so Error Tracking, and therefore anything reading its issues to decide what to fix, had nothing to work
with on the server side.

Rather than edit 40 call sites, this converts what is already being logged. A
handler on the ``app`` logger turns every ERROR-or-worse record that carries an
exception into an ``$exception`` **with real frames**, which is the thing a
synthesized exception can never have.

Four rules keep it from becoming noise, each of which is load-bearing:

* **Only records that carry ``exc_info``.** A bare ``logger.error("that
  failed")`` has no type and no frames; filing it would create an untitled
  issue nobody can act on. Those stay log lines, which is the intended tier.
* **Only the ``app`` tree.** ``hypercorn.error`` logs a traceback for *every*
  unhandled request exception, which would double-file against the FastAPI
  handler in ``main.py``; ``httpx`` and ``google.cloud`` log errors on retries
  that recover.
* **Never ``app.analytics``.** ``capture_exception`` reports its own failures
  through this same logger tree, so without the exclusion a PostHog outage
  becomes an infinite loop. The thread-local re-entrancy flag is the second
  layer of that same guard.
* **A token bucket per fingerprint.** A hot loop in a publisher must not be
  able to file ten thousand issues overnight.

Grouping is by code location — ``py:<module>:<function>:<ExceptionType>`` — and
never by message. Two users hitting the same broken ``create_post`` produce one
issue rather than two, and the fingerprint doubles as a file pointer for whoever
(or whatever) reads the issue and has to find the code.

Cost, accepted deliberately: the client runs ``sync_mode=True``, so ``emit()``
performs a blocking HTTP POST. That happens on error paths only. Handing it to a
background thread instead would repeat the mistake ``analytics/__init__.py``
already documents — Cloud Run reclaims CPU the moment a response is written, so
the deferred send is the one that never arrives.
"""

from __future__ import annotations

import logging
import os
import threading
import time

from app.analytics import capture_exception

logger = logging.getLogger(__name__)

# The logger this handler attaches to. Attaching here rather than to the root
# logger is what makes the allowlist structural: third-party libraries do not
# propagate through `app`.
_ROOT_LOGGER_NAME = "app"

# Excluded even though they live under `app` — see the module docstring.
_EXCLUDED_PREFIXES = ("app.analytics",)

# Burst allowance and steady-state rate, per fingerprint.
_BUCKET_CAPACITY = 20.0
_BUCKET_REFILL_PER_SECOND = 5.0 / 60.0

_handler: "PostHogErrorHandler | None" = None


def _service_distinct_id() -> str:
    """The id used when no user owns the failure.

    ``capture_exception`` skips a falsy ``distinct_id``, so returning ""  here
    would silently drop every background-thread and process-level defect — the
    exact class of failure this module exists to surface. An exception filed
    against a synthetic service identity is still an issue; one filed against
    nobody is nothing.
    """
    return f"service:agent:{os.environ.get('APP_ENV', 'unknown')}"


def _current_distinct_id() -> str:
    """The Firebase UID of whoever's request is failing, when there is one.

    ``get_user_id`` reads a ``ContextVar`` declared with no default, so it
    raises ``LookupError`` rather than returning ``None`` outside a request —
    which is precisely the background-thread case.

    Imported lazily: ``app.mcp.context`` pulls in the Firestore layer, and this
    module is imported from ``app.analytics``, which the MCP server imports in
    turn.
    """
    try:
        from app.mcp.context import get_user_id

        return get_user_id() or _service_distinct_id()
    except Exception:
        # error-reporting: log-only — `LookupError` outside a request is the
        # normal background-thread case; anything else means the context module
        # is broken, and that must not stop the report being filed.
        return _service_distinct_id()


def fingerprint_for(module: str, function: str, exception: BaseException) -> str:
    """Stable grouping key for a logged exception.

    Code location only. No user id, no workspace id, no message — anything
    per-request would split one defect across an issue per occurrence, and the
    whole point of an issue is that it accumulates.
    """
    return f"py:{module}:{function or 'unknown'}:{type(exception).__name__}"


class PostHogErrorHandler(logging.Handler):
    """Turns logged exceptions into ``$exception`` events. Never raises."""

    def __init__(self, level: int = logging.ERROR) -> None:
        super().__init__(level)
        self._local = threading.local()
        self._buckets: dict[str, tuple[float, float]] = {}
        self._suppressed: dict[str, int] = {}
        self._buckets_lock = threading.Lock()
        self._emit_failures = 0
        self._emitted = 0

    def emit(self, record: logging.LogRecord) -> None:
        try:
            self._emit(record)
        except Exception:
            # error-reporting: log-only — see the counter below.
            # Deliberately silent, and deliberately not `logger.warning`:
            # logging from inside a logging handler is how this becomes a loop.
            # `logging.Handler.handleError` would also write to stderr, which on
            # a hot error path is its own denial of service.
            #
            # Counted, though. Silence was the whole problem: a bridge that has
            # been throwing on every record looks exactly like a bridge with
            # nothing to report, and the second is what an empty Error Tracking
            # dashboard is normally taken to mean. `bridge_status()` puts the
            # difference on /health.
            self._emit_failures += 1

    def _emit(self, record: logging.LogRecord) -> None:
        if not record.exc_info:
            return

        name = record.name or ""
        if not (name == _ROOT_LOGGER_NAME or name.startswith(_ROOT_LOGGER_NAME + ".")):
            return
        if name.startswith(_EXCLUDED_PREFIXES):
            return

        if getattr(self._local, "busy", False):
            return

        exception = record.exc_info[1]
        if not isinstance(exception, BaseException):
            return

        key = fingerprint_for(name, record.funcName, exception)
        allowed, suppressed = self._allow(key)
        if not allowed:
            return

        self._local.busy = True
        try:
            capture_exception(
                _current_distinct_id(),
                exception,
                {
                    "$exception_fingerprint": key,
                    # `scope` matches the dotted convention the Next.js side
                    # uses, so an issue reads the same whichever half raised it.
                    "scope": name,
                    "function": record.funcName,
                    "line": record.lineno,
                    "log_message": record.getMessage()[:300],
                    # How many occurrences the token bucket dropped since the
                    # last one it let through. Without this, occurrence count
                    # saturates at the bucket rate and a defect firing fifty
                    # thousand times a day is indistinguishable from one firing
                    # eight thousand — so anything ranking issues by volume,
                    # including the repair loop, ranks them wrong.
                    "suppressed_since_last": suppressed,
                },
            )
            self._emitted += 1
        finally:
            self._local.busy = False

    def _allow(self, key: str) -> tuple[bool, int]:
        """Token bucket, per fingerprint.

        Returns whether to send, and how many occurrences of this fingerprint
        were dropped since the last one that got through.

        The dict is unbounded in principle but bounded in practice: keys are
        derived from module, function and exception type, so their number is a
        property of the source tree, not of traffic.
        """
        now = time.monotonic()
        with self._buckets_lock:
            tokens, last = self._buckets.get(key, (_BUCKET_CAPACITY, now))
            tokens = min(
                _BUCKET_CAPACITY, tokens + (now - last) * _BUCKET_REFILL_PER_SECOND
            )
            if tokens < 1.0:
                self._buckets[key] = (tokens, now)
                self._suppressed[key] = self._suppressed.get(key, 0) + 1
                return False, 0
            self._buckets[key] = (tokens - 1.0, now)
            return True, self._suppressed.pop(key, 0)

    def status(self) -> dict[str, int]:
        """Counters for ``/health``. See ``bridge_status``."""
        with self._buckets_lock:
            pending = sum(self._suppressed.values())
        return {
            "emitted": self._emitted,
            "emit_failures": self._emit_failures,
            "rate_limited_pending": pending,
        }


def install() -> None:
    """Attach the handler to the ``app`` logger. Idempotent.

    Called from the FastAPI lifespan rather than at import so that importing
    ``app.*`` in a test does not silently start reporting.
    """
    global _handler
    if _handler is not None:
        return

    _handler = PostHogErrorHandler()
    logging.getLogger(_ROOT_LOGGER_NAME).addHandler(_handler)
    logger.info("[analytics] error->PostHog bridge installed")


def bridge_status() -> dict[str, object]:
    """Whether the bridge is attached, and what it has done since boot.

    Exposed on ``/health`` because the failure this module is most likely to
    suffer is indistinguishable from success at a distance. If ``install()``
    never ran, or ``emit`` has been raising on every record, Error Tracking is
    empty — which looks exactly like a quiet week. ``installed: false`` or a
    rising ``emit_failures`` tells the two apart without shipping a test error
    to production to find out.
    """
    if _handler is None:
        return {"installed": False}
    return {"installed": True, **_handler.status()}


def uninstall_for_tests() -> None:
    """Detach the handler and drop its rate-limit state."""
    global _handler
    if _handler is None:
        return
    logging.getLogger(_ROOT_LOGGER_NAME).removeHandler(_handler)
    _handler = None


def report_error(
    exception: BaseException,
    scope: str,
    *,
    distinct_id: str | None = None,
    fingerprint: str | None = None,
    **properties: object,
) -> None:
    """File an ``$exception`` explicitly, for callers holding an exception but
    not logging it with a traceback.

    Prefer ``logger.exception`` — it reaches Cloud Logging *and* this bridge in
    one call. Use this where the failure is known but no log line belongs, or
    where the fingerprint has to differ from the code location.
    """
    capture_exception(
        distinct_id or _current_distinct_id(),
        exception,
        {
            "$exception_fingerprint": fingerprint
            or fingerprint_for(scope, "", exception),
            "scope": scope,
            **properties,
        },
    )
