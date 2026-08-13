"""PostHog capture for the agent service.

Until this existed the agent service reported nothing to PostHog — no
dependency, no capture, no identify. Antwork is MCP-first, so the surface where
users actually connect an AI client and draft posts was the one surface with no
analytics at all: an LLM-authored post and a newly connected Claude client were
both invisible, and every funnel stopped at the browser.

Two deliberate choices, both about Cloud Run:

* ``sync_mode=True`` makes ``capture()`` a blocking HTTP call. The default
  background flusher batches and sends later, but Cloud Run reclaims CPU from
  an instance the moment its response is written, so "later" frequently never
  arrives.
* Callers invoke this inline and let it block, rather than copying the
  ``threading.Thread(daemon=True)`` fire-and-forget pattern. A
  daemon thread on a throttled instance is precisely how an event is lost.
  That pattern is fine for a Firestore write nobody reads; it is not fine here.

Everything degrades to silence. No API key configured means every function is a
no-op, and no failure in here may ever propagate to the caller — analytics must
not be able to break a token exchange or a tool call.
"""

import asyncio
import functools
import logging
import os
from typing import Any

from app.analytics.internal import is_internal_user

logger = logging.getLogger(__name__)

_client: Any = None
_initialized = False


def _get_client() -> Any:
    """Lazily build the PostHog client. Returns None when unconfigured."""
    global _client, _initialized
    if _initialized:
        return _client

    _initialized = True
    api_key = os.environ.get("POSTHOG_API_KEY")
    if not api_key:
        logger.info("[analytics] POSTHOG_API_KEY not set — analytics disabled")
        return None

    try:
        from posthog import Posthog

        _client = Posthog(
            project_api_key=api_key,
            host=os.environ.get("POSTHOG_HOST", "https://eu.i.posthog.com"),
            # Blocking send; see module docstring.
            sync_mode=True,
            # Covers `sys.excepthook` and `threading.excepthook` — nothing else.
            # Concretely that is interpreter-level crashes and the daemon thread
            # `main.py` spawns for `update_client_last_active`, whose failures
            # had no observer at all. It does NOT cover FastAPI request
            # handlers: Starlette catches those long before the excepthook, so
            # the `@app.exception_handler` in `main.py` is not redundant with
            # this and must not be deleted on the assumption that it is.
            enable_exception_autocapture=True,
            # Which frames are ours. Without these, PostHog cannot tell this
            # service's code from `site-packages`, and an issue's title and
            # preview end up naming a library rather than the file to fix.
            project_root="/app",
            in_app_modules=["app"],
            # Merged into every event, `$exception` included. `$release` is the
            # handle that ties an issue back to the deploy that introduced it —
            # the Python half had no equivalent of the frontend's source-map
            # release until now.
            super_properties={
                "service": "agent",
                "$release": os.environ.get("COMMIT_SHA") or "unknown",
            },
        )
    except Exception as e:  # pragma: no cover - import/config failure
        # error-reporting: log-only — reporting a PostHog failure to PostHog is
        # circular. This is the one failure the bridge structurally cannot see,
        # which is why /health exposes `error_bridge` instead.
        logger.error("[analytics] failed to initialize PostHog: %s", e)
        _client = None

    return _client


def _standard_properties(distinct_id: str, properties: dict | None) -> dict:
    """The dimensions every event from this service carries.

    Shared by ``capture`` and ``capture_exception`` on purpose: an exception
    that lacks ``is_internal`` or ``app_env`` cannot be filtered out of the same
    charts as the event that describes the same tool call, so the two would
    disagree about how many failures a real user saw.
    """
    props = dict(properties or {})
    props["app_env"] = os.environ.get("APP_ENV", "unknown")
    # The MCP server is not a "surface" the browser knows about, but every
    # funnel query splits on this dimension, so it has to be present.
    props.setdefault("surface", "mcp")
    # Tagged, not dropped — see internal.py. Dropping would make prd
    # unverifiable for the only person able to verify it, which is the trap the
    # browser-side opt-out fell into. Do NOT add `is_internal` to the DEV
    # project's test-account filter: dev is where instrumentation is proven and
    # he is its only user.
    props["is_internal"] = is_internal_user(distinct_id)
    return props


def capture(
    distinct_id: str,
    event: str,
    properties: dict | None = None,
    set_properties: dict | None = None,
    set_once_properties: dict | None = None,
) -> None:
    """Send one event. Never raises.

    ``distinct_id`` must be the Firebase UID. The web app identifies against
    the same value (``auth-context.tsx`` -> ``identify(firebaseUser.uid)``), so
    PostHog stitches the two surfaces onto one person with no ``alias`` call.

    ``set_properties`` / ``set_once_properties`` become ``$set`` / ``$set_once``
    on the person. The server is authoritative for facts the browser cannot see
    — whether an AI client is connected, and when it first was.
    """
    client = _get_client()
    if client is None or not distinct_id:
        return

    props = _standard_properties(distinct_id, properties)
    if set_properties:
        props["$set"] = set_properties
    if set_once_properties:
        props["$set_once"] = set_once_properties

    try:
        client.capture(distinct_id=distinct_id, event=event, properties=props)
    except Exception as e:
        # error-reporting: log-only — analytics must never break the request
        # that triggered it, and reporting a capture failure needs capture.
        logger.warning("[analytics] capture failed for %s: %s", event, e)


async def capture_async(*args: Any, **kwargs: Any) -> None:
    """``capture`` for async callers.

    ``capture`` is a blocking HTTP call by design (see module docstring), so
    calling it directly from a coroutine would stall the event loop for the
    duration of the round-trip. Awaited rather than fire-and-forget: an
    un-awaited task on Cloud Run is not guaranteed to run before the instance
    loses CPU.
    """
    await asyncio.to_thread(functools.partial(capture, *args, **kwargs))


def capture_exception(
    distinct_id: str,
    exception: BaseException,
    properties: dict | None = None,
) -> None:
    """Send one ``$exception`` for error tracking. Never raises.

    Separate from ``capture`` because PostHog treats ``$exception`` as its own
    kind of event: it feeds Error Tracking, which groups exceptions into issues,
    and issues are what Self-driving reads when it decides whether there is a
    fix worth opening a pull request for. A tool failure recorded only as a
    property on ``mcp_tool_invoked`` is queryable but invisible to all of that.

    These exceptions are synthesized from a response payload rather than caught
    off a raised error, so they arrive with no stack trace. Grouping therefore
    rests entirely on the type, the message, and the explicit
    ``$exception_fingerprint`` the caller sets — which is why the fingerprint
    has to be stable per (tool, failure) and must not include anything
    per-user or per-request.
    """
    client = _get_client()
    if client is None or not distinct_id:
        return

    props = _standard_properties(distinct_id, properties)
    try:
        client.capture_exception(exception, distinct_id=distinct_id, properties=props)
    except Exception as e:
        # error-reporting: log-only — same circularity as `capture` above.
        logger.warning("[analytics] capture_exception failed: %s", e)


async def capture_exception_async(*args: Any, **kwargs: Any) -> None:
    """``capture_exception`` for async callers. See ``capture_async``."""
    await asyncio.to_thread(functools.partial(capture_exception, *args, **kwargs))


def reset_for_tests() -> None:
    """Drop the memoized client so tests can re-read the environment."""
    global _client, _initialized
    _client = None
    _initialized = False
