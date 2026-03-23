"""Cloud Tasks router — brand extraction & voice profile endpoints."""

from __future__ import annotations

import logging
import os

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/tasks", tags=["tasks"])

# Skip Cloud Tasks header verification in local development
_LOCAL_DEV = os.environ.get("NEXTJS_INTERNAL_URL", "").startswith("http://localhost")


def _verify_cloud_tasks(request: Request) -> None:
    """Verify the request comes from Cloud Tasks (header check).

    Cloud Tasks sets X-CloudTasks-TaskName and X-CloudTasks-QueueName on every
    delivery. In production, IAM (roles/run.invoker) is the real auth gate; this
    is a lightweight sanity check. Skipped in local dev.
    """
    if _LOCAL_DEV:
        return
    task_name = request.headers.get("X-CloudTasks-TaskName")
    queue_name = request.headers.get("X-CloudTasks-QueueName")
    if not task_name or not queue_name:
        raise HTTPException(status_code=401, detail="Unauthorized — must be called from Cloud Tasks")


# ── Brand Extraction ─────────────────────────────────────────────────────────


class BrandExtractionPayload(BaseModel):
    workspaceId: str
    userId: str
    website: str
    locale: str | None = None
    brandingOnly: bool | None = False  # Skip content guidelines, extract only logo/colors/typography


@router.post("/workspace/{workspace_id}/extract-brand")
async def extract_brand(workspace_id: str, request: Request):
    _verify_cloud_tasks(request)

    body = await request.json()
    payload = BrandExtractionPayload(**body)

    if not payload.userId or not payload.website:
        return JSONResponse({"error": "Missing required fields"}, status_code=400)

    # Import here to avoid circular / heavy imports at module level
    from app.tasks.brand_extraction import run_brand_extraction

    return await run_brand_extraction(workspace_id, payload)


# ── Voice Profile ────────────────────────────────────────────────────────────


class VoiceProfilePayload(BaseModel):
    workspaceId: str
    socialAccountId: str
    platform: str
    userId: str
    maxPosts: int | None = None


@router.post("/workspace/{workspace_id}/voice-profile")
async def voice_profile(workspace_id: str, request: Request):
    _verify_cloud_tasks(request)

    body = await request.json()
    payload = VoiceProfilePayload(**body)

    if not payload.socialAccountId or not payload.platform:
        return JSONResponse({"error": "Missing required fields"}, status_code=400)

    from app.tasks.voice_profile import run_voice_profile

    return await run_voice_profile(workspace_id, payload)
