"""HTTP client for calling Next.js internal endpoints from the agent service.

Uses OIDC identity tokens in production, dummy tokens in local dev.
"""

from __future__ import annotations

import logging
import re
from typing import Any

import httpx

from app.config import M2M_TOKEN_AUDIENCE, NEXTJS_INTERNAL_URL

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
        # IAP on the app (dev) admits a service account only with the audience
        # it expects; terraform sets M2M_TOKEN_AUDIENCE there. Next.js checks
        # issuer and caller, not audience, so the same token passes both.
        headers["Authorization"] = f"Bearer {_get_oidc_token(M2M_TOKEN_AUDIENCE or NEXTJS_INTERNAL_URL)}"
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


class InternalServerError(RuntimeError):
    """A Next.js internal endpoint answered with an uncoded error status.

    A `RuntimeError`, so every caller written before it keeps working. A 5xx
    from a route that reports through `serverErrorResponse` has already filed
    its `$exception` on the Next.js side; a caller that tells this apart from a
    transport failure logs it without `exc_info`, so the agent's logging bridge
    does not file a second one for the same failure.
    """

    def __init__(self, message: str, status_code: int):
        super().__init__(message)
        self.status_code = status_code


def _call(url: str, payload: dict[str, Any], *, timeout: float = 30) -> dict[str, Any]:
    """POST to a Next.js internal endpoint and return the JSON response."""
    resp = httpx.post(url, json=payload, headers=_get_headers(), timeout=timeout)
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
        raise InternalServerError(str(error_msg), resp.status_code)
    return data


def record_api_key_usage(key_id: str, owner_id: str, calls: int) -> dict[str, Any]:
    """Count `calls` MCP calls made with an API key, and ask whether more may follow.

    The REST API's policy for a key (owner's subscription, `api_usage` daily
    count and ceiling), served by Next.js so both doors share it. Answers
    `{"allowed": bool, "code"?, "message"?, "retryAfterSeconds"?}`; a refusal is
    a 200 with `allowed: false`, not an error. See `app/mcp/api_key_policy.py`.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/api-keys/{key_id}/usage"
    return _call(url, {"ownerId": owner_id, "calls": calls}, timeout=5)


def notify_signup(user_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Ask Next.js to send the admin "New User Signup" email for an MCP-first account.

    Short timeout: it runs inside the OAuth token exchange, which the AI client
    is waiting on. The caller treats any failure as best-effort.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/user/{user_id}/signup-notification"
    return _call(url, payload, timeout=10)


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


def publish_post(
    workspace_id: str, post_id: str, tiktok_settings: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Call Next.js to publish a post immediately via Cloud Tasks.

    `tiktok_settings` is the user's answers for this one TikTok post, passed
    through untouched: the route checks them (`post-settings.ts`).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/publish-post"
    payload: dict[str, Any] = {"postId": post_id}
    if tiktok_settings is not None:
        payload["tiktokSettings"] = tiktok_settings
    return _call(url, payload)


def schedule_post(
    workspace_id: str,
    post_id: str,
    scheduled_for: str,
    tiktok_settings: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Call Next.js to schedule a post via Cloud Tasks (TikTok settings as `publish_post`)."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/schedule-post"
    payload: dict[str, Any] = {"postId": post_id, "scheduledFor": scheduled_for}
    if tiktok_settings is not None:
        payload["tiktokSettings"] = tiktok_settings
    return _call(url, payload)


def post_metrics(workspace_id: str, post_id: str) -> dict[str, Any]:
    """Ask Next.js what one post's engagement actually says.

    Same reasoning as `get_performance`: the metric model — which counters a
    platform can report at all, and which stored zeros are fabrications — lives
    in one place. This returns already-interpreted cells so `get_post` can
    report numbers without owning a second copy of that judgement.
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


def find_linkedin_company(workspace_id: str, account_id: str, company: str) -> dict[str, Any]:
    """Look a LinkedIn Page up through Next.js, to tag it in a LinkedIn post.

    `company` is a Page URL, vanity name, organization URN or id. Returns
    `{"company": {urn, name, vanityName}}`; raises `InternalRefusal` with
    `linkedin_company_invalid` / `_not_found` / `_lookup_failed` otherwise.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/linkedin-company"
    return _call(url, {"accountId": account_id, "company": company})


def best_times(workspace_id: str, account_ids: list[str]) -> dict[str, Any]:
    """Best times to post per account, from the Next.js engine (src/lib/best-times)."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/best-times"
    return _call(url, {"accountIds": account_ids})


