"""HTTP client for calling Next.js internal endpoints from the agent service.

Uses OIDC identity tokens in production, dummy tokens in local dev.
"""

from __future__ import annotations

import logging
import re
from typing import Any

import httpx

from app.config import NEXTJS_INTERNAL_URL

logger = logging.getLogger(__name__)

_LOCAL_DEV = NEXTJS_INTERNAL_URL.startswith("http://localhost")

# Same shape mcp_results uses to tell a machine code from prose.
_MACHINE_CODE = re.compile(r"^[a-z][a-z0-9_]{0,39}$")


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


class InternalRefusal(RuntimeError):
    """A deliberate product refusal from a Next.js internal endpoint.

    Distinct from a transport or server failure: the endpoint understood the
    request and declined it, and the JSON body carries a machine code the MCP
    tool re-emits verbatim. Collapsing these into a bare RuntimeError, as this
    module used to, stripped the code and the model saw only "Failed to
    schedule post X" — which it answers by retrying, once per remaining slot.
    """

    def __init__(self, payload: dict[str, Any]):
        super().__init__(payload.get("message") or payload.get("error") or "Refused")
        self.payload = payload


def _call(url: str, payload: dict[str, Any]) -> dict[str, Any]:
    """POST to a Next.js internal endpoint and return the JSON response."""
    resp = httpx.post(url, json=payload, headers=_get_headers(), timeout=30)
    try:
        data = resp.json()
    except Exception:
        logger.error(
            "[nextjs_client] Non-JSON response (%s): %s",
            resp.status_code,
            resp.text[:200],
            exc_info=True,
        )
        raise RuntimeError(f"Internal service returned status {resp.status_code}")
    if resp.status_code >= 400:
        # A machine code in `error` marks a refusal the model can act on. Anything
        # else is a failure and keeps the old flattened shape.
        error_value = data.get("error")
        if isinstance(error_value, str) and _MACHINE_CODE.match(error_value):
            raise InternalRefusal(data)
        error_msg = error_value or f"Status {resp.status_code}"
        raise RuntimeError(error_msg)
    return data


def get_post_quota(user_id: str) -> dict[str, Any]:
    """Read a user's post-quota position from Next.js.

    Served by the app rather than computed here on purpose: the limits and the
    counting rule live in one place, and a number shown to the user that can
    drift from the number the enforcement uses is worse than no number.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/user/{user_id}/quota"
    return _call(url, {})


def get_performance(
    workspace_id: str,
    days: int = 30,
    platform: str | None = None,
    limit: int = 200,
) -> dict[str, Any]:
    """Read per-platform performance from Next.js.

    Served by the app rather than computed here, for the same reason as
    `get_post_quota`: the metric model — what each platform's numbers mean, and
    which of them may be added together — lives in one place. Two
    implementations of "engagement" is exactly what this replaces. The web page
    and this tool now call the same function.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/performance"
    payload: dict[str, Any] = {"days": days, "limit": limit}
    if platform:
        payload["platform"] = platform
    return _call(url, payload)


def publish_post(workspace_id: str, post_id: str) -> dict[str, Any]:
    """Call Next.js to publish a post immediately via Cloud Tasks."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/publish-post"
    return _call(url, {"postId": post_id})


def schedule_post(workspace_id: str, post_id: str, scheduled_for: str) -> dict[str, Any]:
    """Call Next.js to schedule a post via Cloud Tasks."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/schedule-post"
    return _call(url, {"postId": post_id, "scheduledFor": scheduled_for})


def post_metrics(workspace_id: str, post_id: str) -> dict[str, Any]:
    """Ask Next.js what one post's engagement actually says.

    Same reasoning as `get_performance`: the metric model — which counters a
    platform can report at all, and which stored zeros are fabrications — lives
    in one place. This returns already-interpreted cells so the post-card can
    render numbers without owning a second copy of that judgement.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/post-metrics"
    return _call(url, {"postId": post_id})


def unschedule_post(workspace_id: str, post_id: str) -> dict[str, Any]:
    """Call Next.js to move a scheduled post back to draft.

    Goes through Next.js rather than writing the status here because the
    Cloud Task has to be cancelled in the same breath — a status flip alone
    leaves the queued publish alive.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/unschedule-post"
    return _call(url, {"postId": post_id})


def list_pinterest_boards(workspace_id: str, account_id: str) -> dict[str, Any]:
    """Read a Pinterest account's boards from Next.js.

    Served by the app because the lookup, pagination and token refresh live
    next to the publisher that uses the same helper. Raises `InternalRefusal`
    with `error: "pinterest_boards_unavailable"` when Pinterest refuses.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/pinterest-boards"
    return _call(url, {"accountId": account_id})


def tiktok_creator_info(workspace_id: str, account_id: str) -> dict[str, Any]:
    """Read a TikTok creator's current posting options from Next.js.

    The audience options must come from TikTok's creator_info per post, and the
    lookup and token refresh live next to the publisher. Raises `InternalRefusal`
    with `error: "tiktok_creator_info_unavailable"` when TikTok refuses.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/tiktok-creator-info"
    return _call(url, {"accountId": account_id})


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


def comment_post(
    workspace_id: str,
    text: str,
    *,
    post_id: str | None = None,
    post_urn: str | None = None,
    account_id: str | None = None,
    parent_comment_urn: str | None = None,
) -> dict[str, Any]:
    """Call Next.js to create a comment on a LinkedIn post.

    Either resolve the target from an Antwork post (``post_id``) or comment on
    an explicit LinkedIn URN (``post_urn`` + ``account_id``).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/comment-post"
    payload: dict[str, Any] = {"text": text}
    if post_id is not None:
        payload["postId"] = post_id
    if post_urn is not None:
        payload["postUrn"] = post_urn
    if account_id is not None:
        payload["accountId"] = account_id
    if parent_comment_urn is not None:
        payload["parentCommentUrn"] = parent_comment_urn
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


def refresh_post_metrics(
    workspace_id: str, post_ids: list[str], *, force: bool = False
) -> dict[str, Any]:
    """Force a live metrics refresh on a specific set of posts.

    Hits each connected platform's analytics API for the given posts and
    writes the aggregated numbers back to Firestore. The platform calls
    happen sequentially with throttling — runtime grows ~linearly with the
    number of (post × account × platform) tuples, so the caller should cap
    the input list (server enforces 25/call as a backstop).

    A post refreshed within the last 15 minutes comes back
    `status: "skipped", reason: "refreshed_recently"` unless `force` is set.
    That floor is what stops a burst of calls spending a day's LinkedIn quota
    in one turn; pass `force` only when the user explicitly asks again.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/refresh-post-metrics"
    # Bumped from the default 30s — a 25-post batch hitting 3 platforms each
    # with 200ms throttling is comfortably over 30s in the worst case.
    payload: dict[str, Any] = {"postIds": post_ids}
    if force:
        payload["force"] = True
    resp = httpx.post(url, json=payload, headers=_get_headers(), timeout=180)
    try:
        data = resp.json()
    except Exception:
        logger.error(
            "[nextjs_client] refresh_post_metrics non-JSON response (%s): %s",
            resp.status_code,
            resp.text[:200],
            exc_info=True,
        )
        raise RuntimeError(f"Internal service returned status {resp.status_code}")
    if resp.status_code >= 400:
        raise RuntimeError(data.get("error", f"Status {resp.status_code}"))
    return data


def create_workspace(
    user_id: str, *, name: str | None = None, provision: bool = False
) -> dict[str, Any]:
    """Ask Next.js to create a workspace for a user.

    Served by the app rather than written here for the same reason as
    `get_post_quota`: a workspace document has one shape, and it is the one the
    browser writes. The Python copy of this write is gone.

    *provision* is the idempotent first-workspace path — an account that already
    owns one gets it back with ``adopted: true`` instead of a second — and takes
    the app's default name when *name* is omitted. A named call without it
    always creates.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/user/{user_id}/workspace"
    payload: dict[str, Any] = {}
    if name is not None:
        payload["name"] = name
    if provision:
        payload["provision"] = True
    return _call(url, payload)
