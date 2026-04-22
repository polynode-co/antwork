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


def _call(url: str, payload: dict[str, Any]) -> dict[str, Any]:
    """POST to a Next.js internal endpoint and return the JSON response."""
    resp = httpx.post(url, json=payload, headers=_get_headers(), timeout=30)
    try:
        data = resp.json()
    except Exception:
        logger.error("[nextjs_client] Non-JSON response (%s): %s", resp.status_code, resp.text[:200])
        raise RuntimeError(f"Internal service returned status {resp.status_code}")
    if resp.status_code >= 400:
        error_msg = data.get("error", f"Status {resp.status_code}")
        raise RuntimeError(error_msg)
    return data


def publish_post(workspace_id: str, post_id: str) -> dict[str, Any]:
    """Call Next.js to publish a post immediately via Cloud Tasks."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/publish-post"
    return _call(url, {"postId": post_id})


def schedule_post(workspace_id: str, post_id: str, scheduled_for: str) -> dict[str, Any]:
    """Call Next.js to schedule a post via Cloud Tasks."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/schedule-post"
    return _call(url, {"postId": post_id, "scheduledFor": scheduled_for})


def retry_post(workspace_id: str, post_id: str) -> dict[str, Any]:
    """Call Next.js to retry a failed post via Cloud Tasks."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/retry-post"
    return _call(url, {"postId": post_id})


def delete_post(
    workspace_id: str,
    post_id: str,
    *,
    delete_from_platforms: bool | list[str] | None = None,
    preserve_analytics: bool | None = None,
    user_id: str | None = None,
) -> dict[str, Any]:
    """Call Next.js to delete a post.

    Cancels pending Cloud Tasks, cascades cleanup (workspace_topics.postIds,
    metrics_history), and optionally queues platform-side deletion
    (LinkedIn/X/etc. via their public APIs).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/delete-post"
    payload: dict[str, Any] = {"postId": post_id}
    if delete_from_platforms is not None:
        payload["deleteFromPlatforms"] = delete_from_platforms
    if preserve_analytics is not None:
        payload["preserveAnalytics"] = preserve_analytics
    if user_id is not None:
        payload["userId"] = user_id
    return _call(url, payload)


def fetch_posts(
    workspace_id: str,
    social_account_id: str,
    platform: str,
    max_posts: int = 5,
) -> list[dict[str, Any]]:
    """Fetch recent posts from a platform via the Next.js internal endpoint.

    Returns a list of post dicts with text, publishedAt, engagementMetrics, etc.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/fetch-posts"
    data = _call(url, {
        "socialAccountId": social_account_id,
        "platform": platform,
        "maxPosts": max_posts,
    })
    return data.get("posts", [])
