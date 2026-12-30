"""HTTP client for calling Next.js internal endpoints from the agent service.

Uses OIDC identity tokens in production, dummy tokens in local dev.
"""

from __future__ import annotations

import logging
import os
import re
from contextvars import ContextVar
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


# The routine a tool call runs for (`routine_id` on get_post_context,
# create_post, schedule_post, publish_post), with the client running it. Set by
# the tool at entry (`server._enter_routine`), read by the four calls below
# that carry it to Next.js, so the draft-writing paths need no new argument.
routine_scope: ContextVar[dict[str, str] | None] = ContextVar("routine_scope", default=None)


def _with_routine(payload: dict[str, Any]) -> dict[str, Any]:
    scope = routine_scope.get()
    return {**payload, **scope} if scope else payload


def _call(url: str, payload: dict[str, Any], *, timeout: float = 30) -> dict[str, Any]:
    """POST to a Next.js internal endpoint and return the JSON response."""
    try:
        resp = httpx.post(url, json=payload, headers=_get_headers(), timeout=timeout)
    except httpx.TimeoutException as exc:
        # The app did not answer in time: a deploy's revision switch or a cold
        # start (a read can time out while a new revision starts, and a
        # caller's `logger.exception` would file that as a defect). A 504-shaped `InternalServerError`, so callers answer
        # with a retryable refusal and log it without `exc_info`.
        raise InternalServerError(f"Timed out after {timeout}s ({type(exc).__name__})", 504) from exc
    try:
        data = resp.json()
    except Exception:
        if resp.status_code >= 400:
            # An error status with a body that is not JSON: the platform in
            # front of the app (a 502 or 503 page while a revision starts), not
            # the route. The status is the answer, as on the timeout path, so
            # callers keep telling it from a bug; no `exc_info`, since the
            # parse error is not the failure.
            logger.warning(
                "[nextjs_client] Non-JSON %s response: %s",
                resp.status_code,
                resp.text[:200],
            )
            raise InternalServerError(f"Status {resp.status_code} (non-JSON body)", resp.status_code) from None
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
        # Some refusals put the sentence in `error` and the code in `code`
        # (Pinterest's board-required): re-shape them as the coded refusal they
        # are, or the tool answers its generic "Failed to …" and the model retries.
        code_value = data.get("code")
        if isinstance(code_value, str) and _MACHINE_CODE.match(code_value) and resp.status_code < 500:
            raise InternalRefusal({**data, "error": code_value, "message": data.get("message") or error_value})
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


