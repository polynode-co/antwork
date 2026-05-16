"""FastAPI application: GET /health, /upload, /mcp (MCP Streamable HTTP), OAuth endpoints."""

from __future__ import annotations

import logging
import os
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from starlette.responses import JSONResponse as StarletteJSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.mcp.auth import verify_oauth_token
from app.mcp.connect_token import verify_mcp_connect_token
from app.mcp.context import set_client_name, set_user_context
from app.oauth.storage import update_client_last_active, log_tool_call, get_client_name
from app.mcp.server import mcp as mcp_server
from app.oauth.router import router as oauth_router
from app.storage.firebase_storage import upload_bytes_to_storage

_log_level = getattr(logging, os.environ.get("LOG_LEVEL", "INFO").upper(), logging.INFO)
logging.basicConfig(level=_log_level, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)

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


# Process-wide cache of `clientInfo.name` keyed by OAuth client_id. MCP
# `initialize` carries the name once per session; subsequent `tools/call`
# requests on the same OAuth client inherit it. Bounded growth in practice
# — one entry per registered MCP client integration (Claude.ai connector,
# Claude Code, custom integrations) per pod lifetime.
_CLIENT_NAME_CACHE: dict[str, str] = {}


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


def _safe_parse_json(raw: bytes) -> object:
    """Return the parsed JSON object, or None on any error. Never raises."""
    if not raw:
        return None
    try:
        import json as _json
        return _json.loads(raw)
    except Exception:
        return None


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

        # Pre-read the body so we can parse it before delegating. The MCP
        # `initialize` handshake carries `clientInfo.name`, which tools need
        # to decide whether to surface MCP-App iframes vs. plain-text/URL
        # fallbacks (see `host_supports_ui()`). Each MCP request is a single
        # JSON-RPC body, so reading it whole up-front is cheap.
        body = await _read_request_body(receive)
        parsed_body = _safe_parse_json(body)

        # Capture/refresh client name. `initialize` carries the canonical
        # name; cache it by OAuth client_id so subsequent `tools/call`
        # requests on the same client inherit it (the OAuth client maps 1:1
        # to a registered MCP client integration).
        if client_id and isinstance(parsed_body, dict):
            rpc_method = parsed_body.get("method")
            if rpc_method == "initialize":
                client_info = (parsed_body.get("params") or {}).get("clientInfo") or {}
                name = client_info.get("name") if isinstance(client_info, dict) else None
                if isinstance(name, str) and name:
                    _CLIENT_NAME_CACHE[client_id] = name
            set_client_name(_CLIENT_NAME_CACHE.get(client_id))

        # Replay body to the MCP handler. Single-shot: yield the buffered
        # body, then `http.disconnect` so the handler doesn't await more.
        replayed = False

        async def replay_receive():
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body, "more_body": False}
            return {"type": "http.disconnect"}

        await mcp_server.session_manager.handle_request(scope, replay_receive, send)

        # After request is handled, check if it was a tool call and log it
        if client_id and isinstance(parsed_body, dict):
            try:
                if parsed_body.get("method") == "tools/call":
                    tool_name = (parsed_body.get("params") or {}).get("name", "unknown")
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

app.include_router(oauth_router)

# Add MCP middleware (runs before FastAPI routing)
app.add_middleware(MCPRoutingMiddleware)


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


# --------------------------------------------------------------------------
# Token-authenticated multipart upload — backs the in-chat drop-zone iframe
# served at ui://antwork/upload-zone.html. The iframe POSTs here directly
# (same-origin with the iframe's HTML host, so no CORS), so file bytes
# never travel through the LLM's conversation context.
# --------------------------------------------------------------------------


_MAX_BYTES_BY_KIND: dict[str, int] = {
    "image": 25 * 1024 * 1024,
    "video": 100 * 1024 * 1024,
    "document": 25 * 1024 * 1024,
}

_KIND_BY_MIME_PREFIX = (
    ("image/", "image"),
    ("video/", "video"),
    ("application/pdf", "document"),
)

