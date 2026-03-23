"""HTTP client for calling Next.js internal endpoints from the agent service.

Uses OIDC identity tokens in production, dummy tokens in local dev.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import NEXTJS_INTERNAL_URL

logger = logging.getLogger(__name__)

_LOCAL_DEV = NEXTJS_INTERNAL_URL.startswith("http://localhost")


def _get_oidc_token(audience: str) -> str:
    import google.auth.transport.requests
    import google.oauth2.id_token

    request = google.auth.transport.requests.Request()
    return google.oauth2.id_token.fetch_id_token(request, audience)


def _get_headers() -> dict[str, str]:
    headers: dict[str, str] = {"Content-Type": "application/json"}
    if not _LOCAL_DEV:
        headers["Authorization"] = f"Bearer {_get_oidc_token(NEXTJS_INTERNAL_URL)}"
    else:
        headers["Authorization"] = "Bearer local-dev"
    return headers


def publish_post(workspace_id: str, post_id: str) -> dict[str, Any]:
    """Call Next.js to publish a post immediately via Cloud Tasks."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/publish-post"
    resp = httpx.post(url, json={"postId": post_id}, headers=_get_headers(), timeout=30)
    return resp.json()


def schedule_post(workspace_id: str, post_id: str, scheduled_for: str) -> dict[str, Any]:
    """Call Next.js to schedule a post via Cloud Tasks."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/schedule-post"
    resp = httpx.post(
        url,
        json={"postId": post_id, "scheduledFor": scheduled_for},
        headers=_get_headers(),
        timeout=30,
    )
    return resp.json()


def retry_post(workspace_id: str, post_id: str) -> dict[str, Any]:
    """Call Next.js to retry a failed post via Cloud Tasks."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/retry-post"
    resp = httpx.post(url, json={"postId": post_id}, headers=_get_headers(), timeout=30)
    return resp.json()