def publish_post(
    workspace_id: str,
    post_id: str,
    tiktok_settings: dict[str, Any] | None = None,
    *,
    actor_id: str | None = None,
    await_media: bool = False,
    youtube_consent: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Call Next.js to publish a post immediately via Cloud Tasks.

    *youtube_consent*: the user's yes in this conversation to this YouTube
    post's summary, ``{userConsented: true, client, batchSize}``; without it a
    YouTube post is refused ``youtube_consent_needed`` (`youtube-send-gate.ts`).

    `tiktok_settings` is the user's answers for this one TikTok post, passed
    through untouched: the route checks them (`post-settings.ts`). With
    *actor_id* the route first checks the post's account can publish
    (`accountDispatchRefusal`), its reconnect links signed for the actor, and
    refuses `account_needs_reconnect` / `account_pending_payment`.

    *await_media*: the caller is ChatGPT, whose images often cannot reach
    Antwork. A post refused for its missing image, or whose upload never
    arrived, is held and goes out once the image is added (`awaiting-media.ts`,
    #3555); the refusal then carries `awaitingMedia`.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/publish-post"
    payload: dict[str, Any] = {"postId": post_id}
    if actor_id:
        payload["actorId"] = actor_id
    if tiktok_settings is not None:
        payload["tiktokSettings"] = tiktok_settings
    if await_media:
        payload["awaitMedia"] = True
    if youtube_consent:
        payload["youtubeConsent"] = youtube_consent
    return _call(url, _with_routine(payload))


def schedule_post(
    workspace_id: str,
    post_id: str,
    scheduled_for: str,
    tiktok_settings: dict[str, Any] | None = None,
    *,
    actor_id: str | None = None,
    moving_post_ids: list[str] | None = None,
    await_media: bool = False,
    youtube_consent: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Call Next.js to schedule a post via Cloud Tasks (TikTok settings, actor, *await_media* and *youtube_consent* as `publish_post`).

    *moving_post_ids*: posts of the same `schedules` batch that move after this
    one, whose current times the gap and daily-cap checks leave out.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/schedule-post"
    payload: dict[str, Any] = {"postId": post_id, "scheduledFor": scheduled_for}
    if actor_id:
        payload["actorId"] = actor_id
    if moving_post_ids:
        payload["movingPostIds"] = moving_post_ids
    if tiktok_settings is not None:
        payload["tiktokSettings"] = tiktok_settings
    if await_media:
        payload["awaitMedia"] = True
    if youtube_consent:
        payload["youtubeConsent"] = youtube_consent
    return _call(url, _with_routine(payload))


def batch_layout(workspace_id: str, moves: list[dict[str, str]], *, staying: list[str] | None = None) -> dict[str, Any]:
    """Which moves of a batch must not be made (`checkBatchLayout`, `src/lib/posts/batch-layout.ts`).

    *moves*: ``{postId, scheduledFor}`` in the order the batch applies them;
    *staying*: batch posts whose own change was refused, at their current
    times. Returns ``{refused: [{postId, error, message, ...}]}``; writes nothing.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/batch-layout"
    payload: dict[str, Any] = {"moves": moves}
    if staying:
        payload["staying"] = staying
    return _call(url, payload, timeout=15)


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


def fit_post_media(
    workspace_id: str,
    post_ids: list[str],
    media_urls: list[str],
    *,
    mode: str,
    actor_id: str,
) -> dict[str, Any]:
    """`add_media(fit=...)` through Next.js (`fitPostMedia`, `src/lib/posts/fit-post-media.ts`).

    Appends *media_urls* (library files) to each post, then replaces every
    image its platform refuses for its aspect ratio with a copy fitted by
    *mode* (``"crop"`` or ``"pad"``). Returns the `attach_media` shape plus
    ``fitted`` and ``fitNotes``; raises `InternalRefusal` for
    `media_not_in_library`, `too_many_posts` and `invalid_arguments`. 22s:
    each image is a download, a resize and an upload.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/post-media-fit"
    return _call(
        url,
        {"postIds": post_ids, "mediaUrls": media_urls, "mode": mode, "actorId": actor_id},
        timeout=22,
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
    allow_duplicate: bool = False,
) -> dict[str, Any]:
    """Write MCP drafts through Next.js (`createPosts`, the `drafts` route).

    Each draft is `{accountId, text, hashtags?, goal?, userTags?,
    pinterestBoardId?, platformOptions?}`. Returns `{campaignId?,
    createdCount, posts: [...]}` with one row per draft, `status` `created`,
    `rejected` or `duplicate` (the account already has that text and media
    unsent: the row is that post, nothing written; *allow_duplicate* writes it
    anyway). *request_id* makes a retry return the drafts already written;
    *first_must_succeed* writes nothing when the first is refused or a duplicate.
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
    if allow_duplicate:
        payload["allowDuplicate"] = True
    return _call(url, _with_routine(payload), timeout=20)


def update_post(workspace_id: str, post_id: str, *, actor_id: str, **fields: Any) -> dict[str, Any]:
    """Edit a post through Next.js (`updatePost`, the `update-post` route).

    *fields* are the route's optional body keys (`text`, `hashtags`,
    `accountId`, `goal`, `campaignId`, `status`, `scheduledFor`,
    `pinterestBoardId`, `platformOptions`, `movingPostIds`); a ``None`` is left out. Returns the
    saved post's notices, or ``{"refused": <tool result>, "guard"?: True}`` when
    the edit was declined. A 5xx carries the sentence the tool returns.
    20s, under the hosts' 25s tool timeout.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/update-post"
    payload: dict[str, Any] = {"actorId": actor_id, "postId": post_id}
    payload.update({k: v for k, v in fields.items() if v is not None})
    return _call(url, payload, timeout=20)


def retry_post(
    workspace_id: str,
    post_id: str,
    *,
    actor_id: str | None = None,
    youtube_consent: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Call Next.js to retry a failed post via Cloud Tasks (actor and *youtube_consent* as `publish_post`)."""
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/retry-post"
    payload: dict[str, Any] = {"postId": post_id}
    if actor_id:
        payload["actorId"] = actor_id
    if youtube_consent:
        payload["youtubeConsent"] = youtube_consent
    return _call(url, payload)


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


def platform_posts(workspace_id: str, *, actor_id: str, **selection: Any) -> dict[str, Any]:
    """MCP `fetch_platform_posts`, read and merged by Next.js.

    `fetchWorkspacePlatformPosts` in `src/lib/platforms/common/workspace-platform-posts.ts`:
    *selection* is `platform?`, `accountId?`, `maxPosts`, `cursor?`. Answers `{accounts,
    totalPosts, activeAccounts}`; nothing matching is an `InternalRefusal`
    `no_connected_account` whose `message` the tool returns, and a cursor no
    read returned is one with `invalid_cursor`. 25s: one platform
    read per account, in parallel.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/platform-posts"
    return _call(url, {"actorId": actor_id, **selection}, timeout=25)


def platform_discovery(workspace_id: str, *, actor_id: str, **selection: Any) -> dict[str, Any]:
    """MCP `fetch_platform_posts` with `source` "search" or "account", served by Next.js.

    `discoverPlatformPosts` in `src/lib/platforms/discovery/index.ts`:
    *selection* is `platform`, `source`, `query?`, `handle?`, `accountId?`,
    `sinceDays?`, `limit?`. Answers the ranked result; a plan, budget or
    network refusal is an `InternalRefusal` whose payload the tool returns.
    25s: one network read, sometimes three calls (YouTube).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/platform-discovery"
    return _call(url, {"actorId": actor_id, **selection}, timeout=25)


def create_workspace(
    user_id: str, *, name: str | None = None, provision: bool = False
) -> dict[str, Any]:
    """Ask Next.js to create a workspace for a user.

    Served by the app rather than written here: a workspace document has one
    shape, and `createWorkspaceForUser` owns it, with the name rules, the
    plan's workspace allowance and the signup gate. The Python copy of this write is gone.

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


def register_media(
    workspace_id: str,
    *,
    actor_id: str,
    url: str,
    mime_type: str,
    url_hint: str | None = None,
    duration_seconds: float | None = None,
    size: int | None = None,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Add a file this service stored to the workspace's media library.

    `registerMedia` in `src/lib/media/library.ts` behind the internal
    `media-register` route: the record the web's upload and the URL ingest
    write, typed and named from *url_hint* and *mime_type*; *duration_seconds*
    and *details* (title, description, suggestedAt) are kept for a video.
    Answers `{mediaId, type, details?}`, `details` being what the record keeps.
    """
    url_ = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/media-register"
    payload: dict[str, Any] = {"actorId": actor_id, "url": url, "mimeType": mime_type}
    if url_hint:
        payload["urlHint"] = url_hint
    if duration_seconds is not None:
        payload["durationSeconds"] = duration_seconds
    if size is not None:
        payload["size"] = size
    if details:
        payload["details"] = details
    return _call(url_, payload, timeout=15)


def fill_video_details(
    workspace_id: str, media_id: str, *, actor_id: str, details: dict[str, Any]
) -> dict[str, Any]:
    """Give a library video the *details* it does not have yet.

    `fillVideoDetails` in `src/lib/media/library.ts` behind the internal
    `media-details` route. Answers `{details, detailsKept?}`; `not_a_video` and
    `media_not_found` raise `InternalRefusal`.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/media-details"
    return _call(url, {"actorId": actor_id, "mediaId": media_id, "details": details}, timeout=10)


def mint_upload_ticket(
    workspace_id: str,
    *,
    actor_id: str,
    post_ids: list[str],
    size: int | None = None,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """A one-time ticket for `PUT /uploads/{ticket}`, written by Next.js.

    `mintUploadTicket` in `src/lib/media/upload-ticket.ts`, the writer behind
    `POST /api/v1/media` `{upload}` too. Answers `{ticketId, details?}`,
    `details` being what the ticket keeps for the video; the caller builds the
    address from this service's own origin. A full media storage
    (or *size* that would overfill it) raises `InternalRefusal`
    (`storage_limit_reached`).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/upload-ticket"
    payload: dict[str, Any] = {"actorId": actor_id, "postIds": list(post_ids)}
    if size:
        payload["size"] = size
    if details:
        payload["details"] = details
    return _call(url, payload, timeout=10)


def check_media_storage(workspace_id: str, *, actor_id: str, size: int) -> None:
    """Whether *size* more bytes fit in the media storage of the workspace's owner.

    `checkMediaStorage` (`src/lib/media/storage-limit.ts`) behind the internal
    `storage-check` route, the check every door runs before it stores a file.
    Returns quietly when the file fits; raises `InternalRefusal` with the
    `storage_limit_reached` payload (`userMessage`, `upgradeUrl`) when not.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/storage-check"
    _call(url, {"actorId": actor_id, "size": size}, timeout=10)


def account_posting(workspace_id: str, *, actor_id: str, account_id: str, posting: Any) -> dict[str, Any]:
    """One account's posting rules (`posting` on the account) through Next.js.

    `updateAccountPosting` (`src/lib/posts/posting-settings-store.ts`), the
    write the web and PATCH /api/v1/accounts/{id} share. Returns
    ``{accountId, platform, posting}``; a refused value raises `InternalRefusal`
    (`invalid_posting_settings`, `role_forbidden`, `account_not_found`).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/account-posting"
    return _call(url, {"actorId": actor_id, "accountId": account_id, "posting": posting})


def recurrence(workspace_id: str, *, actor_id: str, op: str, post_id: str | None = None, **fields: Any) -> dict[str, Any]:
    """Recurring posts and the evergreen queue through Next.js.

    `src/lib/posts/recurrence/store.ts` behind the internal `recurrence` route,
    the store the web and `/api/v1/posts/{id}/recurrence` share. *op* is
    ``set`` (with ``repeat`` / ``evergreen`` / ``evergreenPerWeek`` /
    ``variants``), ``pause``, ``resume``, ``stop`` or ``list``. Returns
    ``{recurrence}`` or ``{recurrences}``; a refusal raises `InternalRefusal`
    (``recurring_requires_upgrade`` with ``upgradeUrl``, ``invalid_recurrence``,
    ``repeat_needs_scheduled_post``, ``recurrence_unsupported_platform``, …).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/recurrence"
    body: dict[str, Any] = {"actorId": actor_id, "op": op, **fields}
    if post_id:
        body["postId"] = post_id
    return _call(url, body)


def ideas(workspace_id: str, *, actor_id: str, op: str, **fields: Any) -> dict[str, Any]:
    """Ideas (notes for a post with no account yet) through Next.js.

    `src/lib/ideas/ideas.ts` behind the internal `ideas` route, the engine the
    Ideas tab on Posts shares. *op* is ``list``, ``create`` (with
    ``notes``, ``links``, ``mediaUrls``, ``source``), ``get`` / ``delete``
    (``ideaId``), ``update`` (``ideaId`` and any of ``title``, ``notes``,
    ``links``, ``mediaUrls``), ``convert`` (with
    ``ideaId``, ``postIds``) or ``from_posts`` (``postIds``: drafts moved to
    ideas, `src/lib/ideas/from-posts.ts`). Returns ``{ideas}``, ``{idea}``, ``{deleted}`` or
    ``{moved, notMoved, movedCount, notMovedCount}``; a refusal
    raises `InternalRefusal` (``invalid_idea``, ``idea_not_found``, ...).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/ideas"
    return _call(url, {"actorId": actor_id, "op": op, **fields})


def manage_routine(
    workspace_id: str,
    *,
    actor_id: str,
    op: str,
    routine_id: str | None = None,
    fields: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Autopilot routines through Next.js (MCP `manage_routine`).

    `src/lib/routines/routines.ts` behind the internal `routines` route, the
    engine the Autopilot page uses. *op* is ``list``, ``get``, ``create``,
    ``update``, ``pause``, ``resume``, ``delete`` or ``run_now``; *fields* are
    the engine's camelCase routine fields. A Claude routine token in
    ``fields.trigger.token`` is sealed there and never answered back. A refusal
    raises `InternalRefusal` (``invalid_routine``, ``routine_limit_reached``
    with ``upgradeUrl``, ``trigger_requires_upgrade``, ``routine_not_found``, …).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/routines"
    body: dict[str, Any] = {"actorId": actor_id, "op": op}
    if routine_id:
        body["routineId"] = routine_id
    if fields:
        body["fields"] = fields
    return _call(url, body)


def ingest_media(workspace_id: str, source_url: str, *, actor_id: str, reuse_only: bool = False) -> dict[str, Any]:
    """Fetch a public URL into the workspace's media library through Next.js.

    `ingestUrl` (`src/lib/media/ingest-url.ts`), the store behind
    `POST /api/v1/media` too. Returns ``{mediaId, url, type, mimeType, size,
    durationSeconds}``, or ``{failure: {code, status?, size?, maxSize?}}`` for a
    link that did not become a file. A link the workspace stored in the last
    24 hours answers with that file and ``reused: true``; with *reuse_only*
    nothing is fetched and a link without one answers ``{reuseMiss: true}``.
    75s: the route's own fetch gives up at 60.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/media-ingest"
    body: dict[str, Any] = {"actorId": actor_id, "url": source_url}
    if reuse_only:
        body["reuseOnly"] = True
    return _call(url, body, timeout=75)


def engagement_history(
    workspace_id: str,
    *,
    actor_id: str,
    days: int | None,
    post_id: str | None = None,
) -> dict[str, Any]:
    """`get_performance`'s per-post history (`post_id`), read by Next.js.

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


def version_comparison(workspace_id: str, *, actor_id: str, campaign_id: str) -> dict[str, Any]:
    """`get_performance(campaign_id=...)`: one post's versions compared, by Next.js.

    The engagement-history route with `campaignId`: `compareVersions` in
    `src/lib/metrics/version-comparison.ts`, which the post page and
    `GET /api/v1/analytics/performance?campaignId=` use. Answers
    `{workspaceId, campaignId, versions}`; an id with no post in the workspace
    raises `InternalRefusal` (`post_not_found`).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/engagement-history"
    return _call(url, {"actorId": actor_id, "campaignId": campaign_id}, timeout=30)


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
    `platform`, `campaignId`, `dateFrom`, `dateTo`, `groupByDay`, `attention`.
    Answers `{posts, totalCount, query?}`, `{calendar, dateRange, totalPosts}`
    or, with `attention`, `{attentionCounts, failed, willFail, xTooLong,
    firstCommentSkipped, pendingApproval, drafts, upcoming}` (`limit` rows each, `agentAttention`); media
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


def _comments_post(post_id: str, account_id: str | None) -> dict[str, str]:
    """The post a comments call names: an Antwork post id, or with `account_id`
    the account's own post by the id fetch_platform_posts gave it (#3367)."""
    if account_id:
        return {"accountId": account_id, "platformPostId": post_id}
    return {"postId": post_id}


def post_comments(
    workspace_id: str, *, actor_id: str, post_id: str, limit: int = 20, account_id: str | None = None
) -> dict[str, Any]:
    """MCP `get_post(include_comments=True)`: a published post's comments, live from the network.

    `listPostComments` in `src/lib/comments/service.ts`: `{comments,
    nextCursor, reply, platform, accountId}`. A post with nothing to read
    raises `InternalRefusal` with its code (`not_published`, `not_own_post`,
    `account_not_found`, `comments_unsupported`, `reconnect_for_comments`, `platform_error`, ...).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/post-comments"
    return _call(url, {"actorId": actor_id, **_comments_post(post_id, account_id), "limit": limit}, timeout=40)


def reply_comment(
    workspace_id: str,
    *,
    actor_id: str,
    post_id: str,
    comment_id: str | None,
    text: str,
    account_id: str | None = None,
    youtube_consent: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """MCP `reply_to_comment`: post a reply on the network as the post's account.

    `replyToPostComment` in `src/lib/comments/service.ts`: `{postId,
    platform, comment}`. A refusal raises `InternalRefusal` with its code
    (`invalid_text`, `not_own_post`, `account_not_found`, `comments_unsupported`, `reconnect_for_comments`,
    `youtube_consent_needed`, ...). *youtube_consent*: the user's yes to this
    YouTube reply, ``{userConsented: true, client}``.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/reply-comment"
    payload: dict[str, Any] = {"actorId": actor_id, **_comments_post(post_id, account_id), "text": text}
    if comment_id:
        payload["commentId"] = comment_id
    if youtube_consent:
        payload["youtubeConsent"] = youtube_consent
    return _call(url, payload, timeout=40)


def account_profile(
    workspace_id: str,
    *,
    actor_id: str,
    account_id: str,
    change: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """MCP `update_profile`: read a connected account's profile, or change it.

    `readAccountProfile` / `updateAccountProfile` in
    `src/lib/profiles/account-profile.ts` behind the internal `account-profile`
    route. *change* holds the engine's camelCase fields (`displayName`, `bio`,
    `website`, `avatarUrl`, `bannerUrl`); without it the profile is read. A
    refusal raises `InternalRefusal` (`profile_field_unsupported`,
    `profile_unsupported`, `approval_required`, `reconnect_for_profile`, ...).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/account-profile"
    payload: dict[str, Any] = {"actorId": actor_id, "accountId": account_id}
    if change:
        payload["change"] = change
    return _call(url, payload, timeout=60)


def hide_comment(
    workspace_id: str, *, actor_id: str, post_id: str, comment_id: str, hidden: bool
) -> dict[str, Any]:
    """MCP `reply_to_comment(hide=...)`: hide or unhide a comment on the network.

    `setPostCommentHidden` in `src/lib/comments/service.ts`: `{postId,
    platform, commentId, hidden}`. A refusal raises `InternalRefusal` with its
    code (`comments_unsupported`, `reconnect_for_comments`, `platform_error`, ...).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/hide-comment"
    return _call(
        url,
        {"actorId": actor_id, "postId": post_id, "commentId": comment_id, "hidden": hidden},
        timeout=30,
    )


def report_issue(
    user_id: str,
    *,
    what_happened: str,
    expected: str | None,
    tool_name: str | None,
    post_id: str | None,
    workspace_id: str | None,
    client_name: str | None,
    client_surface: str | None,
    trail: list[dict[str, Any]],
) -> dict[str, Any]:
    """MCP `report_issue`: record an AI client's defect report, file it in the
    private tracker and email Iker.

    `reportIssue` in `src/lib/issue-reports.ts`: `{ok, reference, emailed,
    groupKey, filed, message}`. A report with no description raises
    `InternalRefusal` (`invalid_arguments`).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/user/{user_id}/issue-report"
    payload: dict[str, Any] = {"whatHappened": what_happened, "trail": trail}
    for key, value in (
        ("agentRevision", os.environ.get("COMMIT_SHA")),
        ("expected", expected),
        ("toolName", tool_name),
        ("postId", post_id),
        ("workspaceId", workspace_id),
        ("clientName", client_name),
        ("clientSurface", client_surface),
    ):
        if value:
            payload[key] = value
    return _call(url, payload, timeout=20)


def list_workspaces(user_id: str) -> dict[str, Any]:
    """MCP `list_workspaces`' reads, by Next.js, in one call.

    `listWorkspacesForAgent` in `src/lib/workspaces/agent-workspace-reads.ts`:
    `{workspaces, defaultWorkspaceId, account}`, the member workspaces in
    `get_user_workspaces`' shape, the persisted default, and the account block
    (profile and quota).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/user/{user_id}/workspaces"
    return _call(url, {}, timeout=20)


def set_default_workspace(
    user_id: str, workspace_id: str | None, *, only_if_unset: bool = False
) -> dict[str, Any]:
    """Point the account's default workspace at *workspace_id*, or clear it (None).

    `setDefaultWorkspace` in `src/lib/workspaces/default-workspace.ts`, the one
    writer of `users/<uid>.defaultWorkspaceId` and `defaultWorkspaceSwitchedAt`.
    *only_if_unset* is the auto-promotion: an existing default is left alone.
    Answers `{cleared: true}` or `{cleared: false, changed, workspaceId, name?}`;
    a workspace the user is not in is an `InternalRefusal` `workspace_not_found`.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/user/{user_id}/default-workspace"
    return _call(url, {"workspaceId": workspace_id, "onlyIfUnset": only_if_unset}, timeout=10)


def connect_urls(workspace_id: str, *, actor_id: str, client_name: str | None = None) -> dict[str, Any]:
    """MCP `get_connection_urls`' links, built by Next.js.

    `buildConnectLinks` in `src/lib/connections/connect-links.ts`, the builder
    `GET /api/v1/workspaces/{id}/connect-urls` answers from: `{urls,
    alreadyConnected, notConnected, comingSoon, requirements, expiresAt,
    accounts}`, the links signed for *actor_id*, the accounts unsigned.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/connect-urls"
    body: dict[str, Any] = {"actorId": actor_id}
    if client_name:
        # Shown on the step after the platform's login ("go back to Claude").
        body["clientName"] = client_name
    return _call(url, body, timeout=20)


def second_network_offer(workspace_id: str, *, actor_id: str, post_ids: list[str]) -> dict[str, Any]:
    """The second-network offer after a first publish (#3626), decided by Next.js.

    `secondNetworkOffer` in `src/lib/posts/second-network-offer.ts`, behind the
    `second-network-offer` flag read for *actor_id*: `{offer, variant}`, where
    `offer` is null or `{kind: "connect" | "draft", publishedPlatform, variant}`
    plus, for a draft, `accountId`, `platform`, `accountName`, `sourcePostId`.
    The route captures `second_network_offer_shown` when it answers an offer.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/second-network-offer"
    return _call(url, {"actorId": actor_id, "postIds": post_ids}, timeout=10)


def social_accounts(workspace_id: str, *, actor_id: str) -> dict[str, Any]:
    """MCP `list_social_accounts`' reads, by Next.js: `{accounts, followers}`.

    `accounts` is `get_workspace_social_accounts`' shape with stored avatar
    URLs; `followers` maps account id to its follower summary.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/social-accounts"
    return _call(url, {"actorId": actor_id}, timeout=20)


def performance_table(
    workspace_id: str,
    *,
    actor_id: str,
    days: int,
    limit: int,
    platform: str | None = None,
    account_id: str | None = None,
    report: bool = False,
    sheet: bool = False,
    series: bool = False,
    refresh: bool = False,
) -> dict[str, Any]:
    """MCP `get_performance`'s table, built by Next.js (`performanceTable`).

    `{schema, rows, rowCount, platformTotals, window}`, or for a window with no
    measured posts `{..., platformTotals: [], message, empty: true}`. With
    *report*, also `daily` and `followers` (the engagement-history tables) and
    `findings` (`src/lib/metrics/performance-findings.ts`). With *sheet*,
    `format: "table"`: the compact rows for a dashboard (`performanceSheet`).
    With *report* and *series*, `format: "series"`: `daily` and `followers` as
    columns (`src/lib/metrics/performance-series.ts`).
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/performance-table"
    body: dict[str, Any] = {"actorId": actor_id, "days": days, "limit": limit}
    if platform:
        body["platform"] = platform
    if account_id:
        body["accountId"] = account_id
    if sheet:
        body["format"] = "table"
    elif report:
        body["report"] = True
        if series:
            body["format"] = "series"
    if refresh:
        # The accounts in view are re-read from their networks first (up to 15s).
        body["refresh"] = True
    return _call(url, body, timeout=(45 if report else 30) + (20 if refresh else 0))


def post_context(workspace_id: str, *, actor_id: str, **selection: Any) -> dict[str, Any]:
    """MCP `get_post_context`'s reads, by Next.js, in one call (`postContext`).

    *selection* is `platform` / `accountId`, or `accountIds`. Answers
    `{result}`: the bundle, or the error the tool returns as it is.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/post-context"
    return _call(url, _with_routine({"actorId": actor_id, **selection}), timeout=25)


def mcp_events(user_id: str, op: str, params: dict[str, Any]) -> dict[str, Any]:
    """MCP Events for ChatGPT (`events/list|subscribe|unsubscribe`), answered by Next.js.

    `src/lib/routines/mcp-events.ts` via `/api/internal/user/{id}/mcp-events`.
    Returns `{"result": …}` or `{"rpcError": {"code", "message"}}`; the
    subscribe call may wait on the callback's verification, hence the timeout.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/user/{user_id}/mcp-events"
    return _call(url, {"op": op, "params": params}, timeout=25)
