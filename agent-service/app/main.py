"""FastAPI application: GET /health, /mcp (MCP Streamable HTTP), OAuth endpoints."""

from __future__ import annotations

import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from mcp.server.transport_security import TransportSecuritySettings
from posthog.mcp.asgi import get_mcp_session
from starlette.responses import JSONResponse as StarletteJSONResponse
from starlette.responses import PlainTextResponse, RedirectResponse
from starlette.responses import Response as StarletteResponse
from starlette.types import ASGIApp, Receive, Scope, Send

# The Hypercorn HTTP/2 fixes, imported here because this is the one module the
# serving process is guaranteed to load. Hypercorn's default `workers = 1`
# starts the server in a *spawned* child that gets the config pickled and
# never imports `app.hypercorn_config`, so importing them only there left
# the serving process unpatched (#3204).
from app import (
    analytics,
    h2_patch,  # noqa: F401  (data for closed HTTP/2 streams must not wedge the connection)
    h2_watchdog,  # noqa: F401  (a stuck connection reader aborts the connection)
)
from app.analytics import errors, mcp_results, mcp_sdk
from app.analytics.client_identity import request_client_name, request_protocol_version
from app.analytics.client_surface import client_surface
from app.client_address import caller_ip_from_scope
from app.config import AGENT_PUBLIC_URL, GOOGLE_CLOUD_PROJECT, NEXTJS_PUBLIC_URL
from app.json_surrogates import mend_lone_surrogates
from app.logging_config import configure_logging
from app.mcp import api_key_policy
from app.mcp import events as mcp_events
from app.mcp.api_keys import (
    API_KEY_CLIENT_NAME,
    is_api_key_client,
    looks_like_api_key,
    verify_api_key,
)
from app.mcp.auth import verify_oauth_token
from app.mcp.context import set_client_name, set_user_context
from app.mcp.rate_limit import SlidingWindowLimiter
from app.mcp.server import REGISTERED_TOOL_NAMES
from app.mcp.server import mcp as mcp_server
from app.mcp.server_path import MistypedMcpPathMiddleware
from app.oauth.router import router as oauth_router
from app.oauth.storage import get_client, set_client_info_name, set_client_surface, update_client_last_active
from app.previews.router import router as previews_router
from app.relay import proxy as relay_proxy
from app.relay.connections import connection_id_of
from app.relay.router import router as relay_router
from app.uploads.router import router as uploads_router

# Structured JSON on stderr with an explicit `severity`, replacing the previous
# plain-text basicConfig. See app/logging_config.py for why: every line this
# service wrote was landing at DEFAULT severity, so nothing could be alerted on.
configure_logging()
logger = logging.getLogger(__name__)

# Set on the ASGI scope by `MCPRoutingMiddleware` when it has already filed an
# `$exception` for the failure now propagating. `report_unhandled_exception`
# checks it so one defect does not become two issues. Namespaced because the
# scope dict is shared with Starlette and anything else in the stack.
_REPORTED_FLAG = "antwork.error_reported"

# Cap on the client-supplied tool name carried into analytics properties.
_MAX_TOOL_NAME_LENGTH = 60


def _setup_cloud_trace() -> None:
    """Configure OpenTelemetry with Cloud Trace exporter, on Cloud Run only.

    TWO GUARDS, and each one was a real failure locally.

    `K_SERVICE` is set by Cloud Run and by nothing else, so it is the honest
    test for "this process is deployed". Without it the exporter ran on every
    developer laptop, where there is nothing to trace and no reason to ship
    spans anywhere.

    `project_id` is passed explicitly because `CloudTraceSpanExporter()` does
    NOT read `GOOGLE_CLOUD_PROJECT`. With no argument it calls
    `google.auth.default()`, which for a developer's ADC returns the credential
    file's quota project — whatever repo they last ran `gcloud auth
    application-default login` for. That is how this service ended up batching
    spans at an unrelated project of the developer's, and logging a
    PERMISSION_DENIED traceback for every batch:

        Cloud Trace API has not been used in project <another-project>
        before or it is disabled

    Note the exporter fails on EXPORT, on a background thread inside
    `BatchSpanProcessor` — the try/except here cannot catch it, which is why
    the noise survived a wrapper that looks like it handles everything. The fix
    has to be to not point it at the wrong project in the first place.

    `firestore/client.py:_ensure_app` pins the same value for the same reason;
    this is the second place ADC could quietly redirect us.
    """
    if not os.environ.get("K_SERVICE"):
        logger.info("Not on Cloud Run, tracing disabled")
        return

    try:
        from opentelemetry import trace
        from opentelemetry.exporter.cloud_trace import CloudTraceSpanExporter
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        exporter = CloudTraceSpanExporter(project_id=GOOGLE_CLOUD_PROJECT or None)
        provider = TracerProvider()
        provider.add_span_processor(BatchSpanProcessor(exporter))
        trace.set_tracer_provider(provider)
        logger.info(
            "Cloud Trace exporter configured for project %s",
            GOOGLE_CLOUD_PROJECT or "(from ADC)",
        )
    except ImportError:
        # error-reporting: log-only — tracing is optional and absent locally.
        logger.info("Cloud Trace dependencies not available, tracing disabled")
    except Exception as e:
        # error-reporting: log-only — the service runs fine untraced, and this
        # fires before the bridge is installed anyway.
        logger.warning("Failed to configure Cloud Trace: %s", e)


# The largest MCP request we accept. The SDK (mcp 2.x) defaults to 4 MiB, which
# arrived with the 2.0 upgrade (2026-08-17) and silently broke the since-removed
# post card's "Add media": it sent the file base64-encoded through a tool call,
# and base64 adds a third, so any image over about 3 MB came back HTTP 413. A user's Instagram
# drafts sat unpublished on 2026-10-11 because
# of it. No tool takes file bytes any more; the limit stays where it is.
#
# 30 MiB: a 10 MB image is about 13.4 MB on the wire, and Cloud Run refuses any
# request over 32 MiB before it reaches us anyway. Videos past ~22 MB still
# exceed that ceiling and need a direct upload rather than this path.
# Unauthenticated requests are refused by `MCPRoutingMiddleware` before the
# SDK reads a body, so this only raises what a signed-in client can send.
MCP_MAX_REQUEST_BODY_BYTES = 30 * 1024 * 1024

# Trigger lazy init of MCP session manager. `session_manager` raises unless
# streamable_http_app() has run, so this call is load-bearing despite the
# discarded return value.
#
# mcp 2.0 moved the transport options off the server constructor and onto this
# call, so they live here now rather than beside `instructions=` in server.py.
# All three keep their pre-2.0 values: Cloud Run gives us no sticky sessions, so
# the transport stays stateless with plain JSON responses, and DNS-rebinding
# protection stays off because the service is reached through the load balancer
# under a different Host than it binds.

