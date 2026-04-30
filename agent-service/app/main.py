"""FastAPI application: POST /chat (SSE), GET /health, /mcp (MCP Streamable HTTP), OAuth endpoints."""

from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.responses import JSONResponse as StarletteJSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.agent.types import ChatRequest
from app.mcp.auth import verify_oauth_token
from app.mcp.context import set_user_context
from app.oauth.storage import update_client_last_active, log_tool_call, get_client_name
from app.mcp.server import mcp as mcp_server
from app.oauth.router import router as oauth_router
from app.streaming.sse_handler import stream_agent_chat
from app.tasks.router import router as tasks_router

_log_level = getattr(logging, os.environ.get("LOG_LEVEL", "INFO").upper(), logging.INFO)
logging.basicConfig(level=_log_level, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)

# Enable ADK internal logging (agent execution, tool calls, LLM requests)
# Set LOG_LEVEL=DEBUG locally to see full ADK traces
logging.getLogger("google.adk").setLevel(_log_level)
logging.getLogger("google.genai").setLevel(_log_level)


def _setup_cloud_trace() -> None:
    """Configure OpenTelemetry with Cloud Trace exporter."""
    try:
        from opentelemetry import trace
        from opentelemetry.exporter.cloud_trace import CloudTraceSpanExporter
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        provider = TracerProvider()
        provider.add_span_processor(BatchSpanProcessor(CloudTraceSpanExporter()))
        trace.set_tracer_provider(provider)
        logger.info("Cloud Trace exporter configured")
    except ImportError:
        logger.info("Cloud Trace dependencies not available, tracing disabled")
    except Exception as e:
        logger.warning("Failed to configure Cloud Trace: %s", e)


# Trigger lazy init of MCP session manager
_ = mcp_server.streamable_http_app()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup/shutdown lifecycle."""
    _setup_cloud_trace()
    async with mcp_server.session_manager.run():
        yield


# ---------------------------------------------------------------------------
# ASGI middleware: intercept /mcp before FastAPI, delegate to MCP handler
# ---------------------------------------------------------------------------


def _get_base_url() -> str:
    return os.environ.get("OAUTH_ISSUER", os.environ.get("AGENT_SERVICE_URL", "https://api.antwork.io"))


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

        # MCP StreamableHTTP defines an OPTIONAL listening channel (GET /mcp) that
        # streams server-initiated SSE notifications. We're stateless (no server-
        # initiated messages), so the channel is dead weight: Cloud Run holds the
        # connection open until the 5-minute hard timeout and bills full CPU.
        # Reject it immediately; clients fall back to POST-only round-trips.
        if method == "GET":
            response = StarletteJSONResponse(
                {"error": "method_not_allowed",
                 "error_description": "This MCP server is stateless; use POST."},
                status_code=405,
                headers={"Allow": "POST"},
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

        if not auth_header.startswith("Bearer "):
            # Return 401 with WWW-Authenticate header (triggers OAuth flow in MCP clients)
            base_url = _get_base_url()
            response = StarletteJSONResponse(
                {"error": "unauthorized", "error_description": "Bearer token required"},
                status_code=401,
                headers={
                    "WWW-Authenticate": (
                        f'Bearer resource="{base_url}/mcp", '
                        f'authorization_server_metadata_uri="{base_url}/.well-known/oauth-authorization-server"'
                    ),
                },
            )
            await response(scope, receive, send)
            return

        token = auth_header.removeprefix("Bearer ").strip()
        token_data = verify_oauth_token(token)
        if not token_data:
            base_url = _get_base_url()
            response = StarletteJSONResponse(
                {"error": "invalid_token", "error_description": "Token is invalid or expired"},
                status_code=401,
                headers={
                    "WWW-Authenticate": (
                        f'Bearer error="invalid_token", '
                        f'resource="{base_url}/mcp", '
                        f'authorization_server_metadata_uri="{base_url}/.well-known/oauth-authorization-server"'
                    ),
                },
            )
            await response(scope, receive, send)
            return

        # Set user context for MCP tools (via contextvars). Scopes are
        # checked per-tool by `require_scope()` in the tool body.
        set_user_context(token_data["userId"], token_data.get("scopes") or [])

        # Track MCP client activity (fire-and-forget)
        client_id = token_data.get("clientId")
        if client_id:
            import threading
            threading.Thread(
                target=update_client_last_active,
                args=(client_id, token_data["userId"]),
                daemon=True,
            ).start()

        # Buffer request body to detect tool calls while passing it to the handler
        body_chunks: list[bytes] = []
        original_receive = receive

        async def buffering_receive():
            message = await original_receive()
            if message.get("type") == "http.request":
                body_chunks.append(message.get("body", b""))
            return message

        # Delegate to MCP session manager (handler consumes body via buffering_receive)
        await mcp_server.session_manager.handle_request(scope, buffering_receive, send)

        # After request is handled, check if it was a tool call and log it
        if client_id and body_chunks:
            try:
                import json as _json
                raw = b"".join(body_chunks)
                if raw:
                    payload = _json.loads(raw)
                    if isinstance(payload, dict) and payload.get("method") == "tools/call":
                        tool_name = (payload.get("params") or {}).get("name", "unknown")
                        user_id = token_data["userId"]
                        client_name = get_client_name(client_id)
                        threading.Thread(
                            target=log_tool_call,
                            args=(user_id, client_id, client_name, tool_name),
                            daemon=True,
                        ).start()
            except Exception:
                pass  # Don't break request handling for logging


app = FastAPI(title="Antwork Agent Service", version="0.1.0", lifespan=lifespan)

# CORS — allow consent page (Next.js) to call OAuth endpoints
from fastapi.middleware.cors import CORSMiddleware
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

app.include_router(tasks_router)
app.include_router(oauth_router)

# Add MCP middleware (runs before FastAPI routing)
app.add_middleware(MCPRoutingMiddleware)


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


def _verify_internal_caller(request: Request) -> None:
    """Verify the request comes from an authenticated GCP service (OIDC token).

    With authenticated Cloud Run (no allUsers), internal endpoints validate
    the caller's identity token. In local dev, this check is skipped.
    """
    if os.environ.get("NEXTJS_INTERNAL_URL", "").startswith("http://localhost"):
        return
    auth_header = request.headers.get("authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Internal endpoint — OIDC token required")
    token = auth_header.removeprefix("Bearer ").strip()
    try:
        from google.oauth2 import id_token as google_id_token
        from google.auth.transport import requests as google_requests
        # Verify token with audience = this service's URL to prevent token reuse attacks
        audience = os.environ.get("AGENT_SERVICE_URL")  # Set by Terraform in Cloud Run env
        google_id_token.verify_oauth2_token(token, google_requests.Request(), audience=audience)
    except Exception as e:
        logger.warning("OIDC verification failed: %s", e)
        raise HTTPException(status_code=401, detail="Invalid identity token")


@app.post("/chat")
async def chat(request: Request):
    """SSE streaming chat endpoint. Requires OIDC identity token from app SA."""
    _verify_internal_caller(request)

    try:
        body = await request.json()
        chat_req = ChatRequest(**body)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid request: {e}")

    async def event_generator():
        async for sse_line in stream_agent_chat(chat_req):
            yield sse_line

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )
