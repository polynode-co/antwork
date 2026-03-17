"""FastAPI application: POST /chat (SSE), GET /health."""

from __future__ import annotations

import logging

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.agent.types import ChatRequest
from app.streaming.sse_handler import stream_agent_chat

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(title="Antwork Agent Service", version="0.1.0")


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
