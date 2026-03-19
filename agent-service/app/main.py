"""FastAPI application: POST /chat (SSE), GET /health."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.agent.types import ChatRequest
from app.streaming.sse_handler import stream_agent_chat
from app.tasks.router import router as tasks_router

import os

_log_level = getattr(logging, os.environ.get("LOG_LEVEL", "INFO").upper(), logging.INFO)
logging.basicConfig(level=_log_level, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)

# Enable ADK internal logging (agent execution, tool calls, LLM requests)
# Set LOG_LEVEL=DEBUG locally to see full ADK traces
logging.getLogger("google.adk").setLevel(_log_level)
logging.getLogger("google.genai").setLevel(_log_level)


def _setup_cloud_trace() -> None:
    """Configure OpenTelemetry with Cloud Trace exporter.

    ADK emits spans internally via OpenTelemetry. By setting a TracerProvider
    with the Cloud Trace exporter, all agent/tool/LLM spans are automatically
    exported for distributed tracing in Cloud Console.

    Gracefully skips if dependencies are unavailable (e.g. local dev).
    """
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


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup/shutdown lifecycle."""
    _setup_cloud_trace()
    yield


app = FastAPI(title="Antwork Agent Service", version="0.1.0", lifespan=lifespan)
app.include_router(tasks_router)


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


@app.post("/chat")
async def chat(request: Request):
    """SSE streaming chat endpoint.

    Auth is handled at the infrastructure level:
    - Cloud Run ingress is INTERNAL_ONLY
    - Only the app SA has roles/run.invoker
    - Traffic flows through the shared VPC
    """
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