def create_pinterest_board(workspace_id: str, account_id: str, name: str) -> dict[str, Any]:
    """Create a board on a Pinterest account through Next.js.

    Same helper as the composer's "Create board" dialog. Returns
    `{"board": {id, name, description}}`; raises `InternalRefusal` with
    `error: "pinterest_board_create_failed"` when Pinterest refuses.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/pinterest-boards/create"
    return _call(url, {"accountId": account_id, "name": name})


def attach_media(
    workspace_id: str,
    post_ids: list[str],
    media_urls: list[str],
    *,
    mode: str,
    actor_id: str,
) -> dict[str, Any]:
    """Put media on posts through Next.js (`attachMedia`, `src/lib/posts/attach-media.ts`).

    *mode* ``"append"`` adds the files to every post (each target fails
    alone); ``"replace"`` sets one post's exact list. Returns
    ``{attached, notAttached, publishBlockers, originalityWarning?}``; raises
    `InternalRefusal` for `media_not_in_library`, `too_many_posts` and
    `invalid_arguments`. 20s, under the hosts' 25s tool timeout.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/post-media"
    return _call(
        url,
        {"postIds": post_ids, "mediaUrls": media_urls, "mode": mode, "actorId": actor_id},
        timeout=20,
    )


def create_drafts(
    workspace_id: str,
    drafts: list[dict[str, Any]],
    *,
    owner_id: str,
    request_id: str,
    campaign_id: str | None = None,
    media_urls: list[str] | None = None,
    scheduled_for: str | None = None,
    first_must_succeed: bool = False,
) -> dict[str, Any]:
    """Write MCP drafts through Next.js (`createPosts`, the `drafts` route).

    Each draft is `{accountId, text, hashtags?, goal?, userTags?,
    pinterestBoardId?, platformOptions?}`. Returns `{campaignId?,
    createdCount, posts: [...]}` with one row per draft, `status` `created`
    or `rejected`. *request_id* makes a retry return the drafts already
    written; *first_must_succeed* writes nothing when the first is refused.
    Raises `InternalRefusal` for `media_not_in_library`, `too_many_posts`
    and `invalid_arguments`. 20s, under the hosts' 25s tool timeout.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/drafts"
    payload: dict[str, Any] = {"ownerId": owner_id, "requestId": request_id, "drafts": drafts}
    if campaign_id:
        payload["campaignId"] = campaign_id
    if media_urls:
        payload["mediaUrls"] = media_urls
    if scheduled_for:
        payload["scheduledFor"] = scheduled_for
    if first_must_succeed:
        payload["firstMustSucceed"] = True
    return _call(url, payload, timeout=20)


def update_post(workspace_id: str, post_id: str, *, actor_id: str, **fields: Any) -> dict[str, Any]:
    """Edit a post through Next.js (`updatePost`, the `update-post` route).

    *fields* are the route's optional body keys (`text`, `hashtags`,
    `accountId`, `goal`, `campaignId`, `status`, `scheduledFor`,
    `pinterestBoardId`, `platformOptions`); a ``None`` is left out. Returns the
    saved post's notices, or ``{"refused": <tool result>, "guard"?: True}`` when
    the edit was declined. A 5xx carries the sentence the tool returns.
    20s, under the hosts' 25s tool timeout.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/update-post"
    payload: dict[str, Any] = {"actorId": actor_id, "postId": post_id}
    payload.update({k: v for k, v in fields.items() if v is not None})
    return _call(url, payload, timeout=20)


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


def ingest_media(workspace_id: str, source_url: str, *, actor_id: str) -> dict[str, Any]:
    """Fetch a public URL into the workspace's media library through Next.js.

    `ingestUrl` (`src/lib/media/ingest-url.ts`), the store behind
    `POST /api/v1/media` too. Returns ``{mediaId, url, type, mimeType, size,
    durationSeconds}``, or ``{failure: {code, status?, size?, maxSize?}}`` for a
    link that did not become a file. 75s: the route's own fetch gives up at 60.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/media-ingest"
    return _call(url, {"actorId": actor_id, "url": source_url}, timeout=75)


def engagement_history(
    workspace_id: str,
    *,
    actor_id: str,
    days: int | None,
    post_id: str | None = None,
) -> dict[str, Any]:
    """`get_engagement_history`'s tables, read by Next.js.

    `src/lib/metrics/engagement-history.ts`, the same function
    `GET /api/v1/analytics/daily` answers from. Returns the workspace table
    (with its `followers` table), or with *post_id* that post's; a post not in
    the workspace raises `InternalRefusal` (`post_not_found`).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/engagement-history"
    body: dict[str, Any] = {"actorId": actor_id, "days": days}
    if post_id:
        body["postId"] = post_id
    return _call(url, body, timeout=30)


def update_workspace(workspace_id: str, *, actor_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    """MCP `update_workspace`, written by Next.js.

    `editWorkspace` in `src/lib/workspaces/update-workspace.ts`, the function
    the web app's identity modal and `PATCH /api/v1/workspaces/{id}` call: the
    same rules, the same `brandVersion` bump. *fields* uses the route's names
    (`name`, `website`, `logoUrl`, `timezone`, `preferredTimes`,
    `tagOutboundLinks`); only the fields passed change. Answers
    `{updatedFields, workspace}`; a field the rules refuse raises
    `InternalRefusal` with its code (`invalid_name`, `invalid_website`, …).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/update-workspace"
    return _call(url, {"actorId": actor_id, **fields}, timeout=20)


def list_media(
    workspace_id: str, *, actor_id: str, media_type: str | None, limit: int, cursor: str | None
) -> dict[str, Any]:
    """One page of MCP `list_media`, read by Next.js.

    `listMediaForAgent` in `src/lib/media/library.ts`, the library the web media
    page and `GET /api/v1/media` read. Answers `{items, nextCursor}`; each
    item's `url` is the stored one, for the caller to sign.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/list-media"
    return _call(url, {"actorId": actor_id, "type": media_type, "limit": limit, "cursor": cursor}, timeout=20)


def delete_media(workspace_id: str, *, actor_id: str, media_id: str) -> dict[str, Any]:
    """MCP `delete_media`, by Next.js (`deleteMedia` with the in-use refusal).

    Answers `{deletedMediaId}`. A file that is not this workspace's raises
    `InternalRefusal` (`media_not_found`); one still on a post raises it with
    `media_in_use`, `name` and `usedInPosts`.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/delete-media"
    return _call(url, {"actorId": actor_id, "mediaId": media_id}, timeout=20)


def list_posts(workspace_id: str, *, actor_id: str, **filters: Any) -> dict[str, Any]:
    """MCP `list_posts`, read by Next.js (`agentListPosts` in `src/lib/posts/agent-post-reads.ts`).

    *filters* uses the route's names: `limit` (1-50), `status`, `query`,
    `platform`, `campaignId`, `dateFrom`, `dateTo`, `groupByDay`. Answers
    `{posts, totalCount, query?}` or `{calendar, dateRange, totalPosts}`; media
    URLs are the stored ones. An unreadable calendar `dateFrom` raises
    `InternalRefusal` (`invalid_date_from`).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/list-posts"
    return _call(url, {"actorId": actor_id, **filters}, timeout=20)


def read_post(workspace_id: str, *, actor_id: str, post_id: str) -> dict[str, Any]:
    """MCP `get_post`, read by Next.js: `{post, metricCells}` in one call.

    `post` is `get_post_by_id`'s shape with stored media URLs; `metricCells` is
    what the `post-metrics` route answers, for a published post, else null. A
    post not in the workspace raises `InternalRefusal` (`post_not_found`).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/post-read"
    return _call(url, {"actorId": actor_id, "postId": post_id}, timeout=20)


def list_workspaces(user_id: str) -> dict[str, Any]:
    """MCP `list_workspaces`' reads, by Next.js, in one call.

    `listWorkspacesForAgent` in `src/lib/workspaces/agent-workspace-reads.ts`:
    `{workspaces, defaultWorkspaceId, account}`, the member workspaces in
    `get_user_workspaces`' shape, the persisted default, and the account block
    (profile and quota).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/user/{user_id}/workspaces"
    return _call(url, {}, timeout=20)


def social_accounts(workspace_id: str, *, actor_id: str) -> dict[str, Any]:
    """MCP `list_social_accounts`' reads, by Next.js: `{accounts, followers}`.

    `accounts` is `get_workspace_social_accounts`' shape with stored avatar
    URLs; `followers` maps account id to its follower summary.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/social-accounts"
    return _call(url, {"actorId": actor_id}, timeout=20)


def performance_table(
    workspace_id: str, *, actor_id: str, days: int, limit: int, platform: str | None = None
) -> dict[str, Any]:
    """MCP `get_performance`'s table, built by Next.js (`performanceTable`).

    `{schema, rows, rowCount, platformTotals, window}`, or for a window with no
    measured posts `{..., platformTotals: [], message, empty: true}`.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/performance-table"
    body: dict[str, Any] = {"actorId": actor_id, "days": days, "limit": limit}
    if platform:
        body["platform"] = platform
    return _call(url, body, timeout=30)


def post_context(workspace_id: str, *, actor_id: str, **selection: Any) -> dict[str, Any]:
    """MCP `get_post_context`'s reads, by Next.js, in one call (`postContext`).

    *selection* is `platform` / `accountId`, or `accountIds`. Answers
    `{result}`: the bundle, or the error the tool returns as it is.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/post-context"
    return _call(url, {"actorId": actor_id, **selection}, timeout=25)
