"""FastAPI application: POST /chat (SSE), GET /health, /mcp (MCP Streamable HTTP)."""

from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.responses import JSONResponse as StarletteJSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.agent.types import ChatRequest
from app.mcp.auth import verify_api_key
from app.mcp.context import set_auth_context
from app.mcp.server import mcp as mcp_server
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


class MCPRoutingMiddleware:
    """ASGI middleware that routes /mcp requests to the MCP session manager.

    Requests to /mcp require a valid API key via X-API-Key header.
    (Cannot use Authorization: Bearer on Cloud Run — it intercepts it for OIDC.)
    All other paths pass through to FastAPI unchanged.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("path") != "/mcp":
            await self.app(scope, receive, send)
            return

        # Validate API key from X-API-Key header
        headers = dict(scope.get("headers", []))
        api_key = headers.get(b"x-api-key", b"").decode().strip()

        if not api_key:
            response = StarletteJSONResponse({"detail": "API key required"}, status_code=401)
            await response(scope, receive, send)
            return
        key_data = verify_api_key(api_key)
        if not key_data:
            response = StarletteJSONResponse({"detail": "Invalid API key"}, status_code=401)
            await response(scope, receive, send)
            return

        # Set auth context for MCP tools (via contextvars)
        set_auth_context(key_data["workspaceId"], key_data["userId"])

        # Delegate to MCP session manager (ASGI handler)
        await mcp_server.session_manager.handle_request(scope, receive, send)


app = FastAPI(title="Antwork Agent Service", version="0.1.0", lifespan=lifespan)
app.include_router(tasks_router)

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

    With allUsers invoker on Cloud Run (needed for public /mcp), internal
    endpoints must validate the caller's identity token themselves.
    In local dev (no metadata server), this check is skipped.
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