# Before the app is built: `instrument()` wraps `streamable_http_app()`, and an
# app built first would carry no PostHog session middleware. See
# `app/analytics/mcp_sdk.py`.
mcp_sdk.instrument_server(mcp_server)

_ = mcp_server.streamable_http_app(
    stateless_http=True,
    json_response=True,
    transport_security=TransportSecuritySettings(
        enable_dns_rebinding_protection=False
    ),
    max_request_body_size=MCP_MAX_REQUEST_BODY_BYTES,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup/shutdown lifecycle."""
    _setup_cloud_trace()
    # Installed here rather than at import so that importing `app.*` in a test
    # does not start reporting to PostHog as a side effect.
    errors.install()
    async with mcp_server.session_manager.run():
        try:
            yield
        finally:
            mcp_sdk.shutdown()


# ---------------------------------------------------------------------------
# ASGI middleware: intercept /mcp before FastAPI, delegate to MCP handler
# ---------------------------------------------------------------------------


def _get_base_url() -> str:
    return AGENT_PUBLIC_URL


def _origin_is_allowed(origin: str) -> bool:
    """Allow Origin headers from known first-party hosts and registered MCP clients.

    The MCP spec REQUIRES servers to validate Origin on Streamable HTTP to prevent
    DNS rebinding attacks from browser-based attackers. We accept:
      - Empty/missing Origin (native MCP clients like Claude Desktop don't send one)
      - First-party app origins (antwork.io, dev.antwork.io, localhost during dev)
      - Anthropic / Claude origins for the connectors directory
    """
    if not origin:
        return True  # native, non-browser clients
    base = _get_base_url().rstrip("/")
    allowed = {
        base,
        "https://antwork.io",
        "https://www.antwork.io",
        "https://dev.antwork.io",
        "https://api.antwork.io",
        "https://claude.ai",
        "https://claude.com",
        "https://www.claude.com",
        "https://console.anthropic.com",
        os.environ.get("NEXTJS_PUBLIC_URL", ""),
    }
    if origin in allowed:
        return True
    # Allow any localhost port during local dev
    if origin.startswith("http://localhost") or origin.startswith("http://127.0.0.1"):
        return True
    return False


# Process-wide cache of `clientInfo.name` keyed by OAuth client_id. MCP
# `initialize` carries the name once per session; subsequent `tools/call`
# requests on the same OAuth client inherit it. Bounded growth in practice
# — one entry per registered MCP client integration (Claude.ai connector,
# Claude Code, custom integrations) per pod lifetime.
_CLIENT_NAME_CACHE: dict[str, str] = {}

# Canonical client name for ANALYTICS, from the OAuth registration — a different
# thing from `_CLIENT_NAME_CACHE` above, which holds the MCP handshake name that
# tool logs report (`get_client_name()`).
#
# They must not be conflated. Observed in dev on 2026-08-02, one Claude.ai
# connection produced three `initialize` handshakes 4 seconds apart carrying
# "Anthropic/Toolbox", "Anthropic/ClaudeAI" and "claude-ai", while its OAuth
# registration was "Claude". Reporting the handshake name meant one connection
# fragmented into four client names across the funnel, and which one landed on
# a given tool call was a last-write-wins race against the cache above.
_OAUTH_CLIENT_NAME_CACHE: dict[str, str] = {}

# The app label last persisted per client_id on this pod, so the web app's
# `last_client_surface` is written once per pod per client, not per request.
# See `_remember_client_surface`.
_CLIENT_SURFACE_WRITTEN: dict[str, str] = {}


async def _remember_client_surface(
    client_id: str, name: str | None, user_agent: str | None = None
) -> None:
    """Persist the client's app for the web app, when it is known and changed.

    Awaited, like `set_client_info_name`: it runs once per pod per client, so
    the latency is a one-off, and no write outlives its request.
    """
    if is_api_key_client(client_id):
        # No `oauth_clients` document to write to.
        return
    surface = client_surface(name, user_agent)
    if surface in ("unknown", "other") or _CLIENT_SURFACE_WRITTEN.get(client_id) == surface:
        return
    _CLIENT_SURFACE_WRITTEN[client_id] = surface
    await asyncio.to_thread(set_client_surface, client_id, surface)



# Last known app per client_id, read back from `oauth_clients.last_client_surface`
# for a tool call that names no client. Pod-local, one Firestore read per client
# per pod; a miss is cached as "" so an unnamed client is not re-read per call.
_CLIENT_SURFACE_READ: dict[str, str] = {}


def _last_known_surface(client_id: str) -> str | None:
    """This client's last named app, for a tool call that carries no name.

    The case it exists for: a claude.ai connection names itself
    on the 2026-07-28 protocol, but the calls its MCP-App iframes made (the
    connection card polling `list_social_accounts`) arrived on 2025-11-25 with
    no `_meta` and no `initialize`, so they reported "Unknown". Same OAuth client, same app, seconds apart.

    Analytics ONLY, like `client_identity`: never feeds `_CLIENT_NAME_CACHE`.
    """
    if is_api_key_client(client_id):
        return None
    surface = _CLIENT_SURFACE_WRITTEN.get(client_id) or _CLIENT_SURFACE_READ.get(client_id)
    if surface is None:
        try:
            stored = (get_client(client_id) or {}).get("last_client_surface")
        except Exception:
            # error-reporting: log-only — a failed read leaves the call
            # unidentified, which is what it was before this fallback.
            logger.warning("[mcp] last-surface lookup failed for %s", client_id)
            return None
        surface = stored if isinstance(stored, str) else ""
        _CLIENT_SURFACE_READ[client_id] = surface
    return surface if surface and surface not in ("unknown", "other") else None


# API-key Bearer tokens (see `app/mcp/api_keys.py`). Failed attempts are limited
# per client address, so a key-guessing sweep is slow and costs one Firestore
# read per distinct key id per minute at most (negative results are cached).
# A 256-bit secret is not guessable anyway; this is about cost and noise.
# Successful calls are limited per key, generously: a CI job or agent loop is
# legitimate traffic, a runaway one should not take the instance with it.
_API_KEY_FAILURE_LIMITER = SlidingWindowLimiter(limit=30, window_seconds=600)
_API_KEY_REQUEST_LIMITER = SlidingWindowLimiter(limit=600, window_seconds=60)


def _client_address(headers: dict[bytes, bytes], scope: Scope) -> str:
    """The caller's address (`app/client_address.py`), "unknown" when there is none."""
    return caller_ip_from_scope(headers, scope) or "unknown"


def _api_key_policy_refusal(refusal: dict) -> StarletteJSONResponse:
    """The REST API's answer for the same refusal, in this endpoint's error shape."""
    if refusal.get("code") == "rate_limit_daily":
        return StarletteJSONResponse(
            {
                "error": "rate_limit_daily",
                "error_description": refusal.get("message") or "Daily request limit reached for this API key.",
            },
            status_code=429,
            headers={"Retry-After": str(max(1, int(refusal.get("retryAfter") or 0) + 1))},
        )
    return StarletteJSONResponse(
        {
            "error": "subscription_inactive",
            "error_description": refusal.get("message")
            or "The account behind this API key does not have an active subscription.",
        },
        status_code=403,
    )


def _too_many_requests(retry_after: float) -> StarletteJSONResponse:
    return StarletteJSONResponse(
        {"error": "rate_limited", "error_description": "Too many requests. Retry later."},
        status_code=429,
        headers={"Retry-After": str(max(1, int(retry_after) + 1))},
    )

# How much of a `tools/call` response to hold in memory while classifying it.
# The JSON-RPC envelope that says whether the call failed sits at the front of
# the document; the rest is the tool's payload, which can be a full media list.
_MAX_CAPTURED_RESPONSE_BYTES = 64 * 1024


def _canonical_client_name(client_id: str) -> str:
    """The OAuth-registered client name, memoized per pod.

    This is the name every analytics event reports, so a breakdown by
    `client_name` groups one connection as one client. Memoized because the
    tool-call path is hot and this would otherwise be a Firestore read per call.
    """
    if is_api_key_client(client_id):
        # Not an `oauth_clients` document; there is no registration to read.
        return API_KEY_CLIENT_NAME
    cached = _OAUTH_CLIENT_NAME_CACHE.get(client_id)
    if cached:
        return cached
    try:
        name = (get_client(client_id) or {}).get("client_name") or "Unknown"
    except Exception:
        # error-reporting: log-only — degrades an analytics label to "Unknown"
        # on a hot path. Nothing user-facing depends on it, and filing per
        # transient Firestore blip would be pure noise.
        logger.warning("[mcp] client-name lookup failed for %s", client_id)
        return "Unknown"  # don't cache a lookup failure
    _OAUTH_CLIENT_NAME_CACHE[client_id] = name
    return name


def _handshake_client_name(client_id: str) -> str | None:
    """The MCP handshake name, from this pod's cache or from Firestore.

    Tool logs report this name (`get_client_name()`), and it used to come from
    `_CLIENT_NAME_CACHE` alone — a process-wide dict that only an `initialize`
    on THIS instance fills. Cloud Run runs several, so a `tools/call` landing
    elsewhere resolved to None.

    That is a wrong answer that changes between consecutive calls. Observed in
    prd on 2026-08-31: a ChatGPT session where a file-attach tool logged
    `client=None` and `get_post` six seconds later identified ChatGPT.

    NOT `_canonical_client_name`, which reads the OAuth REGISTRATION name.
    Those differ where it matters most: a call can carry registration name
    "Claude" with handshake name "claude-code", and falling back to the
    registration name would report every Claude Code call as claude.ai.
    """
    cached = _CLIENT_NAME_CACHE.get(client_id)
    if cached:
        return cached
    if is_api_key_client(client_id):
        # Only this pod's handshake cache knows an API-key session's client;
        # there is no `oauth_clients` document to fall back to.
        return None
    try:
        name = (get_client(client_id) or {}).get("mcp_client_info_name")
    except Exception:
        # error-reporting: log-only — a failed read leaves us exactly where
        # this function started: no name, host treated as unidentified.
        logger.warning("[mcp] handshake-name lookup failed for %s", client_id)
        return None
    if isinstance(name, str) and name:
        _CLIENT_NAME_CACHE[client_id] = name
        return name
    return None


async def _read_request_body(receive: Receive) -> bytes:
    """Drain the ASGI receive channel into a single bytes buffer.

    MCP request bodies are JSON-RPC envelopes — small, fit in memory. We
    pre-read so the middleware can parse `initialize` / `tools/call` before
    handing off to the MCP handler.
    """
    chunks: list[bytes] = []
    while True:
        message = await receive()
        if message["type"] == "http.request":
            chunks.append(message.get("body", b""))
            if not message.get("more_body", False):
                break
        elif message["type"] == "http.disconnect":
            break
    return b"".join(chunks)


def _expects_a_reply(message: object) -> bool:
    """Only a JSON-RPC *request* is owed a response, and a request is the one
    shape carrying both a `method` and an `id`.

    A notification has a `method` and no `id`. A response has an `id` and no
    `method`. Testing for the absence of `id` alone would get notifications
    right and responses wrong.
    """
    return isinstance(message, dict) and "method" in message and "id" in message


def _is_notification_only(parsed: object) -> bool:
    """True when a POST body is owed no response at all.

    The MCP Streamable HTTP spec: a POST whose body is entirely notifications
    or responses gets `202 Accepted` and no body — there is nothing to answer
    with. Anything unparseable is excluded, so a body we could not read is
    never mistaken for one that needs no reply.
    """
    if isinstance(parsed, dict):
        return not _expects_a_reply(parsed)
    if isinstance(parsed, list) and parsed:
        return not any(_expects_a_reply(m) for m in parsed)
    return False


def _safe_parse_json(raw: bytes) -> object:
    """Return the parsed JSON object, or None on any error. Never raises."""
    if not raw:
        return None
    try:
        import json as _json
        return _json.loads(raw)
    except Exception:
        # error-reporting: log-only — parses arbitrary client-supplied bytes,
        # so malformed input is the client's business, not a defect here.
        return None


def _unauthorized_response(error: str | None) -> StarletteJSONResponse:
    """The 401 every unauthenticated /mcp request gets, whatever its method.

    `error=None` is a missing token; `"invalid_token"` an expired or unknown one.
    """
    base_url = _get_base_url()
    challenge = (
        # `resource_metadata` is the parameter RFC 9728 §5.1 defines and
        # the one MCP clients are required to parse. Without it a strict
        # client sees an unusable challenge and gives up instead of
        # starting the OAuth flow. The other two params are non-standard
        # and kept only so older clients that read them keep working.
        f'resource_metadata="{base_url}/.well-known/oauth-protected-resource/mcp", '
        f'resource="{base_url}/mcp", '
        f'authorization_server_metadata_uri="{base_url}/.well-known/oauth-authorization-server"'
    )
    if error:
        body = {"error": error, "error_description": "Token is invalid or expired"}
        header = f'Bearer error="{error}", {challenge}'
    else:
        body = {"error": "unauthorized", "error_description": "Bearer token required"}
        header = f"Bearer {challenge}"
    return StarletteJSONResponse(
        body, status_code=401, headers={"WWW-Authenticate": header}
    )


def _capabilities_rewriting_send(send: Send) -> Send:
    """A `send` that holds one JSON response and adds `capabilities.events`."""
    start: dict | None = None
    chunks: list[bytes] = []

    async def rewriting_send(message):
        nonlocal start
        if message["type"] == "http.response.start":
            start = message
            return
        if message["type"] != "http.response.body" or start is None:
            await send(message)
            return
        chunks.append(message.get("body", b"") or b"")
        if message.get("more_body"):
            return
        body = mcp_events.with_events_capability(b"".join(chunks))
        headers = [
            (k, v) for k, v in (start.get("headers") or []) if k.lower() != b"content-length"
        ]
        headers.append((b"content-length", str(len(body)).encode()))
        await send({**start, "headers": headers})
        await send({"type": "http.response.body", "body": body, "more_body": False})

    return rewriting_send


class MCPRoutingMiddleware:
    """ASGI middleware that routes /mcp requests to the MCP session manager.

    Requests to /mcp require a valid OAuth Bearer token via Authorization header.
    On missing/invalid token, returns 401 with WWW-Authenticate header per RFC 6750.
    All other paths pass through to FastAPI unchanged.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("path") != "/mcp":
            await self.app(scope, receive, send)
            return

        method = scope.get("method", "?")
        content_length = None
        headers_raw = dict(scope.get("headers", []))
        cl = headers_raw.get(b"content-length", b"").decode()
        if cl:
            content_length = int(cl)
        logger.info("[MCP middleware] %s /mcp content-length=%s", method, content_length)

        if method == "GET":
            # A person, not a client: someone pasted the server URL into their
            # browser's address bar instead of their AI app's connector form
            # (seen 2026-09-25, straight after two failed ChatGPT attempts).
            # Raw JSON reads as "Antwork is broken"; the setup page tells them
            # where the URL actually goes. MCP clients never ask for text/html,
            # and an SSE listener asks for text/event-stream, so both fall
            # through to the auth check below.
            accept = headers_raw.get(b"accept", b"").decode().lower()
            if "text/html" in accept and "text/event-stream" not in accept:
                response = RedirectResponse(
                    f"{NEXTJS_PUBLIC_URL}/docs/mcp?from=server-url", status_code=302
                )
                await response(scope, receive, send)
                return

        # MCP spec: validate Origin on Streamable HTTP to prevent DNS rebinding
        # attacks. Native clients (Claude Desktop, Cursor, Claude Code) don't send
        # one; browser-based clients (claude.ai connectors, our own consent UI) do.
        headers = dict(scope.get("headers", []))
        origin = headers.get(b"origin", b"").decode().strip()
        if origin and not _origin_is_allowed(origin):
            logger.warning("[MCP middleware] rejecting disallowed origin: %s", origin)
            response = StarletteJSONResponse(
                {"error": "forbidden", "error_description": "Origin not allowed"},
                status_code=403,
            )
            await response(scope, receive, send)
            return

        # Extract Authorization: Bearer token
        auth_header = headers.get(b"authorization", b"").decode().strip()

        # Auth is checked BEFORE the method, GET included. A GET without a token
        # used to get 405 here, and on 2026-09-26 a Codex build
        # (codex-mcp-client/0.158.0-alpha.2) looped POST 401 → GET 405 for
        # forty minutes without ever fetching .well-known: the 405 carried no
        # challenge, so the fallback GET gave it nothing to start OAuth from.
        # The MCP auth spec wants a 401 for any request without a valid token.
        if not auth_header.startswith("Bearer "):
            await _unauthorized_response(error=None)(scope, receive, send)
            return

        token = auth_header.removeprefix("Bearer ").strip()
        if looks_like_api_key(token):
            # Headless clients (Agent SDK, CI, `codex exec`) cannot complete
            # the browser OAuth flow, so they authenticate with a REST API key.
            # See `app/mcp/api_keys.py`. The token is never logged.
            address = _client_address(headers, scope)
            wait = _API_KEY_FAILURE_LIMITER.peek(address)
            if wait:
                await _too_many_requests(wait)(scope, receive, send)
                return
            token_data = await asyncio.to_thread(verify_api_key, token)
            if not token_data:
                _API_KEY_FAILURE_LIMITER.retry_after(address)
                await _unauthorized_response(error="invalid_token")(scope, receive, send)
                return
            wait = _API_KEY_REQUEST_LIMITER.retry_after(token_data["keyId"])
            if wait:
                await _too_many_requests(wait)(scope, receive, send)
                return
        else:
            token_data = await asyncio.to_thread(verify_oauth_token, token)
            if not token_data:
                await _unauthorized_response(error="invalid_token")(scope, receive, send)
                return
            token_data["authMethod"] = "oauth"

        # MCP StreamableHTTP defines an OPTIONAL listening channel (GET /mcp) that
        # streams server-initiated SSE notifications. We're stateless (no server-
        # initiated messages), so the channel is dead weight: Cloud Run holds the
        # connection open until the 5-minute hard timeout and bills full CPU.
        # An authenticated client gets 405 and falls back to POST-only round-trips.
        if method == "GET":
            response = StarletteJSONResponse(
                {"error": "method_not_allowed",
                 "error_description": "This MCP server is stateless; use POST."},
                status_code=405,
                headers={"Allow": "POST"},
            )
            await response(scope, receive, send)
            return

        # A self-hosted connection's grant names the connection, not a user:
        # its requests go to the person's own instance (`app/relay/proxy.py`)
        # and nothing of this server's tools runs for them.
        if token_data.get("authMethod") == "oauth" and connection_id_of(token_data.get("userId")):
            try:
                await relay_proxy.handle(
                    scope,
                    receive,
                    send,
                    token_data["userId"],
                    unauthorized=lambda: _unauthorized_response(error="invalid_token"),
                )
            except Exception as exc:
                scope[_REPORTED_FLAG] = True
                errors.report_error(
                    exc,
                    "mcp.relay",
                    distinct_id=token_data.get("userId"),
                    fingerprint=f"mcp_relay:{type(exc).__name__}",
                    path=scope.get("path", ""),
                )
                raise
            return

        # An API key answers to the same policy on /mcp as on the REST API:
        # the owner's subscription, and the `api_usage` daily count and
        # ceiling, owned by Next.js (`app/mcp/api_key_policy.py`). After the
        # GET 405, so a client's probe of the dead SSE channel is not counted.
        if token_data.get("authMethod") == "api_key":
            refusal = await asyncio.to_thread(
                api_key_policy.admit, token_data["keyId"], token_data["userId"]
            )
            if refusal:
                await _api_key_policy_refusal(refusal)(scope, receive, send)
                return

        # Everything past the auth check runs inside a reporting boundary.
        #
        # This covers the newest code on the hottest path — the body pre-read,
        # the response buffering, the outcome classification.
        #
        # An earlier version of this comment claimed `add_middleware` mounts
        # outside Starlette's exception handling, so `@app.exception_handler`
        # could not see failures raised here. That is backwards.
        # `build_middleware_stack` puts `ServerErrorMiddleware` — which owns the
        # `Exception` handler — OUTERMOST, ahead of `user_middleware`. So a
        # pre-response failure here reaches `report_unhandled_exception` too, and
        # this block used to file a second `$exception` for it under a different
        # fingerprint: one defect, two issues, each with half the occurrences.
        #
        # `_REPORTED_FLAG` on the scope is what stops that. This handler stays
        # because it is genuinely non-redundant once the response has started —
        # `ServerErrorMiddleware` re-raises without calling the handler in that
        # case — and because it is the only one that knows the user id.
        #
        # Re-raised, not swallowed: the client still gets its 500.
        try:
            await self._handle_authenticated(scope, receive, send, token_data)
        except Exception as exc:
            scope[_REPORTED_FLAG] = True
            errors.report_error(
                exc,
                "mcp.middleware",
                distinct_id=token_data.get("userId"),
                fingerprint=f"mcp_middleware:{type(exc).__name__}",
                path=scope.get("path", ""),
            )
            raise

    async def _handle_authenticated(
        self, scope: Scope, receive: Receive, send: Send, token_data: dict
    ) -> None:
        """The MCP request path proper, once the bearer token has verified."""
        # Set user context for MCP tools (via contextvars). Scopes are
        # checked per-tool by `require_scope()` in the tool body.
        set_user_context(token_data["userId"], token_data.get("scopes") or [])

        # Track MCP client activity (fire-and-forget)
        client_id = token_data.get("clientId")
        if client_id and not is_api_key_client(client_id):
            import threading
            threading.Thread(
                target=update_client_last_active,
                args=(client_id, token_data["userId"]),
                daemon=True,
            ).start()

        # Pre-read the body so we can parse it before delegating. The MCP
        # `initialize` handshake carries `clientInfo.name`, which tool logs
        # report (`get_client_name()`). Each MCP request is a single
        # JSON-RPC body, so reading it whole up-front is cheap.
        body = await _read_request_body(receive)
        parsed_body = _safe_parse_json(body)
        # A lone surrogate escape (half an emoji) passes `json` above but makes
        # the SDK answer 400 before the tool runs: mended to U+FFFD.
        body = mend_lone_surrogates(body, parsed_body)

        # The method, named. Without it, working out *which* call failed means
        # joining request byte-lengths to response statuses across two log
        # streams, because the arrival line above knows only the size. A second
        # line turns that join into a glance.
        rpc_method = parsed_body.get("method") if isinstance(parsed_body, dict) else None
        # Who is calling and on which protocol revision, read off this request.
        # The name also feeds `get_client_name()` — see `set_client_name` below.
        request_name = request_client_name(parsed_body)
        protocol_version = request_protocol_version(
            parsed_body,
            dict(scope.get("headers", [])).get(b"mcp-protocol-version", b"").decode("latin-1") or None,
        )
        logger.info(
            "[MCP middleware] POST /mcp method=%s notification=%s",
            rpc_method or "?",
            _is_notification_only(parsed_body),
        )

        # Decline `subscriptions/listen` instead of streaming it.
        #
        # This is the same call the GET branch above already refuses, arriving
        # by a different door: an OPTIONAL listening channel whose response is
        # a long-lived SSE stream carrying server-initiated notifications. We
        # are stateless and emit none — no tool, resource or prompt list ever
        # changes at runtime — so the stream carries zero bytes for its entire
        # life and then dies.
        #
        # #954 made it a real stream to stop the ASGI server turning a cancelled one
        # into a 500. But a stream nothing writes to just sits there until Cloud
        # Run's 300s request timeout, and reconnects: a client holding one keeps
        # an instance busy, so the service cannot scale to zero while it is
        # connected, and every such request lands in
        # `run.googleapis.com/request_latencies` at the timeout, skewing the
        # latency percentiles.
        #
        # Refusing with a well-formed JSON-RPC error is what the 500 should
        # have been. Clients treat -32601 as "server doesn't do this" and stop
        # asking; nothing degrades, because there was never anything to
        # deliver. Keep the refusal here rather than reverting #954: that fix
        # is still what keeps real disconnects flowing through `receive` for
        # every other method.
        #
        # Batches fall through deliberately. No client sends this method in
        # one, and answering half a batch here would be worse than streaming.
        if isinstance(parsed_body, dict) and rpc_method == "subscriptions/listen":
            request_id = parsed_body.get("id")
            if request_id is None:
                # Sent as a notification: no reply is allowed at all.
                response = StarletteResponse(status_code=202)
            else:
                response = StarletteJSONResponse(
                    {
                        "jsonrpc": "2.0",
                        "id": request_id,
                        "error": {
                            "code": -32601,
                            "message": (
                                "This MCP server is stateless and sends no "
                                "server-initiated notifications; "
                                "subscriptions/listen is not supported."
                            ),
                        },
                    },
                    # A JSON-RPC error is still a successful HTTP exchange.
                    # A 4xx/5xx here would make clients retry the transport.
                    status_code=200,
                )
            await response(scope, receive, send)
            return

        # MCP Events (ChatGPT): `events/list|subscribe|unsubscribe` are not in
        # the SDK, so they are answered here, like `subscriptions/listen` above.
        # On unless MCP_EVENTS_ENABLED=0 (`app/mcp/events.py`); off, the SDK
        # answers them -32601 as before.
        if (
            mcp_events.events_enabled()
            and isinstance(parsed_body, dict)
            and mcp_events.is_events_method(rpc_method)
            and parsed_body.get("id") is not None
        ):
            payload = await mcp_events.answer(
                parsed_body.get("id"), rpc_method, parsed_body.get("params"), token_data["userId"]
            )
            await StarletteJSONResponse(payload, status_code=200)(scope, receive, send)
            return

        # Only splits Grok Bot out of Cursor (`client_surface`); both say "Cursor".
        request_user_agent = (
            dict(scope.get("headers", [])).get(b"user-agent", b"").decode("latin-1") or None
        )

        # Capture/refresh client name. `initialize` carries the canonical
        # name; cache it by OAuth client_id so subsequent `tools/call`
        # requests on the same client inherit it (the OAuth client maps 1:1
        # to a registered MCP client integration).
        if client_id and isinstance(parsed_body, dict):
            if rpc_method == "initialize":
                client_info = (parsed_body.get("params") or {}).get("clientInfo") or {}
                name = client_info.get("name") if isinstance(client_info, dict) else None
                if isinstance(name, str) and name:
                    _CLIENT_NAME_CACHE[client_id] = name
                    # Also persisted, because this pod is not the only one
                    # that needs it — see `_handshake_client_name`. API-key
                    # sessions have no `oauth_clients` document to persist to.
                    if not is_api_key_client(client_id):
                        await asyncio.to_thread(set_client_info_name, client_id, name)
            # The name THIS request carries comes first. The stateless
            # 2026-07-28 protocol has no `initialize`, so claude.ai names
            # itself only in `_meta`; reading the handshake alone left every
            # such connection unidentified.
            #
            # Persisted when this pod has nothing yet, so a call that arrives
            # without `_meta` (as claude.ai's since-removed iframe calls did)
            # resolves on any pod.
            if request_name and not _CLIENT_NAME_CACHE.get(client_id):
                _CLIENT_NAME_CACHE[client_id] = request_name
                await asyncio.to_thread(set_client_info_name, client_id, request_name)
            set_client_name(request_name or _handshake_client_name(client_id))
            # Web app only (which AI to open, which setup to offer). Never
            # read by a tool.
            await _remember_client_surface(
                client_id, request_name or _CLIENT_NAME_CACHE.get(client_id), request_user_agent
            )

        # Who is calling, for analytics. Resolved before the call because the
        # PostHog SDK captures `$mcp_tool_call` inside it; these are the
        # dimensions its own `$mcp_*` fields lack (`app/analytics/mcp_sdk.py`).
        #
        # `client_name` is the OAuth registration name, memoized per pod, so it
        # matches every other event. The handshake name differs per subsystem
        # and is last-write-wins; PostHog records it as `$mcp_client_name`, and
        # here it only decides `client_surface`.
        #
        # The request's own `_meta` first: on the 2026-07-28 protocol there is
        # no handshake to fall back on. Looked up only when needed, because
        # this now runs for every request, not just tool calls.
        handshake_name = (
            _handshake_client_name(client_id) if client_id and not request_name else None
        )
        analytics_name = request_name or handshake_name
        surface = client_surface(analytics_name, request_user_agent)
        fallback_surface = (
            None if analytics_name or not client_id else _last_known_surface(client_id)
        )
        if fallback_surface:
            surface = fallback_surface
        posthog_session = get_mcp_session(scope)
        await mcp_sdk.begin_call(
            token_data["userId"],
            session_token_id=posthog_session.session_id if posthog_session else None,
            client_id=client_id,
            client_name=_canonical_client_name(client_id) if client_id else None,
            # One label per app. Without it a tool call from Claude Code is
            # "Claude", indistinguishable from claude.ai, and claude.ai alone
            # splits across the several names it sends.
            client_surface=surface,
            # Set only by packages that ship Antwork pre-wired (the antwork-skills
            # plugin); None for everyone who added the connector by hand.
            install_source=mcp_sdk.install_source(
                dict(scope.get("headers", [])).get(mcp_sdk.INSTALL_SOURCE_HEADER)
            ),
            auth_method=token_data.get("authMethod") or "oauth",
        )

        # Replay body to the MCP handler: yield the buffered body once, then
        # hand back the real `receive`.
        #
        # This used to return a synthetic `http.disconnect` after the replay.
        # That is correct for every request/response method — the handler
        # never polls again — but wrong for `subscriptions/listen`, whose
        # response IS a long-lived SSE stream and which polls `receive` to
        # notice the client going away. A disconnect on the first poll
        # cancelled the stream before the acknowledgement was written, so the
        # handler emitted nothing and the ASGI server turned that into a 500 for
        # every client subscribing to list-changed notifications.
        #
        # Delegating keeps real disconnects flowing through and lets a stream
        # live as long as its client does.
        replayed = False

        async def replay_receive():
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        # Buffer the response only for `tools/call`, so we can tell a call that
        # worked from one that did not. Every other MCP method streams straight
        # through untouched — `initialize` and `tools/list` are frequent, their
        # bodies are the largest on this service (the full 39-tool schema), and
        # nothing downstream reads them.
        is_tool_call = isinstance(parsed_body, dict) and parsed_body.get("method") == "tools/call"
        response_started = False
        response_status = 200
        response_content_type = ""
        response_chunks: list[bytes] = []
        response_bytes = 0

        async def capturing_send(message):
            nonlocal response_status, response_content_type, response_bytes
            if message["type"] == "http.response.start":
                response_status = message.get("status", 200)
                for key, value in message.get("headers", []) or []:
                    if key.lower() == b"content-type":
                        response_content_type = value.decode("latin-1", errors="replace")
            elif message["type"] == "http.response.body":
                chunk = message.get("body", b"") or b""
                # Cap the buffer. A tool that returns a large payload must not be
                # able to double this pod's memory per in-flight request, and the
                # JSON-RPC envelope we read — `error`, or `result.isError` — is at
                # the front of the document.
                if chunk and response_bytes < _MAX_CAPTURED_RESPONSE_BYTES:
                    response_chunks.append(chunk)
                    response_bytes += len(chunk)
            await send(message)

        inner_send = capturing_send if is_tool_call else send

        # With MCP Events on, the capabilities in `initialize` / `server/discover`
        # gain `events: {}` (the SDK has no field for it). Buffered only for
        # those two methods, whose JSON bodies are small.
        if (
            mcp_events.events_enabled()
            and isinstance(parsed_body, dict)
            and rpc_method in mcp_events.CAPABILITY_METHODS
        ):
            inner_send = _capabilities_rewriting_send(send)

        async def tracking_send(message):
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await inner_send(message)

        started_at = time.monotonic()
        await mcp_server.session_manager.handle_request(scope, replay_receive, tracking_send)
        duration_ms = int((time.monotonic() - started_at) * 1000)

        # Answer a notification the spec's way.
        #
        # In stateless mode the handler returns without emitting anything for a
        # body it has no reply for, and the ASGI server turns "returned without starting
        # response" into a 500, for a `notifications/*` the client neither waits for
        # nor needs: noise that would bury real breakage under the 5xx alert.
        #
        # Only for notification-only bodies. A request carrying an `id` that
        # produced no response is a genuine fault, and dressing that as 202
        # would hide it, so it keeps its 500 and gets named in the log.
        if not response_started:
            if _is_notification_only(parsed_body):
                await send({
                    "type": "http.response.start",
                    "status": 202,
                    "headers": [(b"content-length", b"0")],
                })
                await send({"type": "http.response.body", "body": b""})
                response_started = True
            else:
                logger.error(
                    "[MCP middleware] no response started for method=%s; "
                    "falling through to 500",
                    rpc_method or "?",
                )

        # After the request is handled, report what the SDK could not see.
        #
        # `$mcp_tool_call` itself is captured by the PostHog SDK inside the
        # call (`app/analytics/mcp_sdk.py`). What stays here is the part only
        # the HTTP response knows: a call refused before any handler ran
        # (protocol errors, a 413, an unknown tool) is sent as `$mcp_tool_call`
        # too, and transport/protocol failures still file an `$exception`,
        # because nothing in-process saw them.
        await mcp_sdk.drain()
        tool_name = None
        if is_tool_call:
            try:
                raw_tool_name = (parsed_body.get("params") or {}).get("name", "unknown")
                # The property keeps what the client actually sent — knowing
                # which non-existent tool an LLM reached for is the useful
                # signal — but bounded in length so a hostile name cannot
                # bloat every event.
                tool_name = str(raw_tool_name)[:_MAX_TOOL_NAME_LENGTH]
                # The FINGERPRINT gets the bounded name. `params.name` is
                # client-supplied and unvalidated, and it flows into
                # `mcp_results.fingerprint()` below; without this fold, a
                # client calling a tool that does not exist files a brand-new
                # PostHog issue per name it invents.
                fingerprint_tool = (
                    tool_name
                    if tool_name in REGISTERED_TOOL_NAMES
                    else "unregistered"
                )
                outcome = mcp_results.read_tool_outcome(
                    response_status,
                    response_content_type,
                    b"".join(response_chunks),
                )
                if not analytics_name and not fallback_surface:
                    # Feeds the `mcp_unidentified_tool_calls` log metric,
                    # whose alert fires when this becomes common.
                    logger.info(
                        "[mcp] tool call from unidentified client protocol=%s",
                        protocol_version or "?",
                    )
                if not outcome.ok:
                    mcp_sdk.capture_unhandled_tool_call(tool_name, outcome, duration_ms)
                # `tool_reported` and `tool` are both excluded on purpose.
                # Each was raised or caught inside the tool, so the bridge in
                # `analytics/errors.py` has already filed it — with real stack
                # frames, which a payload-synthesized exception cannot have.
                # Filing either here as well would give one defect two issues
                # under two fingerprints. `transport` and `protocol` stay
                # reported — nothing in-process saw those.
                #
                # A 413 is the body limit above refusing a file bigger than
                # any we accept. The user's file, not our code: counted on the
                # event, never filed.
                if (
                    not outcome.ok
                    and outcome.kind not in ("tool_reported", "tool")
                    and not mcp_results.is_oversized_request(outcome)
                ):
                    await analytics.capture_exception_async(
                        token_data["userId"],
                        mcp_results.exception_for(outcome, tool_name),
                        {
                            "tool_name": tool_name,
                            "client_id": client_id,
                            "client_name": _canonical_client_name(client_id) if client_id else None,
                            "error_kind": outcome.kind,
                            "error_code": outcome.code,
                            "duration_ms": duration_ms,
                            "$exception_fingerprint": mcp_results.fingerprint(
                                outcome, fingerprint_tool
                            ),
                        },
                    )
            except Exception:
                # Telemetry must never break request handling — but it must not
                # vanish either. `logger.exception` keeps the request alive and
                # still reaches the bridge, which is under `app.main` and so is
                # not excluded from itself.
                logger.exception("[mcp] telemetry block failed for tool %s", tool_name)

        # Cloud Run takes CPU away once the request ends, so events batched by
        # the SDK go now or possibly never.
        await mcp_sdk.flush()


# No /docs, /redoc or /openapi.json. Nothing consumes them — MCP clients discover tools over
# MCP and OAuth over `.well-known` — and a public `openapi.json` maps the routes for anyone
# probing them.
app = FastAPI(
    title="Antwork Agent Service",
    version="0.1.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

# CORS — allow consent page (Next.js) to call OAuth endpoints
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402  (deliberate late import, after app init)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        os.environ.get("NEXTJS_PUBLIC_URL", "http://localhost:3000"),
        "http://localhost:3000",
        "https://dev.antwork.io",
        "https://antwork.io",
    ],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
    allow_credentials=True,
)

app.include_router(oauth_router)
# `POST /oauth/self-hosted` and `/oauth/self-hosted/disconnect`: the consent
# page's way to connect a self-hosted instance instead of signing in.
app.include_router(relay_router)
# `PUT /uploads/{token}`: ticket-authenticated, no bearer, streamed body. Not
# under `/mcp`, so `MCPRoutingMiddleware` passes it straight through and the MCP
# transport's 30 MiB body limit does not apply; the route enforces its own caps.
app.include_router(uploads_router)
# `GET /previews/{token}`: a post's preview image, by a token Next.js signed
# (`app/previews/tokens.py`); no bearer, outside `/mcp` too.
app.include_router(previews_router)

# Add MCP middleware (runs before FastAPI routing)
app.add_middleware(MCPRoutingMiddleware)
# Outermost, so it sees `initialize` first and its header reaches the client.
# We are stateless and Cloud Run has no sticky sessions, so without it every
# request on the 2025-11-25 protocol is its own PostHog session and loses the
# client's handshake name. It mints a self-describing `Mcp-Session-Id` the
# client replays; our transport ignores the header. `/mcp` only.
app.add_middleware(mcp_sdk.McpOnlySessionMiddleware)
# Outermost of all: `/mcp.`, `/mcp` + U+2060 and a pasted Markdown link tail
# become `/mcp` before the two above compare the path (`app/mcp/server_path.py`).
app.add_middleware(MistypedMcpPathMiddleware)


@app.exception_handler(Exception)
async def report_unhandled_exception(request: Request, exc: Exception) -> StarletteJSONResponse:
    """File an `$exception` for anything a FastAPI route lets escape.

    There was no handler here at all, and `enable_exception_autocapture` does
    not help: it hooks `sys.excepthook`, which Starlette's own error middleware
    preempts on every request path. So an unhandled failure in `/oauth/token`
    or `/oauth/register` produced a bare 500 and a stderr traceback that nothing
    read.

    Deliberately NOT registered for `HTTPException`. The 400s and 401s in the
    OAuth router are the protocol working as specified — a client sending a bad
    `redirect_uri` is not a defect in this service, and filing it would bury
    the ones that are.

    Returns early when `MCPRoutingMiddleware` already reported. Starlette runs
    `ServerErrorMiddleware` outermost, so an exception raised inside that
    middleware passes through here as well; without the flag the same failure
    files twice, once as `mcp_middleware:<T>` and once as `fastapi:unmatched:<T>`
    (nothing matches `/mcp`), splitting the occurrence count across two issues.
    """
    if request.scope.get(_REPORTED_FLAG):
        logger.error("[fastapi] unhandled exception already reported upstream: %s", exc)
        return StarletteJSONResponse({"error": "internal_error"}, status_code=500)

    route = request.scope.get("route")
    # The route *template*, never `request.url.path`: fingerprinting on the
    # live path would give `/oauth/callback?code=abc` its own issue per request.
    route_path = getattr(route, "path", None) or "unmatched"
    errors.report_error(
        exc,
        "fastapi.unhandled",
        fingerprint=f"fastapi:{route_path}:{type(exc).__name__}",
        path=route_path,
        method=request.method,
    )
    # `logger.error`, NOT `logger.exception`: a record carrying `exc_info` under
    # the `app.` tree is exactly what the bridge in `analytics/errors.py` turns
    # into an `$exception`, so logging the traceback here would file the same
    # failure twice under two different fingerprints. PostHog gets the frames
    # off the exception object above; this line is just the Cloud Logging trail.
    logger.error("[fastapi] unhandled exception on %s: %s", route_path, exc)
    return StarletteJSONResponse({"error": "internal_error"}, status_code=500)


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@app.get("/health")
async def health() -> dict:
    # `error_bridge` is here because an empty Error Tracking dashboard has two
    # very different causes that look identical from outside: nothing failed, or
    # nothing is being reported. `installed: false` or a
    # non-zero `emit_failures` distinguishes them without having to ship a
    # deliberate error to production to find out.
    return {"status": "ok", "error_bridge": errors.bridge_status()}


# api.antwork.io is a machine endpoint, not a site, but crawlers read it anyway:
# they find `/oauth/register` in the `.well-known` metadata and a GET there is a
# 405 (antwork.io #2826). The protocol
# endpoints are disallowed; the icons and `.well-known` files stay crawlable,
# because favicon fetchers and directory crawlers (Glama, OpenAI) read them.
# MCP clients and OAuth flows never consult robots.txt, so nothing that uses
# the service changes.
ROBOTS_TXT = """User-agent: *
Disallow: /mcp
Disallow: /oauth/
Disallow: /uploads/
"""


@app.get("/robots.txt")
async def robots_txt() -> PlainTextResponse:
    return PlainTextResponse(ROBOTS_TXT, headers={"Cache-Control": "public, max-age=86400"})


# The server's own icon, served here rather than linked to antwork.io because
# MCP clients only trust an icon URL on the server's own authority — VS Code
# checks `serverInfo.icons[].src` against the transport URL's host and silently
# drops the rest (`Ignoring icon with untrusted authority`), falling back to its
# generic MCP glyph. `app/mcp/server.py` builds the URLs from AGENT_PUBLIC_URL,
# so dev advertises the dev host and prd the prd one.
_ICON_DIR = Path(__file__).parent / "static"
_ICON_SIZES = frozenset({"192", "512"})


@app.get("/icons/icon-{size}.png")
async def server_icon(size: str) -> FileResponse:
    if size not in _ICON_SIZES:
        raise HTTPException(status_code=404, detail="unknown icon size")
    return FileResponse(
        _ICON_DIR / f"icon-{size}.png",
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


# The same logo at the paths a favicon fetcher asks for. A connector directory
# takes a listing's icon from the favicon of the server URL's host, and this
# host serves no HTML to carry a `<link rel="icon">`, so the well-known paths
# are the only way to answer: without them the listing falls back to a letter.
# `favicon.ico` and `apple-touch-icon.png` are the files antwork.io serves.
_FAVICON_FILES = {
    "/favicon.ico": ("favicon.ico", "image/x-icon"),
    "/icon.png": ("icon-512.png", "image/png"),
    "/apple-touch-icon.png": ("apple-touch-icon.png", "image/png"),
    "/apple-touch-icon-precomposed.png": ("apple-touch-icon.png", "image/png"),
}


def _favicon_route(filename: str, media_type: str):
    async def serve() -> FileResponse:
        return FileResponse(
            _ICON_DIR / filename,
            media_type=media_type,
            headers={"Cache-Control": "public, max-age=86400"},
        )

    return serve


# HEAD as well as GET: some fetchers probe before they download, and a 405
# there reads as "no icon".
for _favicon_path, (_favicon_file, _favicon_type) in _FAVICON_FILES.items():
    app.add_api_route(
        _favicon_path,
        _favicon_route(_favicon_file, _favicon_type),
        methods=["GET", "HEAD"],
        include_in_schema=False,
    )


# OpenAI checks this to prove we control the MCP hostname before listing the
# app in the ChatGPT plugin directory. The value is public by design (it is
# served unauthenticated at a well-known path), so keeping it in source is
# fine; the env var exists so a rotated token can ship without a code change.
OPENAI_APPS_CHALLENGE_TOKEN = os.environ.get(
    "OPENAI_APPS_CHALLENGE_TOKEN",
    "dtw1EQNZCGccboDSjfwhsMLECYrBechrTIL2SFfXWrA",
)


@app.get("/.well-known/openai-apps-challenge")
async def openai_apps_challenge() -> PlainTextResponse:
    return PlainTextResponse(OPENAI_APPS_CHALLENGE_TOKEN)


# Muse checks this to prove we control api.antwork.io before listing the
# server in its directory (#3653). Each token is public by design (served
# unauthenticated); the allow-list keeps the path from echoing back arbitrary
# input, so any other token is a 404. Add a token here when Muse issues one.
MUSE_CHALLENGE_TOKENS = frozenset(
    {
        "fe923689f94dea9fc2b94248e6246563bc85b4fea8ed8140e4d08df015e18e4a",
    }
)


@app.get("/.well-known/muse-challenge/{token}")
async def muse_challenge(token: str) -> PlainTextResponse:
    if token not in MUSE_CHALLENGE_TOKENS:
        raise HTTPException(status_code=404, detail="Not Found")
    return PlainTextResponse(f"muse-challenge={token}")


# Glama's crawler fetches this to let us claim the directory listing for this
# server. Claiming is what grants control over the listing's description and
# metadata, usage reports, and health/monitoring — without it the entry is
# read-only to us.
#
# The email is not a secret (it is served unauthenticated) but it MUST match the
# email on the Glama account or verification silently fails. It comes only from
# the environment (the infrastructure repo sets it on the prd agent service), so a
# fork or a local run never claims someone else's listing: unset, the path is a
# 404 again.
GLAMA_MAINTAINER_EMAIL = os.environ.get("GLAMA_MAINTAINER_EMAIL", "").strip()


@app.get("/.well-known/glama.json")
async def glama_connector_manifest() -> dict:
    if not GLAMA_MAINTAINER_EMAIL:
        raise HTTPException(status_code=404, detail="Not Found")
    return {
        "$schema": "https://glama.ai/mcp/schemas/connector.json",
        "maintainers": [{"email": GLAMA_MAINTAINER_EMAIL}],
    }