_KIND_BY_EXT = {
    "png": "image", "jpg": "image", "jpeg": "image", "gif": "image",
    "webp": "image", "heic": "image", "bmp": "image",
    "mp4": "video", "mov": "video", "webm": "video", "m4v": "video", "avi": "video",
    "pdf": "document",
}


def _classify_upload(content_type: str | None, filename: str | None) -> str:
    mime = (content_type or "").lower()
    for prefix, kind in _KIND_BY_MIME_PREFIX:
        if mime == prefix or mime.startswith(prefix):
            return kind
    name = (filename or "").lower()
    if "." in name:
        ext = name.rsplit(".", 1)[1]
        kind = _KIND_BY_EXT.get(ext)
        if kind:
            return kind
    return "image"


@app.post("/upload")
async def upload_via_token(
    file: UploadFile = File(...),
    workspace_id: str | None = Form(default=None),
    x_upload_token: str | None = Header(default=None, alias="X-Upload-Token"),
) -> dict:
    """Multipart media upload authenticated by a `media-upload` HMAC token.

    The token is minted by `start_media_upload` and embedded in the iframe
    that surfaces this endpoint to the user — its claims authorize a single
    upload into the (uid, wid) the model already holds OAuth scope for.
    """
    claims = verify_mcp_connect_token(x_upload_token, expected_intent="media-upload")
    if not claims:
        raise HTTPException(status_code=401, detail="Invalid or expired upload token.")

    # The iframe rendering layer can override workspace_id (e.g. multi-
    # workspace UIs), but it must match the token's claim — otherwise the
    # token gets a path it wasn't authorized for.
    if workspace_id and workspace_id != claims["wid"]:
        raise HTTPException(status_code=403, detail="Workspace does not match upload token.")
    wid = claims["wid"]

    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing file.")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="File is empty.")

    kind = _classify_upload(file.content_type, file.filename)
    cap = _MAX_BYTES_BY_KIND.get(kind, _MAX_BYTES_BY_KIND["image"])
    if len(data) > cap:
        raise HTTPException(
            status_code=413,
            detail=f"File too large for a {kind}. Limit: {cap // (1024 * 1024)} MB.",
        )

    safe_filename = re.sub(r"[^a-zA-Z0-9._-]", "_", file.filename)[:120] or "upload"

    try:
        url = await _to_thread(
            upload_bytes_to_storage,
            wid,
            data,
            file_name=safe_filename,
            content_type=file.content_type or "application/octet-stream",
            prefix="mcp",
        )
    except Exception as e:
        logger.exception("[/upload] storage failed")
        raise HTTPException(status_code=500, detail=f"Upload failed: {type(e).__name__}") from e

    # Register the new file in the workspace media collection so list_media
    # immediately surfaces it. Tagged so Claude can find it specifically.
    try:
        from app.firestore.client import get_db
        from google.cloud.firestore_v1 import SERVER_TIMESTAMP

        db = get_db()
        media_ref = await _to_thread(
            lambda: db.collection("media").add({
                "workspaceId": wid,
                "url": url,
                "name": safe_filename,
                "type": kind,
                "size": len(data),
                "uploadedAt": SERVER_TIMESTAMP,
                "uploadedBy": claims["uid"],
                "tags": ["mcp-upload"],
                "usedInPosts": 0,
            })
        )
        media_id = media_ref[1].id
    except Exception:
        logger.exception("[/upload] media doc create failed; file already in storage at %s", url)
        # The bytes are saved; we just couldn't index them. Still useful to
        # the caller — they can attach via URL even without the doc.
        media_id = None

    return {
        "success": True,
        "mediaId": media_id,
        "url": url,
        "type": kind,
        "name": safe_filename,
        "size": len(data),
    }


async def _to_thread(fn, *args, **kwargs):
    import asyncio
    import functools
    return await asyncio.to_thread(functools.partial(fn, *args, **kwargs))
