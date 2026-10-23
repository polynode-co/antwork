"""MCP server exposing Antwork workspace tools and resources.

Runs as a Streamable HTTP transport mounted on the FastAPI app at /mcp.
Authenticates via OAuth Bearer token. The token is user-scoped — a single
token grants access to all workspaces the user belongs to.

If the user has one workspace, it's auto-selected. If multiple, the resolution
ladder in `_resolve_wid` handles it. Every workspace-scoped result carries a
compact freshness stamp (`_stamp_connections`); the full workspace and account
lists come from list_workspaces / list_social_accounts.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any
from urllib.parse import unquote, urlparse

import httpx
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import Icon, ToolAnnotations
from pydantic import BaseModel, WithJsonSchema

from app import analytics
from app.analytics import errors, events, mcp_sdk
from app.config import AGENT_PUBLIC_URL
from app.firestore.account_metrics import (
    get_follower_summaries,
    get_workspace_follower_history,
)
from app.firestore.posts import (
    UNMEASURED_RETRY_PLATFORMS,
    append_media_to_post,
    attach_media_to_post,
    create_draft_post,
    delete_media_item,
    find_media_reuse_on_account,
    find_posts_using_media,
    get_media_by_id,
    get_media_durations_by_url,
    get_media_types_by_url,
    get_post_by_id,
    get_post_metrics_history,
    get_published_posts_for_account,
    get_workspace_media,
    get_workspace_posts,
    register_media_record,
    update_post,
    workspace_has_posts,
)
from app.firestore.social_accounts import (
    get_workspace_social_accounts,
    workspace_has_active_social_account,
)
from app.firestore.workspace import (
    forget_workspace,
    get_connections_modified_at,
    get_workspace,
    get_workspace_daily_metrics,
)
from app.firestore.workspace import (
    update_workspace as _update_workspace,
)
from app.mcp import (
    best_times,
    drafting_performance,
    linkedin_mentions,
    nextjs_client,
    pinterest_boards,
    platform_rules,
    post_defaults,
)
from app.mcp import platform_options as platform_settings
from app.mcp.auth import require_scope
from app.mcp.context import (
    cache_pending_payment_accounts,
    cache_social_accounts,
    get_client_name,
    get_default_workspace_switched_at,
    get_user_default_workspace_id,
    get_user_id,
    get_user_workspaces,
    peek_pending_payment_accounts,
    peek_social_accounts,
    resolve_workspace_id,
)
from app.mcp.hashtags import dispatch_text, fold_for_platform
from app.mcp.rate_limit import url_fetch_limiter
from app.mcp.weighted_count import weighted_length
from app.storage.firebase_storage import (
    UrlUploadFailure,
    ensure_firebase_token,
    fetch_and_upload_from_url,
    probe_video_duration_seconds,
    upload_from_url,
    upload_size_cap_for_mime,
)
from app.uploads.tickets import MAX_TICKET_POSTS, UPLOAD_TICKET_TTL, mint_upload_ticket

logger = logging.getLogger(__name__)

# Both re-exported from platform_rules, which derives them from the shared
# rules file. They used to be hand-copied dicts here with a "keep in sync"
# comment pointing at the TypeScript.
VALID_PLATFORMS = platform_rules.VALID_PLATFORMS
PLATFORM_CHAR_LIMITS = platform_rules.PLATFORM_CHAR_LIMITS


def _char_limit_sentence() -> str:
    """The per-platform character limits, for the instructions block below.

    Derived rather than typed. The dicts above were de-duplicated from the
    TypeScript already, but the prose the model actually reads was left behind
    and drifted: it said TikTok 4000 against a real cap of 2200, so the model
    was being told to write posts the publisher then refuses. This is the same
    failure `automation-pages.ts` records — "a hardcoded table is how TikTok's
    limit was published as 4000 for months when the real cap is 2200" — and it
    was still live here.

    Ascending by limit, then by name so a tie (Instagram and TikTok both 2200)
    orders the same way on every boot and the string is stable in diffs.
    """
    names = {p: r["displayName"] for p, r in platform_rules.PLATFORM_MEDIA_RULES.items()}
    ordered = sorted(PLATFORM_CHAR_LIMITS.items(), key=lambda kv: (kv[1], kv[0]))
    return ", ".join(f"{names.get(p, p)} {limit}" for p, limit in ordered)

VALID_STATUSES = {"draft", "scheduled"}

# The states in which an account genuinely cannot publish.
#
# NOT the complement of "healthy". `expiring_soon` means the token still works
# and will need attention later — worth telling the user, not a reason to refuse
# a post. Both gates below used to test for exactly "healthy", which refused a
# real LinkedIn post on 2026-08-31 with 24.7 days left on the token, and dropped
# expiring accounts out of the voice context that drafts are built from.
#
# Mirrors `tokenCanPublish` in src/lib/socials/account-attention.ts. The two are
# small enough to state twice; the alternative is another generated file.
_CANNOT_PUBLISH = {"expired", "needs_reconnection"}


def _token_can_publish(health: str | None) -> bool:
    """True unless the token is actually broken. Absent means healthy."""
    return (health or "healthy") not in _CANNOT_PUBLISH


def _has_explicit_youtube_title(post: dict) -> bool:
    """Does this post carry a title of its own for its bound account?

    Read off `platformMetadata[accountId].title`, which is where the composer
    and the publisher both keep it. Used only to silence the derived-title
    notice: while a post has no title the notice is true and useful, and once
    it has one the notice is a wrong prediction.
    """
    account_id = post.get("accountId")
    metadata = post.get("platformMetadata")
    if not account_id or not isinstance(metadata, dict):
        return False
    entry = metadata.get(account_id)
    if not isinstance(entry, dict):
        return False
    title = entry.get("title")
    return isinstance(title, str) and bool(title.strip())


def _char_limit_info(platform: str, text: str | None) -> dict[str, Any]:
    """Build the character-count / limit block for a draft tool result.

    Returns `{characterCount, characterLimit, charactersRemaining}` and, when
    the text exceeds the platform's limit, an `overLimit: True` flag plus a
    `characterLimitWarning` string the model should act on (trim before
    publishing). Empty for unknown platforms.
    """
    limit = PLATFORM_CHAR_LIMITS.get(platform)
    # Weighted for X (URLs 23, emoji and CJK 2), plain code points elsewhere.
    count = weighted_length(platform, text)
    if not limit:
        return {"characterCount": count}
    info: dict[str, Any] = {
        "characterCount": count,
        "characterLimit": limit,
        "charactersRemaining": limit - count,
    }
    if count > limit:
        info["overLimit"] = True
        info["characterLimitWarning"] = (
            f"This text is {count} characters — {count - limit} over {platform}'s "
            f"{limit}-character limit. Trim it before publishing or scheduling; "
            f"{platform} will reject it as-is."
        )
    return info


def _post_media_urls(post: dict) -> list[str]:
    """Media URLs bound to a post, from either shape Firestore hands back.

    `get_post_by_id` returns the raw doc (media under `content.mediaUrls`);
    the enriched list reads hoist it to the top level.
    """
    urls = post.get("mediaUrls")
    if not isinstance(urls, list):
        urls = ((post.get("content") or {}).get("mediaUrls")) or []
    return [u for u in urls if isinstance(u, str) and u]


def _normalize_hashtags(hashtags: list[str] | str | None) -> list[str] | None:
    """Accept the two shapes models actually send, return the one we store.

    The schema asks for a list. On 2026-08-31 a prd `create_post` arrived with
    `hashtags='alpha,beta,gamma,delta'` and pydantic
    refused the whole call — the draft was lost over punctuation, and the tool
    had every hashtag it needed sitting in the string.

    Splitting on commas and whitespace covers what a model produces when it
    flattens a list. Leading `#` is stripped because the field is documented
    without it and both shapes turn up.

    Deliberately NOT extended to the other near-miss shapes. A `create_post`
    that sends `accountId` for `account_id` is also refused by pydantic, and
    that one stays refused: making a required field optional so a misspelling
    can reach the body would cost every correct call the schema's own
    instruction, to save a call the model reliably retries.
    """
    if hashtags is None:
        return None
    raw = re.split(r"[,\s]+", hashtags) if isinstance(hashtags, str) else hashtags
    return [tag.lstrip("#").strip() for tag in raw if isinstance(tag, str) and tag.strip()]


async def _measure_video_duration(url: str, mime_type: str | None) -> float | None:
    """Video length to store alongside a fresh upload, or None if unmeasurable.

    Runs once per video upload rather than once per publish, so the guards can
    check a platform's duration cap from the media doc alone. Video only: it
    downloads the object to run ffprobe on it, which is not a cost worth paying
    for an image.

    Never raises. Every failure — no ffprobe, an unreadable blob, a container
    ffprobe does not know — is an unmeasured video, which the publish guards
    treat as "do not block" and the web app's publisher still catches from the
    bytes.
    """
    if not url or not (mime_type or "").lower().startswith("video/"):
        return None
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(probe_video_duration_seconds, url), timeout=60
        )
    except (asyncio.TimeoutError, Exception):
        # error-reporting: log-only — an unmeasured video is a supported state.
        logger.warning("[MCP] video duration probe failed for %s; length unknown", url)
        return None


def _publish_blockers(post: dict) -> dict | None:
    """Platform rules that must hold before a post is dispatched. None = OK.

    Same set the web app enforces before it will publish or schedule: text
    present, required media present and of the right kind, no attachment the
    platform can't render. Returns the first failure as a ready-to-return
    error payload.

    Media is classified from the URL extension, with the library's recorded
    type as a fallback for URLs that carry no usable one. That lookup is a
    Firestore read, so it only runs when the extension told us nothing —
    which, for anything uploaded through Antwork, is never.

    Video length gets its own lookup, and unlike the type fallback it cannot be
    read off the URL at all. It runs only when the target platform has a cap we
    enforce AND the post actually has a video, so a LinkedIn text post costs
    nothing. A video with no recorded length is not refused here — the web
    app's publisher still measures it from the bytes.
    """
    platform = post.get("platform") or ""
    text = post.get("text") or (post.get("content") or {}).get("text")
    text_problem = platform_rules.check_text_for_publish(platform, text)
    if text_problem:
        edit_url = _post_edit_url(post.get("workspaceId"), post.get("id"))
        if edit_url:
            text_problem["editUrl"] = edit_url
        return text_problem

    urls = _post_media_urls(post)
    known_types: dict[str, str] = {}
    unclassifiable = [u for u in urls if platform_rules.detect_media_type(u) is None]
    if unclassifiable:
        known_types = get_media_types_by_url(post.get("workspaceId") or "", unclassifiable)

    durations: dict[str, float] = {}
    if urls and (platform_rules.PLATFORM_MEDIA_RULES.get(platform.lower()) or {}).get(
        "maxVideoSeconds"
    ):
        video_urls = [
            u for u in urls if platform_rules.classify_media(u, known_types) == "video"
        ]
        if video_urls:
            durations = get_media_durations_by_url(post.get("workspaceId") or "", video_urls)

    media_problem = platform_rules.check_media_for_publish(
        platform, urls, known_types, durations
    )
    if media_problem:
        # Each blocker names the page that fixes it: the post open in the
        # composer, with the panel for that problem already open.
        focus = "media" if media_problem.get("error") != "video_too_long" else None
        link = _post_edit_url(post.get("workspaceId"), post.get("id"), focus)
        if link:
            media_problem["mediaUrl" if focus else "editUrl"] = link
        return media_problem

    settings_problem = platform_rules.check_platform_settings_for_publish(
        platform, post, _post_edit_url(post.get("workspaceId"), post.get("id"), "settings")
    )
    return settings_problem


# The panels the composer opens from a deep link (`?focus=`). Keep in step with
# the compose page, which reads the same values.
_COMPOSE_FOCUS = ("media", "settings", "schedule", "publish")


def _post_edit_url(wid: str | None, post_id: str | None, focus: str | None = None) -> str | None:
    """The post open in the web composer, or None without both ids.

    `focus` opens one panel on arrival: `media` (the media picker), `settings`
    (the per-platform options), `schedule` (the date picker) or `publish` (Post
    now selected, one click from sending). Opening a link never sends anything. Signed-out
    visitors go through `/login`, which returns them here.
    """
    if not wid or not post_id:
        return None
    from app.config import NEXTJS_PUBLIC_URL

    base = NEXTJS_PUBLIC_URL.rstrip("/")
    url = f"{base}/workspace/{wid}/compose?postId={post_id}"
    if focus in _COMPOSE_FOCUS:
        url += f"&focus={focus}"
    return url


def _post_links(wid: str | None, post_id: str | None) -> dict[str, str]:
    """`editUrl`, `mediaUrl` and `settingsUrl` for one post, for every post result.

    The web composer is where a person adds a file, picks a TikTok audience or
    a Pinterest board, from any client.
    """
    links = {
        "editUrl": _post_edit_url(wid, post_id),
        "mediaUrl": _post_edit_url(wid, post_id, "media"),
        "settingsUrl": _post_edit_url(wid, post_id, "settings"),
    }
    return {k: v for k, v in links.items() if v}


def _draft_links(wid: str | None, post_id: str | None) -> dict[str, str]:
    """`publishUrl` and `scheduleUrl` for a fresh draft: its two next steps.

    Hosts that turn result links into buttons (ChatGPT does, beside "Open draft")
    can offer "Publish now" and "Schedule" without an app. Both land on the
    composer with that choice made and wait for the click there: a link must
    never send, because link previews and prefetchers open links too.
    """
    links = {
        "publishUrl": _post_edit_url(wid, post_id, "publish"),
        "scheduleUrl": _post_edit_url(wid, post_id, "schedule"),
    }
    return {k: v for k, v in links.items() if v}


def _workspace_page_url(wid: str, page: str) -> str:
    """A page of the workspace in the web app, e.g. `calendar` or `media`."""
    from app.config import NEXTJS_PUBLIC_URL

    return f"{NEXTJS_PUBLIC_URL.rstrip('/')}/workspace/{wid}/{page}"


NO_WORKSPACE_MSG = (
    "Multiple workspaces — pass `workspace_id` (the user's preferred one, "
    "or pick from the `workspaces` list in this response). After this one "
    "retry the workspace will be auto-set as default and follow-up tool "
    "calls won't need workspace_id again."
)

# Reaching this means the user authenticated through OAuth, so an account
# always exists — the old copy ("No Antwork account found… Sign up") told a
# user who had signed up seconds earlier to go sign up again. Zero workspaces
# is the only thing this state actually proves.
NO_WORKSPACE_YET_MSG = (
    "This account has no workspace yet. A workspace holds the connected social "
    "accounts and posts. Create one with `create_workspace`, or finish setup at "
    "https://antwork.io."
)


async def _resolve_wid(workspace_id: str | None) -> str | dict:
    """Resolve workspace ID. Returns the ID string or an error dict."""
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        workspaces = await get_user_workspaces()
        if not workspaces:
            return {"error": NO_WORKSPACE_YET_MSG}
        if workspace_id:
            return {"error": "Workspace not found or access denied."}
        # Embed the workspace list directly in the error so the model can
        # retry without an extra list_workspaces round trip.
        return {
            "error": NO_WORKSPACE_MSG,
            "workspaces": [{"id": w["id"], "name": w["name"]} for w in workspaces],
        }
    return wid


async def _stamp_connections(
    payload: dict, wid: str, *, full: bool = False, has_active_account: bool | None = None
) -> dict[str, Any]:
    """Annotate a workspace-scoped result with the workspace's freshness stamps.

    The rule, in one place (the server instructions state it in one line):

      - EVERY workspace-scoped result carries the compact stamp:
        `connectionsModifiedAt` (bumped on connect / disconnect) and
        `activeWorkspace: {id, name, switchedAt}` (`switchedAt` bumps whenever
        the account-wide default workspace changes, from any client). Plus,
        only when they apply, `recentWorkspaceSwitch` (a switch in the last
        two minutes), `workspaceSetup` (nothing connected, so nothing can
        publish) and the accounts waiting on payment.
      - The full lists, `workspaceAccounts` and `workspaceHeader`, ride only
        on the tools whose job is the workspace itself (`full=True`:
        list_workspaces, set_default_workspace). list_social_accounts returns
        its own richer `accounts`.

    The server is stateless (no MCP session id survives across Cloud Run
    instances), so "send the list only when it changed" cannot be computed
    here. The stamps are what let the model compute it: a stamp that moved
    past the value it last saw means its account list is stale, and
    `list_social_accounts` refreshes it. Until 2026-10-16 both lists rode on
    every result, which made a typical create_post / get_post / list_posts
    result carry the whole workspace twice.
    """
    try:
        connections_ts, switch_ts, pending_payment = await asyncio.gather(
            asyncio.to_thread(get_connections_modified_at, wid),
            get_default_workspace_switched_at(),
            # Concurrent with the stamps so it adds no latency. Never raises.
            _pending_payment_accounts(wid),
        )
        # gather() runs it as a Task with a copied context, so the memo it
        # wrote is invisible here. Record it in this request's context.
        cache_pending_payment_accounts(wid, pending_payment)
    except Exception as e:
        # error-reporting: log-only — the stamps are a staleness hint for the
        # LLM. Without them it re-reads instead of trusting its cache.
        logger.warning("[MCP _stamp_connections] read failed: %s", e)
        return payload

    if connections_ts is not None:
        payload["connectionsModifiedAt"] = connections_ts

    # Resolved from the per-request memoized workspace list, so the name costs
    # no extra Firestore read.
    workspace_name = ""
    ws_list: list[dict[str, Any]] = []
    try:
        ws_list = await get_user_workspaces()
        for w in ws_list:
            if w.get("id") == wid:
                workspace_name = w.get("name", "") or ""
                break
    except Exception as e:
        # error-reporting: log-only — the name is cosmetic; the id still
        # identifies the workspace everywhere it matters.
        logger.warning("[MCP _stamp_connections] workspace name read failed: %s", e)

    if full:
        # Named `workspaceHeader` for the MCP-App header it first fed; the
        # name stays because clients that cached the shape still read it.
        try:
            default_wid = await get_user_default_workspace_id()
            payload["workspaceHeader"] = {
                "workspaces": [
                    {
                        "id": w["id"],
                        "name": w.get("name", "") or "",
                        "isDefault": default_wid is not None and w["id"] == default_wid,
                    }
                    for w in ws_list
                ],
                "defaultWorkspaceId": default_wid,
            }
        except Exception as e:
            # error-reporting: log-only — list_workspaces carries the same data.
            logger.warning("[MCP _stamp_connections] header payload failed: %s", e)

    # Whether anything can publish. The full stamp needs the rows anyway; the
    # compact one reuses this request's list when loaded, else asks a
    # one-document existence query.
    # `has_active_account`: the caller already resolved an active account
    # (get_post_context), so the compact stamp pays no account read for it.
    cached_accounts = peek_social_accounts(wid)
    has_active: bool | None = has_active_account
    try:
        if full and cached_accounts is None:
            cached_accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
        if has_active is None:
            if cached_accounts is not None:
                has_active = any(a.get("isActive", True) for a in cached_accounts)
            else:
                has_active = await asyncio.to_thread(workspace_has_active_social_account, wid)
    except Exception as e:
        # error-reporting: log-only — without it the result simply carries no
        # setup note and no list; list_social_accounts answers either.
        logger.warning("[MCP _stamp_connections] account read failed: %s", e)

    if full and cached_accounts is not None:
        payload["workspaceAccounts"] = [
            {
                "id": a.get("id"),
                "platform": a.get("platform"),
                "accountName": a.get("accountName") or a.get("name") or "",
                "isActive": a.get("isActive", True),
            }
            for a in cached_accounts
        ]

    # Accounts waiting on payment ride alongside, never inside the account
    # list: that reads as "accounts you can post to", and these cannot post.
    # One message and one link for all of them, not one per row.
    if pending_payment and "pendingPaymentAccounts" not in payload:
        payload["pendingPaymentAccounts"] = pending_payment
        payload["pendingPaymentMessage"] = PENDING_PAYMENT_MESSAGE
        payload.setdefault("resumeCheckoutUrl", _build_resume_checkout_url(wid))

    if has_active is False:
        # Nothing to post to. A signup that connects the AI first and never
        # opens the app sees no step for this anywhere, so the chat says it.
        payload["workspaceSetup"] = {
            "hasSocialAccounts": False,
            "note": (
                "No social account is connected to this workspace, so nothing "
                "can be published yet. get_connection_urls returns the links "
                "to connect one."
            ),
        }

    active: dict[str, Any] = {"id": wid}
    if workspace_name:
        active["name"] = workspace_name
    if switch_ts is not None:
        active["switchedAt"] = switch_ts
        # 120s covers the "user switched, then asked something" interleave
        # without repeating a stale notice on every later call.
        delta = int(time.time()) - switch_ts
        if 0 <= delta < 120:
            label = workspace_name or wid
            payload["recentWorkspaceSwitch"] = (
                f"The active workspace became '{label}' {delta}s ago. Data read "
                "from the previous workspace no longer applies."
            )
    payload["activeWorkspace"] = active
    return payload


# ChatGPT flags imperative tool output as a "Suspicious Instruction".
FIRST_DRAFT_NEXT_STEP = (
    "This workspace has no posts yet. Its connected accounts are ready for a "
    "first draft: get_post_context returns an account's recent posts as its "
    "voice, and create_post saves a draft without publishing it."
)

# The step before the first draft. A sign-up without a social account can connect an AI client
# and never ask it anything: the model
# saw an empty account list and nothing said what comes next. Facts only, for
# the same ChatGPT reason as above.
NO_ACCOUNTS_NEXT_STEP = (
    "This workspace has no connected social accounts yet; get_connection_urls "
    "returns a connect link for each platform."
)


async def _with_first_draft_hint(
    payload: dict[str, Any], wid: str, *, has_active_account: bool | None = None
) -> dict[str, Any]:
    """Add `nextStep: FIRST_DRAFT_NEXT_STEP` to a workspace with accounts and no posts,
    or `NO_ACCOUNTS_NEXT_STEP` to one with no active social account.

    Costs at most two Firestore reads and usually one. The account side is
    free whenever the caller already knows it (`has_active_account`), the
    stamp marked the workspace empty (`workspaceSetup`) or put
    `workspaceAccounts` on the payload. The posts side is a `.limit(1)`
    existence check, one read. Only when neither is known does it pay for both, and it
    asks about posts first there, because a workspace that has posts settles
    the answer in one read. (So a workspace with
    posts and every account disconnected gets no hint there; that is not worth
    a read on every call.)

    Best-effort: a failed read ships the payload without the hint. Never
    overwrites a `nextStep` the tool set itself, and skips error payloads.
    """
    if not isinstance(payload, dict) or payload.get("error") or "nextStep" in payload:
        return payload

    if has_active_account is None and "workspaceSetup" in payload:
        has_active_account = False
    if has_active_account is None and isinstance(payload.get("workspaceAccounts"), list):
        has_active_account = any(
            a.get("isActive", True) for a in payload["workspaceAccounts"]
        )
    if has_active_account is None:
        cached = peek_social_accounts(wid)
        if cached is not None:
            has_active_account = any(a.get("isActive", True) for a in cached)
    if has_active_account is False:
        payload["nextStep"] = NO_ACCOUNTS_NEXT_STEP
        return payload

    try:
        if await asyncio.to_thread(workspace_has_posts, wid):
            return payload
        if has_active_account is None and not await asyncio.to_thread(
            workspace_has_active_social_account, wid
        ):
            payload["nextStep"] = NO_ACCOUNTS_NEXT_STEP
            return payload
    except Exception as e:
        # error-reporting: log-only — an advisory hint. The tool's own answer
        # is complete without it.
        logger.warning("[MCP first-draft hint] read failed: %s", e)
        return payload

    payload["nextStep"] = FIRST_DRAFT_NEXT_STEP
    return payload


def _validate_platforms(platforms: list[str] | None) -> str | None:
    if not platforms:
        return None
    invalid = set(platforms) - VALID_PLATFORMS
    if invalid:
        return f"Invalid platforms: {invalid}. Valid: {sorted(VALID_PLATFORMS)}"
    return None


def _build_upgrade_url() -> str:
    """Where to send a user whose plan has run out.

    Built from NEXTJS_PUBLIC_URL rather than hardcoded, so dev refusals point at
    dev. Mirrors _build_reauth_url below, minus the minted token: pricing is
    public.
    """
    from app.config import NEXTJS_PUBLIC_URL

    base = NEXTJS_PUBLIC_URL.rstrip("/")
    return f"{base}/pricing?ref=mcp_quota"


def _build_reauth_url(
    wid: str,
    user_id: str,
    platform: str,
    account_id: str,
    mcp_token: str | None,
) -> str | None:
    """Per-account OAuth reauth URL, or None if the token can't be minted.

    Every platform's connect route honours `reauthenticate=true&accountId=…`,
    Threads included: its callback writes the fresh token onto that exact
    document (`resolveReauthTargetDoc`), so posts bound to it don't orphan.
    Threads used to be excluded here, which sent its users to the plain
    connect link instead.
    """
    from urllib.parse import urlencode

    from app.config import NEXTJS_PUBLIC_URL

    if not mcp_token or not platform or not account_id:
        return None
    base = NEXTJS_PUBLIC_URL.rstrip("/")
    qs = urlencode({
        "workspaceId": wid,
        "userId": user_id,
        "mcpToken": mcp_token,
        "reauthenticate": "true",
        "accountId": account_id,
    })
    # Through the handoff page, like get_connection_urls: on a phone it offers
    # the real browser before the platform's login.
    return f"{base}/connect/{platform}?{qs}"


def _build_resume_checkout_url(wid: str) -> str:
    """Where a user finishes paying for an account parked as `pending_payment`.

    The workspace's Connections page, which lists every account waiting on
    payment with its own "Finish setup" button. That button posts to
    `api/socials/[accountId]/resume-checkout` with the user's Firebase session,
    which an MCP link cannot carry, so the link opens the page rather than the
    checkout itself. No token: the page sits behind the user's normal sign-in.
    """
    from app.config import NEXTJS_PUBLIC_URL

    base = NEXTJS_PUBLIC_URL.rstrip("/")
    return f"{base}/workspace/{wid}/connections"


PENDING_PAYMENT_MESSAGE = (
    "Connected beyond the plan's free account allowance and waiting on payment. "
    "It cannot publish until checkout is finished. Share the resumeCheckoutUrl "
    "with the user."
)


async def _pending_payment_accounts(wid: str) -> list[dict[str, Any]]:
    """The workspace's accounts parked as `billingState: pending_payment`.

    These are `isActive: false`, so every active-only account list leaves them
    out and the user who just connected one is told nothing is there. The
    rows are bare; the stamp adds one `pendingPaymentMessage` and one
    `resumeCheckoutUrl` (the same page for every account) beside them.

    Memoized per request; best-effort, since it only ever adds to a result.
    """
    cached = peek_pending_payment_accounts(wid)
    if cached is not None:
        return cached
    from app.firestore import social_accounts as _social_accounts

    try:
        rows = await asyncio.to_thread(
            _social_accounts.get_workspace_pending_payment_accounts, wid
        )
    except Exception as e:
        # error-reporting: log-only — an addition to a result that is complete
        # without it; the user still sees the account on the web.
        logger.warning("[MCP pending-payment accounts] read failed: %s", e)
        return []
    pending = [
        {**row, "isActive": False, "billingState": "pending_payment"} for row in rows
    ]
    cache_pending_payment_accounts(wid, pending)
    return pending


async def _check_account_health(wid: str, account_id: str | None) -> list[dict]:
    """Pre-flight health check for a single-account post.

    Returns:
      - `[]` if the account is connected to the workspace and the token is healthy.
      - One issue dict otherwise:
          `{issue, accountId?, platform?, accountName?, accountHandle?,
            tokenHealthStatus?, reauthUrl?, message}`
        where `issue` is "needs_reconnect", "pending_payment" or
        "account_not_connected". The LLM surfaces `message` + `reauthUrl`
        (or `resumeCheckoutUrl`) to the user.

    Single-account model: every post binds to exactly one account via
    post.accountId. Callers extract that ID and pass it here; we don't peek
    at the post.
    """
    if not account_id:
        return [{
            "issue": "account_not_connected",
            "message": (
                "Post has no target account. Bind it to a connected account "
                "via update_post(account_id=…) before publishing."
            ),
        }]

    from app.firestore.social_accounts import get_social_account
    from app.mcp.connect_token import mint_connect_token

    account = await asyncio.to_thread(get_social_account, account_id)
    if (
        account
        and account.get("workspaceId") == wid
        and account.get("billingState") == "pending_payment"
    ):
        # Parked past the allowance, not broken: reconnecting would not help,
        # finishing the checkout does.
        return [{
            "accountId": account_id,
            "platform": account.get("platform", ""),
            "accountName": account.get("accountName", ""),
            "accountHandle": account.get("accountHandle", ""),
            "issue": "pending_payment",
            "billingState": "pending_payment",
            "resumeCheckoutUrl": _build_resume_checkout_url(wid),
            "message": PENDING_PAYMENT_MESSAGE,
        }]
    if not account or account.get("workspaceId") != wid or not account.get("isActive"):
        return [{
            "accountId": account_id,
            "issue": "account_not_connected",
            "message": (
                f"Social account '{account_id}' is not connected to this "
                "workspace. Pick a different account or use get_connection_urls."
            ),
        }]

    health = account.get("tokenHealthStatus") or "healthy"
    if _token_can_publish(health):
        return []

    user_id = get_user_id()
    try:
        mcp_token = mint_connect_token(user_id, wid)
    except RuntimeError:
        # Reported, not swallowed. The only way this raises is
        # `MCP_CONNECT_SECRET` being unset, which is our deployment and not the
        # user's input — and the consequence is invisible from the outside:
        # every connect and re-auth URL silently becomes None, so the user is
        # told to reconnect an account and given no link to do it with.
        logger.exception("[MCP] connect-token minting failed for workspace %s", wid)
        mcp_token = None

    plat = account.get("platform", "")
    name = account.get("accountName", "") or account.get("accountHandle", "") or account_id
    return [{
        "accountId": account_id,
        "platform": plat,
        "accountName": account.get("accountName", ""),
        "accountHandle": account.get("accountHandle", ""),
        "issue": "needs_reconnect",
        "tokenHealthStatus": health,
        "reauthUrl": _build_reauth_url(wid, user_id, plat, account_id, mcp_token),
        "message": (
            f"The {plat} account \"{name}\" needs to be reconnected before "
            "posting. Share the reauthUrl with the user."
        ),
    }]


def _pending_payment_refusal(issues: list[dict], verb: str) -> dict[str, Any] | None:
    """The refusal for a post whose account is waiting on payment, else None.

    Its own code rather than `account_needs_reconnect`: a reconnect does not
    help an account that is parked until checkout completes, and telling the
    user to reconnect sends them through OAuth only to be parked again.
    """
    pending = [i for i in issues if i.get("issue") == "pending_payment"]
    if not pending:
        return None
    return {
        "error": "account_pending_payment",
        "message": (
            f"Cannot {verb}: the target account was connected beyond the free "
            "account allowance and is waiting on payment. Tell the user and "
            "share the resumeCheckoutUrl so they can finish checkout, then try "
            "again."
        ),
        "resumeCheckoutUrl": pending[0].get("resumeCheckoutUrl"),
        "issues": issues,
    }


def _post_account_id(post: dict) -> str | None:
    """Extract a post's bound social-account doc ID."""
    aid = post.get("accountId")
    return aid if isinstance(aid, str) and aid else None


# ---------------------------------------------------------------------------
# MCP Server instance
# ---------------------------------------------------------------------------

# Mirrors `version` in server.json (the MCP registry entry).
_SERVER_VERSION = "1.0.3"

mcp = MCPServer(
    "Antwork",
    title="Antwork",
    # The identity a client renders once it has connected. VS Code shows
    # `title or name`, and picks the smallest icon at least as wide as the size
    # it asked for (22px in the tools picker), so the 192 is the one it uses.
    #
    # Keep `version` and the description in step with `server.json` at the repo
    # root: same identity, published to the MCP registry instead of served.
    version=_SERVER_VERSION,
    description=(
        "Draft, schedule, and publish social posts for your workspace "
        "straight from your AI."
    ),
    website_url="https://antwork.io",
    icons=[
        Icon(src=f"{AGENT_PUBLIC_URL}/icons/icon-192.png", mime_type="image/png", sizes=["192x192"]),
        Icon(src=f"{AGENT_PUBLIC_URL}/icons/icon-512.png", mime_type="image/png", sizes=["512x512"]),
    ],
    # Cross-tool rules only. Anything one tool needs lives in its own
    # description, which every session already loads; this block used to
    # repeat them at ~4.3k tokens. Stated as facts rather than orders where it
    # can be: ChatGPT flags imperative tool text as a "Suspicious Instruction".
    instructions=(
        "Antwork drafts, schedules and publishes social posts for the user's "
        "workspaces. The assistant writes the copy; Antwork does not generate "
        "content.\n\n"
        "Workspaces:\n"
        "- Tools resolve the workspace on their own when the user has one, or "
        "has a default (set_default_workspace, account-wide, any client). "
        "`workspace_id` (id or name) overrides it for one call. 'Switch to X' "
        "is set_default_workspace.\n"
        "- Every workspace-scoped result carries `activeWorkspace {id, name, "
        "switchedAt}` and `connectionsModifiedAt`. The account list comes from "
        "list_social_accounts (also list_workspaces and set_default_workspace "
        "as `workspaceAccounts`); when either stamp is newer than the one seen "
        "with that list, the list and any earlier workspace data are stale. "
        "`recentWorkspaceSwitch` means the default moved in the last two "
        "minutes, possibly from another session; the user hears which "
        "workspace is now active once.\n"
        "- `workspaceSetup.hasSocialAccounts: false` means nothing can publish "
        "yet; get_connection_urls returns the connect links.\n\n"
        "Drafting, in order:\n"
        "1. get_post_context for the target account (`account_ids` for "
        "several). Its `recentPosts` are that account's voice: sentence "
        "length, hooks, emoji and hashtag habits; its `performance.topPosts` "
        "rank what Antwork measured performing best on that platform, so "
        "weight topics and hooks by them. "
        "Voice is per account, never reused across accounts. Empty "
        "`recentPosts` means no history, and sample posts or a tone come from "
        "the user. `account_id` is always an account id, never a platform "
        "name; with several accounts on a platform the user picks.\n"
        "2. create_post saves one draft for one account (`variants` for "
        "alternatives on the same account, only when the user asks for "
        "options). create_campaign saves one idea on several accounts, each "
        "variant with its own copy. Both save drafts only: a draft result "
        "says `scheduled: false`, and only a successful schedule_post "
        "schedules it (`scheduled_for` on a draft only proposes a time). If the user wants several posts, a plan of the angles comes "
        "first, agreed before any draft is created.\n"
        "3. schedule_post or publish_post sends it, only once the user has "
        "approved that post. Both take one `post_id`, `post_ids`, or a "
        "`campaign_id`; a set goes in one call, which waits once. publish_post "
        "on a failed post retries it. After a draft, offer the user its next "
        "step as a choice: publish now, schedule (propose a time, e.g. when "
        "the account's `topPosts` went out), or keep as a draft; their pick is "
        "the approval for that call.\n"
        "update_post is for a later change the user asks for, batched into "
        "one call.\n\n"
        "Platform rules (refused at publish, flagged at draft):\n"
        f"- Character limits are hard: {_char_limit_sentence()}. "
        "`overLimit: true` means the text cannot publish until trimmed.\n"
        "- TikTok and YouTube need a video; Instagram and Pinterest an image "
        "or video. A draft without it carries `mediaRequired`, and dispatch "
        "refuses with `media_required` until media is attached. So for "
        "these the video or image comes first: ask the user for it (add_media "
        "takes it from the chat, a URL or an upload) before writing captions, "
        "and never draft a series of them with nothing attached. Without a "
        "file in reach, draft one and hand over its `mediaUrl`.\n"
        "- TikTok settings are the user's, per post, never yours: publish_post "
        "or schedule_post on a TikTok post answers `tiktok_choices_needed`. "
        "Show the post and the creator nickname, ask each choice in "
        "`tiktokChoices` (audience, no default; interactions and disclosure "
        "off unless the user turns them on), show the declaration with its "
        "links, then call again with `tiktok_settings` once they answer, "
        "`userConsented: true` only after they agree. Never reuse answers "
        "from another post.\n"
        "- A Pinterest pin goes to a board: `pinterest_board_id`, from the "
        "account's `boards` in get_post_context.\n\n"
        "Links: every post result carries `editUrl` (the draft in the "
        "Antwork web composer), `mediaUrl` (same, media picker open) and "
        "`settingsUrl` (platform settings open); a new draft also carries "
        "`publishUrl` and `scheduleUrl` (the composer with that choice made, "
        "waiting for the user's click). The copy shown in chat plus "
        "the link that fits the next step is the whole answer; a signed-out "
        "user signs in and lands on the same page.\n\n"
        "Media: add_media stores one file and attaches it to every post in "
        "`attach_to_post_ids`; its parameters say which source fits where the "
        "file is. attach_media sets a post's exact media list. Without any "
        "usable source, the post's `mediaUrl` is where the user adds it.\n\n"
        "Analytics: get_performance (lifetime per post) and "
        "get_engagement_history (per day) return `{schema, rows, rowCount}` "
        "tables to chart. Metrics refresh every 6 hours; nothing forces a "
        "refresh."
    ),
)


# ---------------------------------------------------------------------------
# Tool metadata helpers
# ---------------------------------------------------------------------------

import functools  # noqa: E402  (deliberate late import, grouped with the section below)


def _annot(
    title: str,
    *,
    read_only: bool = False,
    destructive: bool = False,
    open_world: bool = False,
    idempotent: bool | None = None,
) -> ToolAnnotations:
    """Build ToolAnnotations with the conventions Anthropic's connector
    directory expects: a human-readable `title`, plus either `readOnlyHint`
    or `destructiveHint` so the client can decide whether to surface a
    confirmation prompt before invoking the tool.

    The MCP spec says `destructiveHint` is only meaningful when
    `readOnlyHint` is False, so omitting it on read-only tools is spec-legal.
    ChatGPT's app directory is stricter: it asks for all three hints as an
    explicit true/false on every tool, so we always emit a bool.
    False is the truthful value for a read-only tool anyway.
    """
    extra = {} if idempotent is None else {"idempotentHint": idempotent}
    return ToolAnnotations(
        title=title,
        readOnlyHint=read_only,
        destructiveHint=False if read_only else destructive,
        openWorldHint=open_world,
        **extra,
    )


def requires(scope: str):
    """Decorator that enforces an OAuth scope before invoking a tool.

    Tools wrapped with this decorator raise an MCP error when the bearer
    token doesn't grant the named scope. The wrapped function preserves
    its signature, so FastMCP's introspection-driven schema generation
    still produces the right tool schema.
    """
    def decorator(fn):
        @functools.wraps(fn)
        async def wrapper(*args, **kwargs):
            require_scope(scope)
            return await fn(*args, **kwargs)
        return wrapper
    return decorator


# No MCP-App resources and no `ui` meta on any tool. Every result answers in
# text and links into the web app (`editUrl` / `mediaUrl` / `settingsUrl` on
# posts, `calendarUrl`, `libraryUrl`), which every client can open. The post
# card was the last app; it was removed 2026-10-16.


def _metric_or_none(src: dict[str, Any] | None, field: str) -> int | float | None:
    """A measured metric value, or None. Never a substituted zero.

    The history tools used to read `m.get(field, 0) or 0`, which collapsed
    three different facts into the number 0: the platform earned nothing, the
    platform does not report that field, and there is no snapshot for that day
    at all. A time series cannot afford that — a null renders as a gap and a 0
    renders as a measurement, and only one of them is true.

    `_to_tabular` already declares every column NULLABLE, so this needs no
    schema change; the schema has been promising a nullability the rows never
    delivered.
    """
    if not src:
        return None
    value = src.get(field)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value


def _to_tabular(
    fields: list[tuple[str, str]],
    rows: list[dict[str, Any]],
) -> dict[str, Any]:
    """Convert (field-spec, records) into a BigQuery-style schema+rows payload.

    Analytics tools return data this way so the host LLM can render flexible
    visualizations (bar charts, line charts, tables) directly. Types use
    BigQuery's vocabulary (STRING, INTEGER, FLOAT, TIMESTAMP, DATE, BOOL);
    mode is always NULLABLE.
    """
    return {
        "schema": {
            "fields": [
                {"name": name, "type": type_, "mode": "NULLABLE"}
                for name, type_ in fields
            ]
        },
        "rows": [{name: row.get(name) for name, _ in fields} for row in rows],
        "rowCount": len(rows),
    }


# ---------------------------------------------------------------------------
# Workspace discovery
# ---------------------------------------------------------------------------


async def _account_summary(user_id: str) -> dict[str, Any]:
    """The signed-in user's profile, plan and quota position, for list_workspaces.

    Folded in from `whoami` (2026-10-16): list_workspaces is the call a session
    opens with, and a separate tool for four profile fields was one more
    description in every session's tool list.

    The quota is there because there is no usage display anywhere in the
    product: without it the first sign of the post cap is a refusal mid-batch.
    Best-effort, like every part of this block.
    """
    from app.firestore.client import get_db

    account: dict[str, Any] = {"userId": user_id}
    try:
        doc = await asyncio.to_thread(lambda: get_db().collection("users").document(user_id).get())
        data = (doc.to_dict() or {}) if doc.exists else {}
    except Exception as e:
        # error-reporting: log-only — advisory profile data; the workspace
        # list is the answer and is complete without it.
        logger.warning("[MCP list_workspaces] profile read failed: %s", e)
        data = {}
    account.update({
        "email": data.get("email", ""),
        "displayName": data.get("displayName", ""),
        "plan": data.get("plan", ""),
        "subscriptionStatus": data.get("subscriptionStatus", ""),
    })

    try:
        quota = await asyncio.to_thread(nextjs_client.get_post_quota, user_id)
    except Exception as quota_err:
        # error-reporting: log-only — advisory data; enforcement does not
        # depend on it.
        logger.warning("[MCP list_workspaces] Quota lookup failed: %s", quota_err)
        return account
    post_limit = quota.get("limit")
    posts: dict[str, Any] = {
        "used": quota.get("used"),
        "limit": post_limit,
        "remaining": quota.get("remaining"),
        "cycleEnd": quota.get("cycleEnd"),
        "unlimited": post_limit is None,
    }
    if quota.get("indexUnavailable"):
        # `used` is not a real count in this state; say so rather than let
        # the model report zero usage as fact.
        posts["usageUnavailable"] = True
    workspaces = quota.get("workspaces") or {}
    workspace_limit = workspaces.get("limit")
    account["quota"] = {
        "posts": posts,
        "workspaces": {
            "used": workspaces.get("used"),
            "limit": workspace_limit,
            "remaining": workspaces.get("remaining"),
            "unlimited": workspace_limit is None,
        },
    }
    return account


# `list_workspaces` and `list_social_accounts` read through the Next.js
# `user/[id]/workspaces` and `social-accounts` routes
# (`src/lib/workspaces/agent-workspace-reads.ts`) instead of Firestore here.
# ON since 2026-10-23.
WORKSPACE_READS_VIA_NEXT = True


async def _workspace_list_reads(user_id: str) -> tuple[list[dict], str | None, dict[str, Any]]:
    """`list_workspaces`' three reads: through Next.js in one call, or here."""
    if not WORKSPACE_READS_VIA_NEXT:
        workspaces, default_wid, account = await asyncio.gather(
            get_user_workspaces(),
            get_user_default_workspace_id(),
            _account_summary(user_id),
        )
        return workspaces, default_wid, account
    answer = await asyncio.to_thread(nextjs_client.list_workspaces, user_id)
    workspaces = answer.get("workspaces") or []
    # The same list `get_user_workspaces` would read: seeded for this request,
    # so resolving the active workspace below costs no second read.
    from app.mcp.context import _workspaces_cache

    _workspaces_cache.set(workspaces)
    return workspaces, answer.get("defaultWorkspaceId"), answer.get("account") or {"userId": user_id}


@mcp.tool(annotations=_annot("List workspaces", read_only=True))
@requires("read")
async def list_workspaces() -> dict[str, Any]:
    """The user's workspaces, their Antwork account (plan, post quota), and the active workspace's connected accounts.

    `isDefault` marks the workspace every tool uses when `workspace_id` is
    omitted. `isOwner: false` is a workspace the user was invited to; its
    owner pays for its accounts. `account.quota.posts.remaining` is what the
    plan still allows this cycle.
    """
    user_id = get_user_id()
    try:
        workspaces, default_wid, account = await _workspace_list_reads(user_id)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP list_workspaces] route failed: %s", e)
        return {"error": "Failed to list workspaces."}
    except Exception:
        if not WORKSPACE_READS_VIA_NEXT:
            raise
        logger.exception("[MCP list_workspaces] failed")
        return {"error": "Failed to list workspaces."}

    # No `logoData`: the model reading this cannot render an image, and it
    # used to cost 30-80KB per workspace on every call.
    out = [
        {
            **w,
            "isDefault": (default_wid is not None and w["id"] == default_wid),
            "isOwner": w.get("ownerId") == user_id,
        }
        for w in workspaces
    ]
    result: dict[str, Any] = {
        "workspaces": out,
        "totalCount": len(out),
        "defaultWorkspaceId": default_wid,
        "account": account,
    }

    # The workspace a tool would use with no `workspace_id` (single or
    # default). No side effects; an ambiguous user simply gets no block.
    try:
        wid = await resolve_workspace_id(None)
    except Exception as e:
        # error-reporting: log-only — only the account list depends on it.
        logger.warning("[MCP list_workspaces] workspace resolve failed: %s", e)
        wid = None
    if not wid:
        return result
    result = await _stamp_connections(result, wid, full=True)
    # The workspace list is this result's own `workspaces`; no second copy.
    result.pop("workspaceHeader", None)
    return await _with_first_draft_hint(result, wid)


@mcp.tool(annotations=_annot("Set or clear default workspace", idempotent=True))
@requires("write")
async def set_default_workspace(workspace_id: str | None = None) -> dict[str, Any]:
    """Set (or clear) the workspace every tool uses when `workspace_id` is omitted.

    The default lives on the user's account, so it holds across conversations
    and clients; an explicit `workspace_id` on a call still overrides it. The
    result carries the workspace's connected accounts.

    Args:
        workspace_id: Workspace ID or name. Null or empty clears the default.
    """
    user_id = get_user_id()
    from google.cloud.firestore_v1 import DELETE_FIELD, SERVER_TIMESTAMP

    from app.firestore.client import get_db

    # Clear path
    if workspace_id is None or (isinstance(workspace_id, str) and not workspace_id.strip()):
        try:
            await asyncio.to_thread(
                lambda: get_db().collection("users").document(user_id).set(
                    {
                        "defaultWorkspaceId": DELETE_FIELD,
                        "defaultWorkspaceSwitchedAt": SERVER_TIMESTAMP,
                        "updatedAt": SERVER_TIMESTAMP,
                    },
                    merge=True,
                )
            )
        except Exception as e:
            logger.error("[MCP set_default_workspace clear] write failed: %s", e, exc_info=True)
            return {"error": "Couldn't clear default workspace. Please try again."}
        return {"success": True, "cleared": True}

    # Set path
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        return {"error": "Workspace not found or access denied."}

    try:
        await asyncio.to_thread(
            lambda: get_db().collection("users").document(user_id).set(
                {
                    "defaultWorkspaceId": wid,
                    # Bumped on every set so workspace-scoped tools can surface
                    # the switch to the LLM via the `activeWorkspace.switchedAt`
                    # stamp + `recentWorkspaceSwitch` notice.
                    "defaultWorkspaceSwitchedAt": SERVER_TIMESTAMP,
                    "updatedAt": SERVER_TIMESTAMP,
                },
                merge=True,
            )
        )
    except Exception as e:
        logger.error("[MCP set_default_workspace] write failed: %s", e, exc_info=True)
        return {"error": "Couldn't save default workspace. Please try again."}

    name = next((w["name"] for w in await get_user_workspaces() if w["id"] == wid), "")
    # The full stamp: a switch is when the model needs the new workspace's
    # accounts and the workspace list.
    return await _stamp_connections(
        {"success": True, "workspaceId": wid, "name": name}, wid, full=True
    )


@mcp.tool(annotations=_annot("Create workspace"))
@requires("write")
async def create_workspace(
    name: str,
) -> dict[str, Any]:
    """Create a new workspace owned by the authenticated user.

    Use this when the user wants a separate brand / client / project space —
    each workspace has its own connected social accounts,
    posts, and media library. Subsequent tool calls can target the new
    workspace by passing `workspace_id` (its returned ID or its name).

    Args:
        name: Workspace name (required, 1–60 characters).
    """
    if not name or not name.strip():
        return {"error": "Workspace name is required."}
    trimmed = name.strip()
    if len(trimmed) > 60:
        return {"error": "Workspace name must be 60 characters or fewer."}

    user_id = get_user_id()

    # Ask the app whether this user may own another workspace. The limit and the
    # count both live there, so this stays a question rather than a second
    # implementation that can drift from the enforced one.
    #
    # Check-then-act, not a reservation: two concurrent create_workspace calls
    # could both pass. The allowance is one and creation is human-paced, so the
    # race is theoretical; a transaction here would mean moving workspace
    # creation itself into Next.js for no other benefit.
    try:
        quota = await asyncio.to_thread(nextjs_client.get_post_quota, user_id)
    except Exception as quota_err:
        # error-reporting: log-only — a quota lookup that cannot run must not
        # block creation; the web route enforces the same limit on its own path.
        logger.warning("[MCP create_workspace] Quota lookup failed: %s", quota_err)
    else:
        workspaces = quota.get("workspaces") or {}
        limit = workspaces.get("limit")
        used = workspaces.get("used")
        if limit is not None and used is not None and used >= limit:
            return {
                "error": "workspace_limit_reached",
                "message": (
                    f"The {quota.get('plan', 'free')} plan includes {limit} "
                    f"workspace{'' if limit == 1 else 's'}, and {used} "
                    f"{'is' if used == 1 else 'are'} in use. Tell the user they "
                    "need to upgrade to run a second brand or client space."
                ),
                "used": used,
                "limit": limit,
                "upgradeUrl": _build_upgrade_url(),
            }

    # Created by the app, not written here: the browser's "Create workspace" and
    # this tool now go through one implementation, so a workspace has the same
    # shape whichever asked for it.
    try:
        result = await asyncio.to_thread(
            lambda: nextjs_client.create_workspace(user_id, name=trimmed)
        )
        workspace_id = result["workspaceId"]
    except Exception as e:
        logger.error("[MCP create_workspace] Error: %s", e, exc_info=True)
        return {"error": "Failed to create workspace. Please try again."}

    # Invalidate the per-request workspace cache so subsequent tool calls
    # in this same MCP session see the new workspace immediately.
    from app.mcp.context import _workspaces_cache
    _workspaces_cache.set(None)

    return {
        "success": True,
        "workspaceId": workspace_id,
        "name": trimmed,
    }


# ---------------------------------------------------------------------------
# Read-only tools
# ---------------------------------------------------------------------------


# `list_posts` and `get_post` read through the Next.js `list-posts` and
# `post-read` routes (`src/lib/posts/agent-post-reads.ts`) instead of
# `get_workspace_posts` / `get_post_by_id` here. ON since 2026-10-23.
POST_READS_VIA_NEXT = True


def _signed_posts(posts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Each post's stored media URLs made fetchable, as the Python reads did."""
    return [
        {**post, "mediaUrls": [ensure_firebase_token(u) for u in (post.get("mediaUrls") or [])]}
        for post in posts
    ]


async def _list_posts_via_next(wid: str, **filters: Any) -> dict[str, Any]:
    body = {k: v for k, v in filters.items() if v is not None}
    try:
        answer = await asyncio.to_thread(nextjs_client.list_posts, wid, actor_id=get_user_id(), **body)
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier; the model retries with a date.
        return {"error": refusal.payload.get("message") or "Invalid date_from format. Use ISO 8601, e.g. 2026-03-24."}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP list_posts] route failed: %s", e)
        return {"error": "Failed to list posts."}
    except Exception:
        logger.exception("[MCP list_posts] failed for workspace %s", wid)
        return {"error": "Failed to list posts."}
    if filters.get("groupByDay"):
        return await _stamp_connections(
            {**answer, "calendarUrl": _workspace_page_url(wid, "calendar")}, wid
        )
    answer["posts"] = await asyncio.to_thread(_signed_posts, answer.get("posts") or [])
    return await _stamp_connections(answer, wid)


@mcp.tool(annotations=_annot("List posts", read_only=True))
@requires("read")
async def list_posts(
    status: str | None = None,
    query: str | None = None,
    platform: str | None = None,
    campaign_id: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    limit: int = 50,
    group_by_day: bool = False,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """List the workspace's posts, optionally filtered, or laid out by day.

    Sorted scheduled (soonest first), then draft, published, failed.
    `get_post(post_id)` returns one in full. `group_by_day=true` is the
    calendar view: `calendar` maps each date (YYYY-MM-DD) to that day's posts
    by time, `calendarUrl` is the calendar page, and the range defaults to the
    Monday of this week through 30 days ahead.

    Args:
        status: "draft", "scheduled", "published", or "failed".
        query: Keyword matched against post text, case-insensitive.
        platform: e.g. "linkedin", "x".
        campaign_id: Only the posts of one campaign (from create_campaign).
        date_from: Scheduled on or after this date (ISO 8601, e.g. "2026-03-01").
        date_to: Scheduled on or before this date (ISO 8601).
        limit: Max posts to return (default 50, max 50). Ignored by group_by_day.
        group_by_day: Group the posts by date instead of listing them.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    # `search_posts` (2026-10-03) and `get_calendar` (2026-10-16) folded in
    # here: each was this tool plus a filter or a grouping, and a second
    # description in every session's tool list.
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped_limit = min(max(1, limit), 50)

    if POST_READS_VIA_NEXT:
        return await _list_posts_via_next(
            wid,
            limit=clamped_limit,
            status=status,
            query=query,
            platform=platform,
            campaignId=campaign_id,
            dateFrom=date_from,
            dateTo=date_to,
            groupByDay=True if group_by_day else None,
        )

    if group_by_day:
        return await _calendar_view(
            wid, status=status, query=query, platform=platform,
            campaign_id=campaign_id, date_from=date_from, date_to=date_to,
        )

    filtered = bool(query or platform or date_from or date_to)
    if campaign_id:
        # Its own query on `campaignId`: a campaign is a handful of posts, and
        # filtering the newest 200 in memory missed the ones older than that.
        candidates = await asyncio.to_thread(
            get_workspace_posts, wid, limit=200, status=status, campaign_id=campaign_id
        )
    elif filtered:
        # Firestore has no full-text search, so the filters run in memory over
        # the most recent 200.
        candidates = await asyncio.to_thread(get_workspace_posts, wid, limit=200, status=status)
    else:
        candidates = await asyncio.to_thread(
            get_workspace_posts, wid, limit=clamped_limit, status=status
        )
    posts = _filter_posts(
        candidates, query=query, platform=platform, date_from=date_from, date_to=date_to
    )[:clamped_limit]

    result: dict[str, Any] = {"posts": posts, "totalCount": len(posts)}
    if query:
        result["query"] = query
    return await _stamp_connections(result, wid)


def _filter_posts(
    posts: list[dict],
    *,
    query: str | None,
    platform: str | None,
    date_from: str | None,
    date_to: str | None,
) -> list[dict]:
    """The in-memory filters list_posts applies to its Firestore window."""
    query_lower = (query or "").lower()
    out = []
    for post in posts:
        if query_lower and query_lower not in (post.get("text") or "").lower():
            continue
        if platform and post.get("platform") != platform:
            continue
        scheduled = post.get("scheduledFor")
        if isinstance(scheduled, str):
            if date_from and scheduled < date_from:
                continue
            if date_to and scheduled > date_to + "T23:59:59":
                continue
        out.append(post)
    return out


async def _calendar_view(
    wid: str,
    *,
    status: str | None,
    query: str | None,
    platform: str | None,
    campaign_id: str | None,
    date_from: str | None,
    date_to: str | None,
) -> dict[str, Any]:
    """`list_posts(group_by_day=True)`: the newest 200 posts, grouped by date."""
    # A calendar reads from the start of the week: a default that started
    # today showed the days already gone this week as empty.
    if not date_from:
        today = datetime.now(timezone.utc)
        date_from = (today - timedelta(days=today.weekday())).strftime("%Y-%m-%d")
        if not date_to:
            date_to = (today + timedelta(days=30)).strftime("%Y-%m-%d")
    if not date_to:
        try:
            from_dt = datetime.fromisoformat(date_from)
        except ValueError:
            # error-reporting: log-only — refusal tier; the model retries.
            return {"error": "Invalid date_from format. Use ISO 8601, e.g. 2026-03-24."}
        date_to = (from_dt + timedelta(days=30)).strftime("%Y-%m-%d")

    posts = await asyncio.to_thread(
        get_workspace_posts, wid, limit=200, status=status, campaign_id=campaign_id
    )
    posts = _filter_posts(posts, query=query, platform=platform, date_from=None, date_to=None)

    calendar: dict[str, list] = {}
    for post in posts:
        scheduled = post.get("scheduledFor")
        if not scheduled:
            continue
        day = scheduled[:10]
        if day < date_from[:10] or day > date_to[:10]:
            continue
        calendar.setdefault(day, []).append({
            "postId": post["id"],
            "text": (post.get("text") or "")[:100],
            "platform": post.get("platform") or "",
            "status": post.get("status", ""),
            "time": scheduled[11:16] if len(scheduled) > 11 else "",
        })
    for entries in calendar.values():
        entries.sort(key=lambda p: p.get("time", ""))

    return await _stamp_connections(
        {
            "calendar": dict(sorted(calendar.items())),
            "dateRange": {"from": date_from, "to": date_to},
            "totalPosts": sum(len(v) for v in calendar.values()),
            "calendarUrl": _workspace_page_url(wid, "calendar"),
        },
        wid,
    )


@mcp.tool(annotations=_annot("List connected social accounts", read_only=True))
@requires("read")
async def list_social_accounts(workspace_id: str | None = None) -> dict[str, Any]:
    """The workspace's connected social accounts: the ids `account_id` takes.

    One entry per active connection: id, platform, name, handle, token health
    and a `reauthUrl` that refreshes its OAuth token. Accounts waiting on
    payment are listed apart in `pendingPaymentAccounts`. Connecting a new
    account is get_connection_urls.

    `followers` is the latest daily count (`count`, `asOf`) and its net
    `change` since `changeSince` over the last 30 days; a null `count` comes
    with a `state`/`reason` (e.g. awaiting_permission), never a 0.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    from app.mcp.connect_token import mint_connect_token

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    followers: dict[str, Any] | None = None
    if WORKSPACE_READS_VIA_NEXT:
        try:
            answer = await asyncio.to_thread(nextjs_client.social_accounts, wid, actor_id=get_user_id())
        except nextjs_client.InternalServerError as e:
            # error-reporting: log-only — the route reported its own failure.
            logger.error("[MCP list_social_accounts] route failed: %s", e)
            return {"error": "Failed to list social accounts."}
        except Exception:
            logger.exception("[MCP list_social_accounts] failed for workspace %s", wid)
            return {"error": "Failed to list social accounts."}
        accounts = await asyncio.to_thread(_signed_avatars, answer.get("accounts") or [])
        followers = answer.get("followers") or {}
    else:
        accounts = await asyncio.to_thread(
            get_workspace_social_accounts, wid
        )
    cache_social_accounts(wid, accounts)

    # Attach a per-account reauth URL so the user (or a client) can follow a
    # one-click "Re-auth" affordance when a token goes stale.
    user_id = get_user_id()
    try:
        mcp_token = mint_connect_token(user_id, wid)
    except RuntimeError:
        # Reported, not swallowed. The only way this raises is
        # `MCP_CONNECT_SECRET` being unset, which is our deployment and not the
        # user's input — and the consequence is invisible from the outside:
        # every connect and re-auth URL silently becomes None, so the user is
        # told to reconnect an account and given no link to do it with.
        logger.exception("[MCP] connect-token minting failed for workspace %s", wid)
        mcp_token = None

    for acct in accounts:
        url = _build_reauth_url(
            wid, user_id, acct.get("platform", ""), acct.get("id", ""), mcp_token
        )
        if url:
            acct["reauthUrl"] = url

    # From the daily snapshots; no platform is called here.
    if followers is None:
        try:
            followers = await asyncio.to_thread(
                get_follower_summaries, [a.get("id", "") for a in accounts if a.get("id")]
            )
        except Exception:
            # error-reporting: log-only — best-effort enrichment; the account
            # list is the answer and stands without follower counts
            logger.warning("[MCP list_social_accounts] follower summaries unavailable", exc_info=True)
            followers = {}
    for acct in accounts:
        if acct.get("id") in followers:
            acct["followers"] = followers[acct["id"]]

    result: dict[str, Any] = {"accounts": accounts, "totalCount": len(accounts), "workspaceId": wid}
    # Accounts connected past the allowance and not yet paid for are
    # `isActive: false`, so absent from `accounts`; the stamp lists them apart
    # with the link that finishes checkout. `accounts` IS the account list, so
    # no `workspaceAccounts` copy rides along.
    payload = await _stamp_connections(result, wid)
    return await _with_first_draft_hint(payload, wid, has_active_account=bool(accounts))


def _signed_avatars(accounts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Each account's stored avatar URL made fetchable, as `get_workspace_social_accounts` did."""
    return [{**a, "profileImageUrl": ensure_firebase_token(a.get("profileImageUrl", ""))} for a in accounts]


# A connection finishes in the platform's own window, often minutes later or
# not at all. On 2026-10-08 a session called list_social_accounts again and again waiting on a
# Facebook dialog the user had already abandoned.
CONNECT_WAIT_NEXT_STEP = (
    "The account appears only after the user finishes the platform's sign-in "
    "window. Ask them to tell you when they are done, then call "
    "list_social_accounts once. Do not call it in a loop to wait: nothing "
    "changes until they finish, and if they gave up there is nothing to find."
)


COMING_SOON_PLATFORMS: dict[str, str] = {}


@mcp.tool(annotations=_annot("Get social-account connection URLs", read_only=True))
@requires("read")
async def get_connection_urls(workspace_id: str | None = None) -> dict[str, Any]:
    """Get the links to connect or re-auth social accounts.

    Returns an OAuth connect URL per platform, for the user to open. This is
    the tool for MANAGING connections — connecting a new account,
    reconnecting a stale one, or seeing the connect options. For reading
    what's already connected, `list_social_accounts` is the lighter call.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    from urllib.parse import urlencode

    from app.config import NEXTJS_PUBLIC_URL
    from app.mcp.connect_token import mint_connect_token

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    user_id = get_user_id()
    base = NEXTJS_PUBLIC_URL.rstrip("/")

    # Sign the (user, workspace) pair so Next.js can trust the values without
    # a Firebase session. Single token reused for every platform — the connect
    # routes verify it inside the same 15-minute window.
    try:
        mcp_token = mint_connect_token(user_id, wid)
    except RuntimeError as e:
        logger.error("[MCP get_connection_urls] %s", e, exc_info=True)
        return {"error": str(e)}

    platforms = ["linkedin", "x", "facebook", "instagram", "threads", "youtube", "tiktok", "pinterest", "bluesky"]
    qs = urlencode({"workspaceId": wid, "userId": user_id, "mcpToken": mcp_token})
    urls = {
        # `/connect/<platform>` is a page that forwards to the platform's
        # login at once on a computer and, on a phone, offers to open the link
        # in the real browser: these links open inside the assistant app's own
        # browser, which is not logged in to Instagram (prd, 2026-10-20).
        p: f"{base}/connect/{p}?{qs}" for p in platforms if p not in COMING_SOON_PLATFORMS
    }

    accounts = await asyncio.to_thread(
        get_workspace_social_accounts, wid
    )
    cache_social_accounts(wid, accounts)
    connected = {a["platform"] for a in accounts}

    return await _stamp_connections(
        {
            "connectionUrls": urls,
            "alreadyConnected": sorted(connected),
            "notConnected": sorted(set(urls) - connected),
            "comingSoon": COMING_SOON_PLATFORMS,
            # What an account has to be for its connect to succeed, as facts.
            "requirements": {
                p: note for p, note in platform_rules.CONNECT_REQUIREMENTS.items() if p in urls
            },
            "workspaceId": wid,
            "nextStep": CONNECT_WAIT_NEXT_STEP,
        },
        wid,
    )


def _fetch_unsupported_reason(account: dict) -> str | None:
    """Return a human-readable reason an account can't be fetched, or None.

    Some platforms gate the "list this account's own published posts" API
    behind scopes that aren't available to standard apps. When that's the
    case we want to surface a clear explanation rather than silently
    returning empty posts — the LLM then tells the user *why* instead of
    misreporting "no posts."
    """
    platform = account.get("platform", "")
    account_type = account.get("accountType", "")
    if platform == "linkedin" and account_type != "organization":
        return (
            "LinkedIn doesn't expose an API for personal accounts to read "
            "their own posts (the r_member_social scope is closed). Only "
            "LinkedIn Organization pages can be fetched this way."
        )
    return None


@mcp.tool(annotations=_annot("Fetch recent posts from social platforms", read_only=True, open_world=True))
@requires("read")
async def fetch_platform_posts(
    platform: str | None = None,
    account_id: str | None = None,
    max_posts: int = 10,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Recent posts read back from the platforms themselves (not only Antwork's), with metrics and permalinks.

    One entry per account in `accounts`, so two LinkedIn accounts come back
    side by side. LinkedIn personal profiles cannot be read this way (LinkedIn
    closed that API): they come back `unsupported: true` with a reason.
    Antwork-published posts on them still have metrics in get_performance
    and get_post.

    Args:
        platform: One platform, e.g. "linkedin". Omitted = every connected one.
        account_id: One connected account.
        max_posts: Maximum posts per account (1-25, default 10).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    if platform:
        err = _validate_platforms([platform])
        if err:
            return {"error": err}

    max_posts = min(max(1, max_posts), 25)

    accounts = await asyncio.to_thread(
        get_workspace_social_accounts, wid
    )
    cache_social_accounts(wid, accounts)
    if platform:
        accounts = [a for a in accounts if a.get("platform") == platform]
    if account_id:
        accounts = [a for a in accounts if a.get("id") == account_id]

    if not accounts:
        if account_id:
            return {"error": f"No connected account found with id {account_id}."}
        if platform:
            return {"error": f"No connected {platform} account found."}
        return {"error": "No social accounts connected."}

    # Split unfetchable accounts (e.g. LinkedIn personal) up front so we
    # don't burn a platform API call on something that will return [] —
    # the LLM gets a clear `unsupportedReason` per affected account instead.
    fetchable: list[dict] = []
    unsupported_by_id: dict[str, str] = {}
    for account in accounts:
        reason = _fetch_unsupported_reason(account)
        if reason:
            unsupported_by_id[account.get("id", "")] = reason
        else:
            fetchable.append(account)

    target_platforms = list({a["platform"] for a in fetchable})
    fetched = (
        await _fetch_recent_posts_for_platforms(
            wid, fetchable, target_platforms, max_posts_per_account=max_posts
        )
        if fetchable
        else {}
    )

    accounts_result = []
    total = 0
    for account in accounts:
        aid = account.get("id", "")
        entry: dict[str, Any] = {
            "accountId": aid,
            "platform": account.get("platform", ""),
            "accountName": account.get("accountName", ""),
            "accountHandle": account.get("accountHandle", ""),
        }
        if aid in unsupported_by_id:
            entry["unsupported"] = True
            entry["unsupportedReason"] = unsupported_by_id[aid]
            entry["posts"] = []
            entry["postCount"] = 0
        else:
            posts = fetched.get(aid, [])
            entry["posts"] = posts
            entry["postCount"] = len(posts)
            total += len(posts)
        accounts_result.append(entry)

    payload = await _stamp_connections(
        {"accounts": accounts_result, "totalPosts": total, "workspaceId": wid},
        wid,
    )
    return await _with_first_draft_hint(payload, wid)


def _workspace_block(wid: str, workspace: dict[str, Any]) -> dict[str, Any]:
    """Identity plus the scheduling settings, as get_post_context and update_workspace return them.

    `get_workspace_settings` was a tool of its own until 2026-10-16. Its
    useful fields (timezone, preferred times) are what the model needs when it
    proposes a slot, which is while drafting, so they ride on the drafting
    bundle instead: no extra read, `get_workspace` already loads `settings`.
    """
    settings = workspace.get("settings") or {}
    schedule = settings.get("defaultPostingSchedule") or {}
    return {
        "id": wid,
        "name": workspace.get("name", ""),
        "website": workspace.get("website", ""),
        "logoUrl": workspace.get("logoUrl", ""),
        "brandVersion": workspace.get("brandVersion", 0),
        "timezone": schedule.get("timezone") or None,
        "preferredTimes": schedule.get("preferredTimes") or [],
        "tagOutboundLinks": bool(settings.get("tagOutboundLinks")),
    }


# How much history `get_post_context` hands the model to read voice from.
#
# Three posts (the previous value) is enough to avoid repeating a theme and
# nowhere near enough to imitate how someone writes. Fifteen full posts is,
# and it is bounded per post so a Facebook account — 63k characters allowed —
# cannot spend the host's whole context window on one field.
_CONTEXT_POST_COUNT = 15
#: Per account when several are requested at once. Fifteen posts of 600 chars
#: is a comfortable bundle for one account; four of those is a large slice of
#: the host's context spent before a word is written, and hearing a voice does
#: not need every post.
_CONTEXT_POST_COUNT_MULTI = 8
_CONTEXT_POST_CHARS = 600


def _published_last_24h(account_id: str) -> int | None:
    """Posts this account published in the last 24 hours, or None if unread.

    One aggregation query (billed as one read per 1,000 docs counted). Same
    filters and index as `countRecentPublishes` in `src/lib/posts/daily-cap.ts`.
    """
    from datetime import datetime, timedelta, timezone

    from google.cloud.firestore_v1.base_query import FieldFilter

    from app.firestore.client import get_db

    try:
        since = datetime.now(timezone.utc) - timedelta(hours=24)
        result = (
            get_db().collection("posts")
            .where(filter=FieldFilter("accountId", "==", account_id))
            .where(filter=FieldFilter("status", "==", "published"))
            .where(filter=FieldFilter("publishedAt", ">=", since))
            .count()
            .get()
        )
        return int(result[0][0].value)
    except Exception:  # noqa: BLE001 — optional context, never worth a failed call
        # An exception, not a warning: the likely cause is a missing index, and
        # a silently failing context query would leave the voice samples empty
        # (see test_post_context_voice.py).
        logger.exception("daily cap count failed")
        return None


def _cap_tier(user_id: str | None) -> str:
    """`paid` or `free`, the same rule as `capTierFromUser` in daily-cap.ts.

    Paid means an account subscription exists or the allowance is unlimited
    (an explicit null, a comp). An unreadable or missing document reads as free.
    """
    if not user_id:
        return "free"
    from app.firestore.client import get_db

    try:
        user = get_db().collection("users").document(user_id).get().to_dict() or {}
    except Exception:  # noqa: BLE001 — optional context; free is the safe reading
        # error-reporting: log-only — the context falls back to the free cap,
        # which is the lower number and so never overstates what is allowed.
        logger.warning("daily cap tier read failed", exc_info=True)
        return "free"
    if isinstance(user.get("accountSubscriptionId"), str) and user["accountSubscriptionId"]:
        return "paid"
    if "accountAllowance" in user and user["accountAllowance"] is None:
        return "paid"
    return "free"


async def _daily_cap_context(account: dict, tier: str) -> dict[str, Any]:
    """`dailyPostCap` for the account's platform on the owner's tier.

    Without it the model learns the limit only when a post past it is refused,
    after it has already drafted the rest of a campaign.
    """
    limit = platform_rules.DAILY_POST_CAPS.get(tier, {}).get(account.get("platform", ""))
    if not limit:
        return {}
    used = await asyncio.to_thread(_published_last_24h, account["id"])
    cap: dict[str, Any] = {"limit": limit, "windowHours": 24, "tier": tier}
    if used is not None:
        cap["publishedLast24h"] = used
        cap["remaining"] = max(limit - used, 0)
    return {"dailyPostCap": cap}


def _active_platform_accounts(wid: str, platform: str) -> list[dict]:
    """All active accounts for a platform in a workspace, newest-connected first."""
    from google.cloud.firestore_v1.base_query import FieldFilter

    from app.firestore.client import get_db

    docs = (
        get_db().collection("social_accounts")
        .where(filter=FieldFilter("workspaceId", "==", wid))
        .where(filter=FieldFilter("platform", "==", platform))
        .where(filter=FieldFilter("isActive", "==", True))
        .stream()
    )
    candidates: list[dict] = []
    for doc in docs:
        data = doc.to_dict() or {}
        data["id"] = doc.id
        candidates.append(data)
    candidates.sort(
        key=lambda a: a.get("connectedAt").timestamp()
        if a.get("connectedAt") and hasattr(a.get("connectedAt"), "timestamp") else 0,
        reverse=True,
    )
    return candidates


def _resolve_account_for_platform(wid: str, platform: str | None, account_id: str | None) -> dict:
    """Resolve the target social account for the drafting tools.

    Used by `get_post_context`. Returns the account dict on success, or an error dict
    (identified by an `"error"` key) the caller should return verbatim.

    When `account_id` is None and the workspace has MORE THAN ONE active
    account on this platform (e.g. a LinkedIn org page + a personal profile),
    this does NOT silently pick one. It returns an ambiguous-account error with
    the candidate list embedded so the model can ask the user which account to
    use, then retry with an explicit `account_id` — no separate
    `list_social_accounts` round-trip needed. With exactly one account it
    auto-resolves to it.

    `platform` may be None only with an `account_id`: the account already
    names its platform, so asking the model for it too only cost a round trip.
    """
    from app.firestore.social_accounts import get_social_account

    if account_id:
        acc = get_social_account(account_id)
        label = f"{platform} account" if platform else "account"
        if (
            not acc
            or acc.get("workspaceId") != wid
            or (platform and acc.get("platform") != platform)
            or not acc.get("isActive")
        ):
            return {"error": f"No active {label} '{account_id}' in this workspace."}
        acc["id"] = account_id
        return acc

    candidates = _active_platform_accounts(wid, platform)
    if not candidates:
        return {"error": f"No active {platform} account in this workspace."}
    if len(candidates) > 1:
        return {
            # A machine code, not the prose. This refusal is the product working:
            # the tool declining to guess which of several accounts the user
            # meant. `mcp_results` reads `error` and calls anything that is not
            # a code a possible defect, so while this was prose it scored
            # `failure_class: unexpected` and asking for disambiguation showed up
            # on the chart as a bug. It matched the classifier's message
            # heuristic once and stopped matching when the copy was rewritten,
            # which is the argument for a code: the wording is free to change.
            "error": "account_ambiguous",
            "message": (
                f"This workspace has {len(candidates)} active {platform} accounts. "
                "Ask the user which one before drafting — do NOT guess. Then retry "
                "with that account's id as `account_id`."
            ),
            "ambiguousAccounts": [
                {
                    "accountId": c["id"],
                    "accountName": c.get("accountName", ""),
                    "accountHandle": c.get("accountHandle", ""),
                    "accountType": c.get("accountType", "personal"),
                }
                for c in candidates
            ],
        }
    return candidates[0]


def _connected_platforms_error(accounts: list[dict]) -> dict:
    """Readable error for `get_post_context` called with no `platform`.

    Lists the workspace's connected platforms and active accounts so the model
    picks one and retries in a single hop, instead of losing a round trip to a
    schema validation failure on a missing required argument.
    """
    platforms = sorted({a.get("platform", "") for a in accounts if a.get("platform")})
    if not accounts:
        return {
            "error": (
                "This workspace has no connected social accounts. Ask the user to "
                "connect one with `get_connection_urls` before drafting."
            )
        }
    return {
        "error": (
            "`get_post_context` needs a `platform`. This workspace has "
            f"{len(accounts)} active account(s) across: {', '.join(platforms)}. "
            "Retry with one platform key. If that platform has more than one "
            "account below, also pass its `accountId`."
        ),
        "connectedPlatforms": platforms,
        "activeAccounts": [
            {
                "platform": a.get("platform", ""),
                "accountId": a.get("id", ""),
                "accountName": a.get("accountName", ""),
                "accountHandle": a.get("accountHandle", ""),
                "accountType": a.get("accountType", "personal"),
            }
            for a in accounts
        ],
    }


async def _context_posts_for_accounts(
    wid: str,
    accounts: list[dict],
    limit: int,
) -> dict[str, list[dict]]:
    """`{accountId: recentPosts}` for one or several accounts.

    The account's own recent posts ARE the voice. There is no stored profile
    any more: the two-step prepare/save extraction it depended on ran end to
    end only when triggered, and nothing triggered it except a model
    choosing to take a three-round-trip detour mid-conversation. Handing over
    the posts themselves removes the trigger problem entirely, and the model
    reads voice from them better than a 10-field summary conveyed it.

    Accounts that can be read back from their platform are fetched TOGETHER in
    one call, which is the whole reason this takes a list: drafting a campaign
    for four accounts otherwise means four separate round trips through the
    Next.js app to four platform APIs, before a single word is written.
    """
    out: dict[str, list[dict]] = {a["id"]: [] for a in accounts if a.get("id")}

    def _shape(posts: list[dict]) -> list[dict]:
        shaped = []
        for post in posts[:limit]:
            text = (post.get("text") or "").strip()
            if not text:
                continue
            shaped.append({
                # Bounded so a Facebook account (63k character limit) can't
                # blow the host's context window on this one field.
                "text": text[:_CONTEXT_POST_CHARS],
                "publishedAt": post.get("publishedAt"),
                "metrics": post.get("engagementMetrics") or {},
            })
        return shaped

    # Each source fails on its own. This was one try around everything, so
    # a failing query below (a missing composite index, say) blanked every
    # account in the call, X included.
    batchable: list[dict] = []
    for account in accounts:
        sid = account.get("id")
        if not sid:
            continue
        if not _fetch_unsupported_reason(account):
            batchable.append(account)
            continue
        # LinkedIn personal accounts can't be read back from the platform
        # (r_member_social is closed), so fall back to what this workspace
        # published THROUGH Antwork. Partial signal, but it is the only
        # source, and without it the platform this cluster leads with would
        # get no voice at all.
        try:
            db_posts = await asyncio.to_thread(
                get_published_posts_for_account,
                wid,
                sid,
                account.get("platform") or "",
                limit=limit,
            )
        except Exception:
            # Our own Firestore query failing is a defect in our code (a
            # missing index is exactly this), not a platform being flaky, so
            # it is reported with frames rather than logged and forgotten.
            logger.exception(
                "[MCP get_post_context] stored posts query failed for %s",
                account.get("platform"),
            )
            continue
        out[sid] = _shape([
            {
                "text": p.get("text") or "",
                "publishedAt": p.get("publishedAt"),
                "engagementMetrics": p.get("metrics") or {},
            }
            for p in db_posts
        ])

    if batchable:
        try:
            by_account = await _fetch_recent_posts_for_platforms(
                wid,
                batchable,
                [a.get("platform") or "" for a in batchable],
                max_posts_per_account=limit,
            )
        except Exception as e:
            # error-reporting: log-only — a third-party platform read; drafting
            # proceeds with less context to imitate.
            logger.warning("[MCP get_post_context] recent posts fetch failed: %s", e)
            by_account = {}
        for account in batchable:
            out[account["id"]] = _shape(by_account.get(account["id"], []))

    return out


async def _pinterest_board_context(wid: str, account: dict) -> dict[str, Any]:
    """`boards` + `boardInstruction` for a Pinterest account, nothing otherwise.

    Loaded with the drafting context because the board is a decision the user
    makes before the pin exists, like the copy. `boards: null` means Pinterest
    could not be asked; `[]` means the account genuinely has none.
    """
    if (account.get("platform") or "") != "pinterest":
        return {}
    info = await pinterest_boards.fetch_boards(wid, account["id"])
    boards = info.get("boards")
    context: dict[str, Any] = {
        "boards": boards,
        "boardInstruction": pinterest_boards.board_instruction(boards),
    }
    if info.get("boardsError"):
        context["boardsError"] = info["boardsError"]
    return context


async def _performance_context(
    wid: str, accounts: list[dict], *, top: int
) -> dict[str, dict[str, Any]]:
    """`{accountId: performance}` for `get_post_context`: what performed, measured.

    See `app/mcp/drafting_performance.py`. Both reads are best-effort: drafting
    stands on `recentPosts`, and a missing ranking only means less to weigh.
    """
    ids = [a["id"] for a in accounts if a.get("id")]
    if not ids:
        return {}

    async def report() -> dict[str, Any] | None:
        cached = drafting_performance.cached_report(wid)
        if cached is not None:
            return cached
        try:
            fresh = await asyncio.to_thread(
                nextjs_client.get_performance,
                wid,
                days=drafting_performance.PERFORMANCE_DAYS,
                limit=200,
            )
        except Exception:
            # error-reporting: log-only — best-effort enrichment of the drafting
            # bundle; get_performance reports the same route's failures
            logger.warning("[MCP get_post_context] performance unavailable", exc_info=True)
            return None
        drafting_performance.remember_report(wid, fresh)
        return fresh

    async def followers() -> dict[str, dict[str, Any]]:
        try:
            return await asyncio.to_thread(get_follower_summaries, ids)
        except Exception:
            # error-reporting: log-only — best-effort enrichment; the bundle
            # stands without follower counts
            logger.warning("[MCP get_post_context] follower summaries unavailable", exc_info=True)
            return {}

    perf, counts = await asyncio.gather(report(), followers())
    out: dict[str, dict[str, Any]] = {}
    for account in accounts:
        sid = account.get("id")
        if not sid:
            continue
        block = drafting_performance.account_performance(
            perf, sid, account.get("platform") or "", counts.get(sid), top=top
        )
        if block:
            out[sid] = block
    return out


async def _multi_account_context(wid: str, account_ids: list[str]) -> dict[str, Any]:
    """`get_post_context` for several accounts at once.

    Voice is the genuinely per-account half of drafting, and it was also the
    only half that could not be batched: a four-account campaign meant four
    calls, each one reaching a platform API through the Next.js app, before
    any copy was written.

    The per-account sample shrinks when several are asked for. Fifteen posts
    at six hundred characters is a comfortable bundle for one account and four
    times that is a large fraction of a host's context spent before the model
    writes a word — and the point of the sample is to hear the voice, which
    does not need every post.
    """
    from app.firestore.social_accounts import get_social_account

    wanted = [a for a in dict.fromkeys(account_ids) if isinstance(a, str) and a]
    if not wanted:
        return {"error": "account_ids must contain at least one social account ID."}

    workspace = await asyncio.to_thread(get_workspace, wid)
    if not workspace:
        return {"error": "Workspace not found."}

    fetched = await asyncio.gather(
        *[asyncio.to_thread(get_social_account, sid) for sid in wanted]
    )

    accounts: list[dict] = []
    unknown: list[str] = []
    for sid, account in zip(wanted, fetched):
        if not account or account.get("workspaceId") != wid or not account.get("isActive"):
            unknown.append(sid)
            continue
        accounts.append(account)

    if not accounts:
        return {
            "error": "No usable accounts.",
            "message": (
                "None of those account IDs are active in this workspace. "
                "Call list_social_accounts for the current IDs."
            ),
            "unknownAccountIds": unknown,
        }

    per_account = _CONTEXT_POST_COUNT if len(accounts) == 1 else _CONTEXT_POST_COUNT_MULTI
    posts_by_account, performance, timing = await asyncio.gather(
        _context_posts_for_accounts(wid, accounts, per_account),
        _performance_context(wid, accounts, top=drafting_performance.TOP_POSTS_MULTI),
        best_times.for_accounts(wid, [a["id"] for a in accounts]),
    )
    board_context = await asyncio.gather(
        *[_pinterest_board_context(wid, account) for account in accounts]
    )
    tier = await asyncio.to_thread(_cap_tier, get_user_id())
    cap_context = await asyncio.gather(*[_daily_cap_context(account, tier) for account in accounts])

    payload: dict[str, Any] = {
        "workspace": _workspace_block(wid, workspace),
        "accounts": [
            {
                "platform": account.get("platform", ""),
                "accountId": account["id"],
                "accountName": account.get("accountName", ""),
                "accountHandle": account.get("accountHandle", ""),
                "tokenHealthStatus": account.get("tokenHealthStatus") or "healthy",
                **boards,
                **cap,
                "recentPosts": posts_by_account.get(account["id"], []),
                **(
                    {"performance": perf}
                    if (perf := performance.get(account["id"]))
                    else {}
                ),
                **({"bestTimes": bt} if (bt := timing.get(account["id"])) else {}),
            }
            for account, boards, cap in zip(accounts, board_context, cap_context)
        ],
        "voiceReminder": (
            "Each account's recentPosts are ITS voice. Write a separate variant "
            "per account from its own list — never one body reused across them."
        ),
    }
    if unknown:
        payload["unknownAccountIds"] = unknown
    payload = await _stamp_connections(payload, wid, has_active_account=True)
    return await _with_first_draft_hint(payload, wid, has_active_account=True)


# `get_post_context` takes the whole bundle from the Next.js `post-context`
# route (`src/lib/posts/post-context.ts`): one call instead of the Firestore
# reads here plus a Next.js hop each for posts, performance, best times and
# boards. ON since 2026-10-23.
CONTEXT_VIA_NEXT = True


async def _post_context_via_next(wid: str, *, single_platform: str | None, **selection: Any) -> dict[str, Any]:
    body = {k: v for k, v in selection.items() if v is not None}
    try:
        answer = await asyncio.to_thread(nextjs_client.post_context, wid, actor_id=get_user_id(), **body)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP get_post_context] route failed: %s", e)
        return {"error": "Failed to load the drafting context."}
    except Exception:
        logger.exception("[MCP get_post_context] failed for workspace %s", wid)
        return {"error": "Failed to load the drafting context."}
    result = answer.get("result") or {}
    if "error" in result:
        return result
    if "accounts" not in result:
        platform = single_platform or (result.get("account") or {}).get("platform") or ""
        notice = platform_rules.media_first_notice(platform)
        if notice:
            result["mediaFirst"] = notice
    payload = await _stamp_connections(result, wid, has_active_account=True)
    return await _with_first_draft_hint(payload, wid, has_active_account=True)


@mcp.tool(annotations=_annot("Get post-drafting context", read_only=True, open_world=True))
@requires("read")
async def get_post_context(
    platform: str | None = None,
    account_id: str | None = None,
    account_ids: list[str] | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """The drafting bundle for one account, or several: workspace, account, and the account's recent posts.

    - `workspace`: name, website, logoUrl, brandVersion, timezone,
      preferredTimes, tagOutboundLinks.
    - `account`: id, name, handle, token health, `dailyPostCap` (posts per
      rolling 24h on the owner's plan, scheduled ones included), and for
      Pinterest its `boards`.
    - `recentPosts`: up to 15 of the account's published posts with their
      metrics. They are the account's voice. Empty means no history.
    - `performance`: what performed, from Antwork's measured metrics over 90
      days: `topPosts` (posts published through Antwork, best first by
      `rankedBy`, the metric that matters on that platform: saves on
      Instagram, link clicks on Pinterest, watch time on YouTube...) and
      `followers` (count, change). Lean on what the top posts share (topic,
      hook, format) when choosing what to write. Absent when nothing is
      measured yet.

    Args:
        platform: "linkedin", "x", "facebook", "instagram", "threads",
            "tiktok", "youtube", "pinterest" or "bluesky". Implied by `account_id`.
            With neither, the error lists the connected platforms and accounts.
        account_ids: Several accounts at once (a campaign): an `accounts`
            list, each with its own recent posts (fewer per account).
            Overrides `platform` / `account_id`.
        account_id: One account. Needed when the platform has several:
            otherwise `error: "account_ambiguous"` lists them.
        workspace_id: Workspace ID or name. Optional if user has only one
            workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    if CONTEXT_VIA_NEXT:
        if account_ids:
            return await _post_context_via_next(wid, single_platform=None, accountIds=list(account_ids))
        if platform is not None:
            err = _validate_platforms([platform])
            if err:
                return {"error": err}
        return await _post_context_via_next(
            wid, single_platform=platform, platform=platform, accountId=account_id
        )

    if account_ids:
        return await _multi_account_context(wid, account_ids)

    if platform is None and not account_id:
        # `platform` now has a schema default, so the SDK accepts a no-argument
        # call and this body runs. Answer it the way the workspace and account
        # ladders do: a readable error that carries the choices, so the model
        # retries in one hop instead of losing a round trip to a validation
        # failure. One account leaves nothing to choose, so it is the answer:
        # on 2026-10-18 a single-Facebook workspace got the error and retried.
        accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
        if len(accounts) != 1:
            return _connected_platforms_error(accounts)
        account_id = accounts[0]["id"]

    if platform is not None:
        err = _validate_platforms([platform])
        if err:
            return {"error": err}

    account = await asyncio.to_thread(_resolve_account_for_platform, wid, platform, account_id)
    if account.get("error"):
        return account
    platform = platform or account.get("platform", "")

    sid = account["id"]
    workspace = await asyncio.to_thread(get_workspace, wid)
    if not workspace:
        return {"error": "Workspace not found."}

    # The account's own recent posts ARE the voice. There is no stored profile
    # any more: the two-step prepare/save extraction it depended on ran end to
    # end only when triggered, and nothing triggered it except a model
    # choosing to take a three-round-trip detour mid-conversation. Handing over
    # the posts themselves removes the trigger problem entirely, and the model
    # reads voice from them better than a 10-field summary conveyed it.
    #
    # 15, not 3: three posts is enough to avoid repeating a theme and not
    # enough to imitate a voice. `engagementMetrics` rides along so the model
    # can weight the ones that actually worked.
    posts_by_account, performance, timing = await asyncio.gather(
        _context_posts_for_accounts(wid, [account], _CONTEXT_POST_COUNT),
        _performance_context(
            wid, [{**account, "platform": platform}], top=drafting_performance.TOP_POSTS
        ),
        best_times.for_accounts(wid, [sid]),
    )
    recent_posts = posts_by_account.get(sid, [])

    payload = {
        "workspace": _workspace_block(wid, workspace),
        "account": {
            "platform": platform,
            "accountId": sid,
            "accountName": account.get("accountName", ""),
            "accountHandle": account.get("accountHandle", ""),
            # Health flows through so the model can refuse to draft against an
            # account it'll fail to publish to. publish_post/schedule_post
            # hard-block on this; surfacing it here lets the LLM catch it earlier.
            "tokenHealthStatus": account.get("tokenHealthStatus") or "healthy",
            **(await _pinterest_board_context(wid, account)),
            **(await _daily_cap_context(
                {**account, "platform": platform},
                await asyncio.to_thread(_cap_tier, get_user_id()),
            )),
        },
        "recentPosts": recent_posts,
        **({"performance": performance[sid]} if sid in performance else {}),
        **({"bestTimes": timing[sid]} if sid in timing else {}),
        # Instagram, TikTok, YouTube and Pinterest only publish with media.
        # Raised here, before the copy is written, so the model asks the user
        # whether they have the image first rather than after N drafts.
        **(
            {"mediaFirst": notice}
            if (notice := platform_rules.media_first_notice(platform))
            else {}
        ),
    }
    # The account resolved above is active, so only the posts read is paid.
    payload = await _stamp_connections(payload, wid, has_active_account=True)
    return await _with_first_draft_hint(payload, wid, has_active_account=True)


# The stored counters beyond the four every platform row carries, in column
# order. Kept in step with CUMULATIVE_METRIC_FIELDS in
# src/lib/platforms/common/metrics-fetch.ts.
_EXTRA_METRIC_COLUMNS: tuple[str, ...] = (
    "reach", "saves", "clicks", "bookmarks",
    "linkClicks", "profileVisits", "follows", "watchTimeSeconds",
)

# Counters that mean the same act on every platform, so a cross-platform day
# total of each is a real quantity. `reach` is not one: distinct people on two
# platforms (or two posts) overlap.
_ADDITIVE_EXTRA_COLUMNS: tuple[str, ...] = tuple(f for f in _EXTRA_METRIC_COLUMNS if f != "reach")


_GET_PERFORMANCE_FIELDS: list[tuple[str, str]] = [
    ("postId", "STRING"),
    ("text", "STRING"),
    ("platform", "STRING"),
    ("goal", "STRING"),
    ("publishedAt", "TIMESTAMP"),
    ("likes", "INTEGER"),
    ("comments", "INTEGER"),
    ("shares", "INTEGER"),
    ("impressions", "INTEGER"),
    # What `impressions` counts for THIS row. Eight platforms write into that
    # one field and mean five different things by it: true impressions
    # (linkedin, x with elevated scope), views (threads/youtube/tiktok/
    # instagram), reach (facebook pages) and a rolling 30-day window
    # (pinterest). Bluesky has none at all, so its rows carry null. Without this the model has no way to know that adding two
    # rows together is meaningless.
    ("reachBasis", "STRING"),
    # Distinct people, where the platform reports it beside impressions/views
    # (linkedin, instagram, facebook). Never added to `impressions`.
    ("reach", "INTEGER"),
    ("saves", "INTEGER"),
    # Any click on the post (linkedin pages, facebook, pinterest).
    ("clicks", "INTEGER"),
    ("bookmarks", "INTEGER"),
    # Clicks through to the post's destination URL.
    ("linkClicks", "INTEGER"),
    ("profileVisits", "INTEGER"),
    # Followers gained from the post.
    ("follows", "INTEGER"),
    ("watchTimeSeconds", "INTEGER"),
    # watchTimeSeconds / views, only where reachBasis is "views".
    ("avgWatchTimeSeconds", "FLOAT"),
    ("totalEngagement", "INTEGER"),
    # Counters carried forward from an earlier failed read rather than measured
    # on this one. Comma-separated, empty when the row is clean.
    ("degraded", "STRING"),
    # Counters the platform has never released for this post, so their cell is
    # null rather than 0: Instagram and Threads views, reach, saves and shares
    # without the insights permission. Comma-separated.
    ("awaitingPermission", "STRING"),
]


# `get_performance` takes its table from the Next.js `performance-table` route
# (`src/lib/metrics/performance-table.ts`) instead of shaping the report here.
# ON since 2026-10-23.
PERFORMANCE_VIA_NEXT = True


@mcp.tool(annotations=_annot("Get performance summary", read_only=True))
@requires("read")
async def get_performance(
    limit: int = 30,
    days: int = 30,
    platform: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Lifetime engagement per published post, as a table, with totals per platform.

    `{schema, rows, rowCount, platformTotals}`, one row per post, with
    `totalEngagement` (likes+comments+shares) for ranking. Also reach, saves,
    clicks (any click), bookmarks, linkClicks (to the post's URL),
    profileVisits, follows (gained), watchTimeSeconds and
    avgWatchTimeSeconds. `impressions` means a different quantity per
    platform (impressions, views, reach, a rolling 30-day window), named by
    each row's `reachBasis`, so rows with different bases do not add or
    compare; `reach` never adds either. A blank cell is a metric the
    platform does not report for that post, not a zero. `degraded` lists
    counters carried forward from a failed read.

    Args:
        limit: Max rows to return (default 30, max 50).
        days: Posts published in the last N days (default 30, max 365).
        platform: Restrict to one platform.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    clamped = min(max(1, limit), 50)
    if PERFORMANCE_VIA_NEXT:
        try:
            table = await asyncio.to_thread(
                nextjs_client.performance_table,
                wid,
                actor_id=get_user_id(),
                days=min(max(1, days), 365),
                limit=clamped,
                platform=platform,
            )
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — refusal tier; the payload is the answer.
            return refusal.payload
        if table.pop("empty", False):
            payload = await _stamp_connections(table, wid)
            return await _with_first_draft_hint(payload, wid)
        return await _stamp_connections(table, wid)

    try:
        report = await asyncio.to_thread(
            nextjs_client.get_performance,
            wid,
            days=min(max(1, days), 365),
            platform=platform,
            limit=200,
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A machine-coded refusal from
        # the internal route is a product outcome, not a defect; the payload is
        # the answer. Re-emit it so the model reports the real reason.
        return refusal.payload

    rows = report.get("rows") or []
    if not rows:
        empty = _to_tabular(_GET_PERFORMANCE_FIELDS, [])
        payload = await _stamp_connections(
            {
                **empty,
                "platformTotals": [],
                "message": "No published posts with metrics in this period.",
            },
            wid,
        )
        # Only the empty branch: a row is a published post, which settles it.
        return await _with_first_draft_hint(payload, wid)

    def cell(row: dict[str, Any], field: str) -> Any:
        """A measured number, or None. Never a substituted zero."""
        c = (row.get("metrics") or {}).get(field) or {}
        return c.get("value") if c.get("state") == "measured" else None

    flat_rows: list[dict[str, Any]] = []
    for row in rows[:clamped]:
        impressions_cell = (row.get("metrics") or {}).get("impressions") or {}
        # The read model marks a field the platform has never released as
        # `awaiting_permission` (src/lib/metrics/build-cells.ts).
        awaiting = sorted(
            f for f, c in (row.get("metrics") or {}).items()
            if isinstance(c, dict) and c.get("state") == "awaiting_permission"
        )
        flat_rows.append({
            "postId": row.get("postId"),
            "text": row.get("text", ""),
            "platform": row.get("platform", "") or "",
            "goal": row.get("goal") or None,
            "publishedAt": row.get("publishedAt"),
            "likes": cell(row, "likes"),
            "comments": cell(row, "comments"),
            "shares": cell(row, "shares"),
            "impressions": cell(row, "impressions"),
            "reachBasis": impressions_cell.get("basis"),
            **{f: cell(row, f) for f in _EXTRA_METRIC_COLUMNS},
            "avgWatchTimeSeconds": row.get("avgWatchTimeSeconds"),
            "totalEngagement": row.get("engagement"),
            "degraded": ",".join(f for f in (row.get("degraded") or []) if f not in awaiting),
            "awaitingPermission": ",".join(awaiting),
        })

    payload = _to_tabular(_GET_PERFORMANCE_FIELDS, flat_rows)
    return await _stamp_connections(
        {
            **payload,
            "platformTotals": report.get("platforms") or [],
            "window": report.get("window"),
        },
        wid,
    )




_ENGAGEMENT_HISTORY_FIELDS: list[tuple[str, str]] = [
    ("date", "DATE"),
    ("platform", "STRING"),
    ("likes", "INTEGER"),
    ("comments", "INTEGER"),
    ("shares", "INTEGER"),
    ("impressions", "INTEGER"),
    # What `impressions` counts on this row — impressions / views / reach /
    # reach_30d. Without it a chart stacks unlike quantities on one axis.
    ("reachBasis", "STRING"),
    *[(f, "INTEGER") for f in _EXTRA_METRIC_COLUMNS],
    # Fields whose 0 on this row is an artefact, not a measurement: carried
    # forward from a failed read, or rebased because the counter changed
    # meaning. Comma-separated, null when the row is clean.
    ("degraded", "STRING"),
    # Fields this platform has not released to Antwork yet, shown as null:
    # Instagram and Threads views and shares without the insights
    # permission. Comma-separated, null when none.
    ("awaitingPermission", "STRING"),
]


# `get_engagement_history` reads its tables through the Next.js
# `engagement-history` route (`src/lib/metrics/engagement-history.ts`), the
# same function `GET /api/v1/analytics/daily` answers from, instead of
# `get_workspace_daily_metrics` / `get_post_metrics_history` here. ON since
# 2026-10-23, once that route was live on prd.
ENGAGEMENT_HISTORY_VIA_NEXT = True


@mcp.tool(annotations=_annot("Get engagement history", read_only=True))
@requires("read")
async def get_engagement_history(
    days: int | None = None,
    post_id: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Engagement earned per day, as a long-format table: one row per (date, platform), plus an "all" row per date.

    Columns: date, platform, likes, comments, shares, impressions, reachBasis,
    reach, saves, clicks, bookmarks, linkClicks, profileVisits, follows,
    watchTimeSeconds, degraded, awaitingPermission. A null is a day not
    measured or a field the platform does not report (draw a gap), a 0 is a
    measured zero. `reachBasis` names what `impressions` counts; different
    bases do not add, so the "all" row's impressions is null on a mixed day
    and its reach is always null. `degraded` marks zeros that are artefacts. Also returns
    `platformTotals`, `rangeTotals`, `startDate` / `endDate`. A `message`
    saying there is no daily data yet is the answer for any `days` value.

    `followers` is a second table, one row per (date, account): followers,
    dailyChange, approximate, unavailableReason (null followers, never 0).

    With `post_id`, one post instead: cumulative* and daily* columns per
    platform for every counter above, `spanDays` (a daily value can cover several days) and
    `unreadableFields`; without `days`, its whole history.

    Args:
        days: Trailing window in days (1–365, default 30). Includes today.
        post_id: One post's history instead of the workspace's.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    # `get_post_history` folded in here as `post_id`: no chat ever needed it,
    # and a second 1.6k-character description for the same question asked of
    # one post instead of all of them.
    if post_id:
        return await _post_engagement_history(post_id, days, workspace_id)
    if days is None:
        days = 30

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    if ENGAGEMENT_HISTORY_VIA_NEXT:
        try:
            payload = await asyncio.to_thread(
                nextjs_client.engagement_history, wid, actor_id=get_user_id(), days=days
            )
        except nextjs_client.InternalServerError as e:
            # error-reporting: log-only — the route reported its own failure.
            logger.error("[MCP get_engagement_history] route failed: %s", e)
            return {"error": f"Failed to fetch engagement history (days={days})."}
        except Exception as e:
            logger.error("[MCP get_engagement_history] Error: %s", e, exc_info=True)
            return {"error": f"Failed to fetch engagement history (days={days})."}
        return await _stamp_connections(payload, wid)

    try:
        data = await asyncio.to_thread(get_workspace_daily_metrics, wid, days=days)
    except Exception as e:
        logger.error("[MCP get_engagement_history] Error: %s", e, exc_info=True)
        return {"error": f"Failed to fetch engagement history (days={days})."}
    followers = await _follower_history_table(wid, days)

    series = data.get("series", [])
    platforms_list = data.get("platforms") or []

    if not series or not platforms_list:
        empty = _to_tabular(_ENGAGEMENT_HISTORY_FIELDS, [])
        return await _stamp_connections(
            {
                **empty,
                "workspaceId": wid,
                "days": data.get("days"),
                "startDate": data.get("startDate"),
                "endDate": data.get("endDate"),
                "platforms": platforms_list,
                "platformTotals": data.get("platformTotals") or {},
                # Nulls, not zeros: there is no data, which is not the
                # same claim as "the workspace earned nothing".
                "rangeTotals": data.get("rangeTotals") or {
                    "likes": None, "comments": None, "shares": None, "impressions": None,
                },
                "message": (
                    "No daily engagement data available yet for this workspace. "
                    "The daily rollup runs once per day — historical data accumulates from when "
                    "your posts started being tracked. Use get_performance for lifetime totals."
                ),
                "followers": followers,
            },
            wid,
        )

    basis_by_platform = data.get("basisByPlatform") or {}

    rows: list[dict[str, Any]] = []
    for day in series:
        date_key = day.get("date")
        platform_rows: list[dict[str, Any]] = []
        per_platform = day.get("platforms") or {}
        degraded_map = day.get("degraded") or {}
        rebased_map = day.get("rebased") or {}
        for platform_name in platforms_list:
            # None (not {}) when this platform has no entry for this day.
            m = per_platform.get(platform_name)
            artefacts = sorted(
                set(degraded_map.get(platform_name) or [])
                | set(rebased_map.get(platform_name) or [])
            )
            # A daily row holds deltas, not lifetime values, so "never
            # measured" cannot be told apart from "failed today" here. On the
            # platforms whose gap is a pending permission, a degraded 0 is
            # shown as null with the reason, rather than as a day nobody saw.
            withheld = (
                sorted(
                    f for f in (degraded_map.get(platform_name) or [])
                    if f in ("likes", "comments", "shares", "impressions", *_EXTRA_METRIC_COLUMNS)
                    and (_metric_or_none(m, f) or 0) == 0
                )
                if platform_name in UNMEASURED_RETRY_PLATFORMS
                else []
            )
            artefacts = [f for f in artefacts if f not in withheld]
            platform_rows.append({
                "date": date_key,
                "platform": platform_name,
                "likes": None if "likes" in withheld else _metric_or_none(m, "likes"),
                "comments": None if "comments" in withheld else _metric_or_none(m, "comments"),
                "shares": None if "shares" in withheld else _metric_or_none(m, "shares"),
                "impressions": None if "impressions" in withheld else _metric_or_none(m, "impressions"),
                "reachBasis": basis_by_platform.get(platform_name),
                **{
                    f: None if f in withheld else _metric_or_none(m, f)
                    for f in _EXTRA_METRIC_COLUMNS
                },
                "degraded": ", ".join(artefacts) if artefacts else None,
                "awaitingPermission": ", ".join(withheld) if withheld else None,
            })
        # The workspace-wide row keeps likes/comments/shares — those mean the
        # same thing on every platform, so they add. `impressions` does NOT:
        # daily-rollup writes null for it whenever the day spanned more than
        # one reach basis, and that null is carried here rather than repaired.
        # Summing LinkedIn impressions with TikTok views produces a number that
        # is not a quantity, which is the sum `get_performance` exists to refuse.
        rows.extend(platform_rows)
        totals = day.get("totals")
        # The extra counters are not in the rollup's `totals`, so the day's
        # figure is the sum of the platform rows above: only the fields that
        # add (never reach), null when no platform measured the field.
        extra_totals: dict[str, int | None] = {}
        for f in _ADDITIVE_EXTRA_COLUMNS:
            values = [r[f] for r in platform_rows if r.get(f) is not None]
            extra_totals[f] = sum(values) if values else None
        rows.append({
            "date": date_key,
            "platform": "all",
            **extra_totals,
            "reach": None,
            "likes": _metric_or_none(totals, "likes"),
            "comments": _metric_or_none(totals, "comments"),
            "shares": _metric_or_none(totals, "shares"),
            "impressions": _metric_or_none(totals, "impressions"),
            "reachBasis": None if day.get("mixedBases") else (
                next(iter(set(basis_by_platform.values())), None)
                if len(set(basis_by_platform.values())) == 1
                else None
            ),
            "degraded": None,
            "awaitingPermission": None,
        })

    payload = _to_tabular(_ENGAGEMENT_HISTORY_FIELDS, rows)
    return await _stamp_connections(
        {
            **payload,
            "workspaceId": wid,
            "days": data.get("days"),
            "startDate": data.get("startDate"),
            "endDate": data.get("endDate"),
            "platforms": platforms_list,
            "platformTotals": data.get("platformTotals") or {},
            "rangeTotals": data.get("rangeTotals") or {},
            "followers": followers,
        },
        wid,
    )


# The `followers` table in get_engagement_history: a separate table so the
# engagement rows above keep their own columns.
_FOLLOWER_HISTORY_FIELDS: list[tuple[str, str]] = [
    ("date", "DATE"),
    ("accountId", "STRING"),
    ("accountName", "STRING"),
    ("platform", "STRING"),
    # Null when the platform gave no count that day; see unavailableReason.
    ("followers", "INTEGER"),
    # Against the account's previous counted day in the window.
    ("dailyChange", "INTEGER"),
    # YouTube rounds subscriber counts to three significant figures.
    ("approximate", "BOOL"),
    ("unavailableReason", "STRING"),
]


async def _follower_history_table(wid: str, days: int) -> dict[str, Any]:
    """Daily follower counts per active account, as a `{schema, rows, rowCount}` table."""
    try:
        accounts = peek_social_accounts(wid)
        if accounts is None:
            accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
            cache_social_accounts(wid, accounts)
        rows = await asyncio.to_thread(get_workspace_follower_history, wid, accounts, days=days)
    except Exception:
        # error-reporting: log-only — a second table beside the engagement
        # rows; an empty one is returned and the engagement answer stands
        logger.warning("[MCP get_engagement_history] follower history unavailable", exc_info=True)
        rows = []
    return _to_tabular(_FOLLOWER_HISTORY_FIELDS, rows)


@mcp.tool(annotations=_annot("Get post by ID", read_only=True))
@requires("read")
async def get_post(post_id: str, workspace_id: str | None = None) -> dict[str, Any]:
    """One post in full: text, account, status, schedule, media, links, and for a published post its lifetime metrics.

    `metricCells` holds each metric (likes, comments, shares, impressions,
    reach, saves, clicks, bookmarks, linkClicks, profileVisits, follows,
    watchTimeSeconds) with whether it was measured (a 0 the platform
    reported vs a field it does not report). The text is current
    even if the user edited it in the web composer (`editUrl`; `mediaUrl`
    and `settingsUrl` open its media picker and platform settings).
    Per-day history is get_engagement_history(post_id=...).

    Args:
        post_id: The post ID.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    if POST_READS_VIA_NEXT:
        return await _get_post_via_next(post_id, workspace_id)
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    # Verify user has access to the post's workspace
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    post.update(_post_links(user_wid, post.get("id") or post_id))
    options_block = platform_settings.describe(post)
    if options_block:
        post["platformOptions"] = options_block
    # One copy of the metrics. The raw Firestore row (`platformMetrics`, and
    # `metrics` summed from it) cannot tell "measured zero" from "this
    # platform has no such field" — the fetchers write both. Next.js owns the
    # table that tells them apart, so a published post carries its cells, and
    # the raw `metrics` only when the cells could not be read.
    post.pop("platformMetrics", None)
    if post.get("status") == "published":
        try:
            result = await asyncio.to_thread(nextjs_client.post_metrics, user_wid, post_id)
            if isinstance(result, dict) and result.get("metrics"):
                post["metricCells"] = result["metrics"]
                post["metricsFetchedAt"] = result.get("fetchedAt")
                post.pop("metrics", None)
                post.pop("metricsUpdatedAt", None)
        except Exception:
            # error-reporting: log-only — best-effort enrichment. The post
            # itself is the answer; missing metrics render as no metrics.
            logger.warning("[MCP get_post] metric enrichment failed", exc_info=True)
    else:
        # A draft or scheduled post has no engagement to report.
        post.pop("metrics", None)
        post.pop("metricsUpdatedAt", None)
    return await _stamp_connections(post, user_wid)


async def _get_post_via_next(post_id: str, workspace_id: str | None) -> dict[str, Any]:
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid:
        return {"error": "Post not found."}
    try:
        read = await asyncio.to_thread(
            nextjs_client.read_post, user_wid, actor_id=get_user_id(), post_id=post_id
        )
    except nextjs_client.InternalRefusal:
        # error-reporting: log-only — a post this workspace does not have.
        return {"error": "Post not found."}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP get_post] route failed: %s", e)
        return {"error": "Failed to read the post."}
    except Exception:
        logger.exception("[MCP get_post] failed for post %s", post_id)
        return {"error": "Failed to read the post."}
    post = (await asyncio.to_thread(_signed_posts, [read["post"]]))[0]
    post.update(_post_links(user_wid, post.get("id") or post_id))
    options_block = platform_settings.describe(post)
    if options_block:
        post["platformOptions"] = options_block
    post.pop("platformMetrics", None)
    if post.get("status") == "published":
        cells = read.get("metricCells")
        if isinstance(cells, dict) and cells.get("metrics"):
            post["metricCells"] = cells["metrics"]
            post["metricsFetchedAt"] = cells.get("fetchedAt")
            post.pop("metrics", None)
            post.pop("metricsUpdatedAt", None)
    else:
        post.pop("metrics", None)
        post.pop("metricsUpdatedAt", None)
    return await _stamp_connections(post, user_wid)


_POST_HISTORY_FIELDS: list[tuple[str, str]] = [
    ("date", "DATE"),
    ("platform", "STRING"),
    ("cumulativeLikes", "INTEGER"),
    ("cumulativeComments", "INTEGER"),
    ("cumulativeShares", "INTEGER"),
    ("cumulativeImpressions", "INTEGER"),
    ("dailyLikes", "INTEGER"),
    ("dailyComments", "INTEGER"),
    ("dailyShares", "INTEGER"),
    ("dailyImpressions", "INTEGER"),
    *[(f"cumulative{f[0].upper()}{f[1:]}", "INTEGER") for f in _EXTRA_METRIC_COLUMNS],
    *[(f"daily{f[0].upper()}{f[1:]}", "INTEGER") for f in _EXTRA_METRIC_COLUMNS],
    ("spanDays", "INTEGER"),
    ("unreadableFields", "STRING"),
    # Never released by the platform, so the cumulative and daily cells are
    # null rather than 0 (Instagram/Threads without the insights permission).
    ("awaitingPermission", "STRING"),
]


async def _post_engagement_history(
    post_id: str,
    days: int | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """`get_engagement_history(post_id=...)`: one post's per-day metrics, long format."""
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid

    if ENGAGEMENT_HISTORY_VIA_NEXT:
        try:
            payload = await asyncio.to_thread(
                nextjs_client.engagement_history, wid, actor_id=get_user_id(), days=days, post_id=post_id
            )
        except nextjs_client.InternalRefusal:
            # error-reporting: log-only — deleted between the two reads.
            return {"error": "Post not found."}
        except nextjs_client.InternalServerError as e:
            # error-reporting: log-only — the route reported its own failure.
            logger.error("[MCP get_engagement_history post_id] route failed: %s", e)
            return {"error": f"Failed to load history for post {post_id}."}
        except Exception as e:
            logger.error("[MCP get_engagement_history post_id] Error: %s", e, exc_info=True)
            return {"error": f"Failed to load history for post {post_id}."}
        return await _stamp_connections(payload, wid)

    try:
        history = await asyncio.to_thread(get_post_metrics_history, post_id, days=days)
    except Exception as e:
        logger.error("[MCP get_engagement_history post_id] Error: %s", e, exc_info=True)
        return {"error": f"Failed to load history for post {post_id}."}

    if history is None:
        return {"error": "Post not found."}

    if not history:
        empty = _to_tabular(_POST_HISTORY_FIELDS, [])
        return await _stamp_connections(
            {
                **empty,
                "postId": post_id,
                "workspaceId": wid,
                "days": days,
                "message": (
                    "No daily metrics history available yet for this post. "
                    "Snapshots accumulate from when the cron starts tracking the post — "
                    "use get_post for the latest lifetime metrics in the meantime."
                ),
            },
            wid,
        )

    rows: list[dict[str, Any]] = []
    for day in history:
        date_key = day.get("date")
        cumulative = day.get("cumulative") or {}
        deltas = day.get("deltas") or {}
        platform_names = set(cumulative.keys()) | set(deltas.keys())
        for platform_name in sorted(platform_names):
            c = cumulative.get(platform_name) or {}
            d = deltas.get(platform_name) or {}
            rows.append({
                "date": date_key,
                "platform": platform_name,
                "cumulativeLikes": _metric_or_none(c, "likes"),
                "cumulativeComments": _metric_or_none(c, "comments"),
                "cumulativeShares": _metric_or_none(c, "shares"),
                "cumulativeImpressions": _metric_or_none(c, "impressions"),
                "dailyLikes": _metric_or_none(d, "likes"),
                "dailyComments": _metric_or_none(d, "comments"),
                "dailyShares": _metric_or_none(d, "shares"),
                "dailyImpressions": _metric_or_none(d, "impressions"),
                **{f"cumulative{f[0].upper()}{f[1:]}": _metric_or_none(c, f) for f in _EXTRA_METRIC_COLUMNS},
                **{f"daily{f[0].upper()}{f[1:]}": _metric_or_none(d, f) for f in _EXTRA_METRIC_COLUMNS},
                "spanDays": (day.get("spanDays") or {}).get(platform_name, 1),
                "unreadableFields": ",".join((day.get("unreadableFields") or {}).get(platform_name, [])) or None,
                "awaitingPermission": ",".join((day.get("awaitingPermissionFields") or {}).get(platform_name, [])) or None,
            })

    payload = _to_tabular(_POST_HISTORY_FIELDS, rows)
    return await _stamp_connections(
        {
            **payload,
            "postId": post_id,
            "workspaceId": wid,
            "days": days,
        },
        wid,
    )


# ---------------------------------------------------------------------------
# Write tools
# ---------------------------------------------------------------------------


DRAFT_NOT_SCHEDULED_NEXT_STEP = (
    "Not scheduled yet: this is a draft, and scheduled_for only proposed a "
    "time. If the user asked to schedule, call schedule_post(post_id, "
    "scheduled_for) now. Never tell the user it is scheduled until "
    "schedule_post succeeds."
)

# An undated draft used to end on nothing, and the conversation could end with
# it there. The server instructions say what
# comes next, but by the draft they are far back in the context.
DRAFT_SAVED_NEXT_STEP = (
    "Saved as a draft: nothing is scheduled or published. Show the user the "
    "text and editUrl, then ask whether to schedule it (schedule_post with a "
    "time) or publish it now (publish_post). Call either only after they say yes."
)

ACCOUNT_HEALTH_DRAFT_MESSAGE = (
    "The target account needs to be reconnected before this draft "
    "can be published. Share the reauthUrl from the warning with "
    "the user, then wait for confirmation before calling "
    "publish_post / schedule_post — both will refuse until the "
    "account is healthy."
)


async def _draft_one_post(
    wid: str,
    *,
    text: str,
    account_id: str,
    hashtags: list[str] | None,
    goal: str | None,
    parsed_schedule: datetime | None,
    scheduled_for: str | None,
    campaign_id: str | None,
    user_tags: list[dict] | None,
    media_urls: list[str] | None = None,
    pinterest_board_id: str | None = None,
    platform_options: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """One draft, bound to one account.

    Shared by `create_post` and `create_campaign`, so a fan-out and a single
    draft cannot drift apart: same account and health checks, same Firestore
    write, same `post_created` event, same media and character notices coming
    back. Each caller then adds what is its own — the voice reminder and the
    connection stamp for `create_post`, the campaign envelope for
    `create_campaign`.

    Returns either an `{"error": ...}` payload or the post's core fields.
    """
    from app.firestore.social_accounts import get_social_account

    account = await asyncio.to_thread(get_social_account, account_id)
    if not account or account.get("workspaceId") != wid or not account.get("isActive"):
        return {
            "error": (
                f"Social account '{account_id}' not found in this workspace, "
                "or it has been disconnected. Call list_social_accounts to "
                "find the right account ID."
            )
        }
    platform = account.get("platform", "")
    if platform not in VALID_PLATFORMS:
        return {"error": f"Account is bound to an unknown platform: {platform!r}"}

    # Into the text, so they publish and count toward the limit (YouTube keeps
    # them as video tags). See app/mcp/hashtags.py.
    text, hashtags = fold_for_platform(platform, text, hashtags)

    # A company tag given by its LinkedIn Page URL becomes the Page's URN and
    # exact name, which is what LinkedIn needs to link it. See linkedin_mentions.
    tags = await linkedin_mentions.resolve_user_tags(wid, account_id, platform, text, user_tags)
    if tags.get("error"):
        return tags
    user_tags = tags["userTags"]

    board_id = (pinterest_board_id or "").strip() or None
    platform_metadata: dict[str, dict[str, Any]] | None = None
    if board_id:
        if platform != "pinterest":
            return {"error": "pinterest_board_id only applies to a Pinterest account."}
        board_problem = await pinterest_boards.validate_board_choice(wid, account_id, board_id)
        if board_problem:
            return board_problem
        platform_metadata = {account_id: {"boardId": board_id}}

    settings = platform_settings.normalize(platform, platform_options)
    if settings.get("error"):
        return settings
    chosen ={k: v for k, v in settings["patch"].items() if v is not None}
    if chosen:
        platform_metadata = platform_metadata or {account_id: {}}
        platform_metadata[account_id].update(chosen)

    # Fill what the model left unset from the account's last published post
    # (board, YouTube visibility/category/kids). Reported back as
    # `prefilledSettings` so the model can say so rather than surprise anyone.
    prefilled = post_defaults.defaults_for(
        account, (platform_metadata or {}).get(account_id)
    )
    if prefilled.get("boardId") and await pinterest_boards.validate_board_choice(
        wid, account_id, prefilled["boardId"]
    ):
        # The remembered board is gone on Pinterest: let the usual board
        # question happen instead of pinning to a dead id.
        prefilled.pop("boardId")
    if prefilled:
        platform_metadata = platform_metadata or {account_id: {}}
        platform_metadata[account_id].update(prefilled)

    # Soft-warn (don't block) when the target account is unhealthy. Drafting
    # itself is safe — the user can still edit the copy — but the model should
    # surface the reconnect prompt now so we don't waste a turn drafting only
    # to hard-block at publish/schedule.
    health_issues = await _check_account_health(wid, account_id)
    needs_reconnect = [
        i for i in health_issues if i.get("issue") in ("needs_reconnect", "pending_payment")
    ]

    try:
        post_id = await asyncio.to_thread(
            create_draft_post,
            workspace_id=wid,
            owner_id=get_user_id(),
            text=text,
            account_id=account_id,
            platform=platform,
            campaign_id=campaign_id,
            hashtags=hashtags,
            goal=goal,
            scheduled_for=parsed_schedule,
            user_tags=user_tags,
            media_urls=media_urls,
            platform_metadata=platform_metadata,
        )

        await analytics.capture_async(
            distinct_id=get_user_id(),
            event=events.POST_CREATED,
            properties={
                "via": "mcp",
                "platform": platform,
                "workspace_id": wid,
                "post_id": post_id,
                # Always a draft: `scheduled_for` here only proposes a time.
                # These used to say "scheduled" whenever a time was passed.
                "status": "draft",
                "scheduled": False,
                "has_proposed_time": bool(parsed_schedule),
                "char_count": len(text or ""),
                "has_campaign": bool(campaign_id),
            },
            set_once_properties={"first_post_at": datetime.now(timezone.utc).isoformat()},
        )

        result: dict[str, Any] = {
            "success": True,
            "postId": post_id,
            "workspaceId": wid,
            "text": text,
            "accountId": account_id,
            "platform": platform,
            "accountName": account.get("accountName", ""),
            "accountHandle": account.get("accountHandle", ""),
            "hashtags": hashtags or [],
            "status": "draft",
            "scheduled": False,
            **_post_links(wid, post_id),
            **_draft_links(wid, post_id),
            **_char_limit_info(platform, text),
        }
        if campaign_id:
            result["campaignId"] = campaign_id
        if user_tags:
            result["userTags"] = user_tags
        if platform_metadata:
            result["platformMetadata"] = platform_metadata
        if prefilled:
            result["prefilledSettings"] = {
                "values": prefilled,
                "message": (
                    "These settings were carried over from this account's last "
                    "published post. Mention them; the user can change them at "
                    "`settingsUrl` or ask you to."
                ),
            }
        options_block = platform_settings.describe(
            {"platform": platform, "accountId": account_id, "platformMetadata": platform_metadata}
        )
        if options_block:
            result["platformOptions"] = options_block
        if goal:
            result["goal"] = goal
        if scheduled_for:
            result["scheduledFor"] = scheduled_for
            # The date is a proposal. On 2026-09-25 a Cursor session created a
            # draft with a time, the user was left believing it was booked, and
            # the time passed with nothing sent. Say it in the response the
            # model reads, not only in the docstring.
            result["nextStep"] = DRAFT_NOT_SCHEDULED_NEXT_STEP
        if media_urls:
            result["mediaUrls"] = media_urls
        # Platform media rules, surfaced at draft time. create_post takes no
        # media (it's attached afterwards) and the web app lets a draft exist
        # without it too — posts/create only hard-fails when `!isDraft`. So
        # this doesn't block; it puts the requirement in the model's context at
        # the moment it drafts, instead of two tool calls later when
        # publish_post refuses. Before this, a text-only TikTok draft looked
        # completely fine here and failed minutes after publish, inside a Cloud
        # Task, where the answer reached nobody.
        media_notice = platform_rules.draft_media_notice(platform, media_urls or [])
        if media_notice:
            # The user-facing step that unblocks it, with the link that opens
            # the post's media picker. Nested in the notice so create_campaign's
            # rows carry it unchanged, and so it never collides with the
            # top-level `nextStep` a dated draft gets.
            media_notice["mediaUrl"] = result.get("mediaUrl")
            media_notice["nextStep"] = platform_rules.media_next_step(
                platform, result.get("mediaUrl")
            )
            result["mediaRequired"] = media_notice
        settings_notice = platform_rules.draft_settings_notice(
            platform,
            {"accountId": account_id, "platformMetadata": platform_metadata},
            result.get("settingsUrl"),
        )
        if settings_notice:
            result["settingsRequired"] = settings_notice
        if platform == "pinterest":
            effective_board = board_id or prefilled.get("boardId")
            if effective_board:
                result["pinterestBoardId"] = effective_board
            board_notice = await pinterest_boards.draft_board_notice(
                wid, account_id, effective_board
            )
            if board_notice:
                result["pinterestBoard"] = board_notice
        # The platform's media table (formats, sizes, counts), only where it
        # decides something now: the platform requires media, or this draft
        # carries some. On a text post to X or LinkedIn it was ~800 bytes the
        # model had no use for.
        rules = platform_rules.media_rules_for(platform)
        if rules and (media_notice or media_urls):
            result["platformMediaRules"] = rules
        title_notice = platform_rules.derived_title_notice(
            platform, text, has_explicit_title=bool(chosen.get("title"))
        )
        if title_notice:
            result["derivedTitle"] = title_notice
        mention_notice = platform_rules.draft_mention_notice(platform, text, user_tags)
        if mention_notice:
            result["mentions"] = mention_notice
        # Only when the draft could go out as it stands: anything above that
        # blocks a publish carries its own next step, and this one would
        # contradict it.
        blocked = (
            media_notice
            or settings_notice
            or result.get("pinterestBoard")
            or needs_reconnect
            or (mention_notice or {}).get("blocksPublish")
        )
        if "nextStep" not in result and not blocked:
            result["nextStep"] = DRAFT_SAVED_NEXT_STEP

        if needs_reconnect:
            result["accountHealthWarnings"] = needs_reconnect
            result["accountHealthMessage"] = ACCOUNT_HEALTH_DRAFT_MESSAGE

        return result
    except Exception as e:
        logger.error("[MCP draft] Error: %s", e, exc_info=True)
        return {"error": "Failed to create post."}


# Draft writes — `create_post`, its `variants` and `create_campaign` — go
# through the Next.js `drafts` route (`createPosts`, with the checks of
# `src/lib/posts/draft-input.ts` and the hints of `assessPost`) instead of
# `_draft_one_post` above. ON since the route reached prd (2026-10-22); the
# old path goes in PR 5.
DRAFT_WRITES_VIA_NEXT = True

_DRAFT_FAILED = "Failed to create post."


def _draft_spec(
    *,
    text: str,
    account_id: str,
    hashtags: list[str] | None,
    goal: str | None,
    user_tags: list[dict] | None,
    pinterest_board_id: str | None = None,
    platform_options: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """One draft as the `drafts` route takes it: the tool's arguments, parsed, not checked."""
    spec: dict[str, Any] = {"accountId": account_id, "text": text or ""}
    if hashtags is not None:
        spec["hashtags"] = hashtags
    if goal:
        spec["goal"] = goal
    if user_tags is not None:
        spec["userTags"] = user_tags
    if pinterest_board_id is not None:
        spec["pinterestBoardId"] = pinterest_board_id
    if platform_options is not None:
        spec["platformOptions"] = platform_options
    return spec


def _iso_for_next(when: datetime) -> str:
    """`scheduled_for` as the route parses it. A naive time is UTC, as Firestore stored it."""
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    return when.isoformat()


#: Route row fields copied onto the draft result as they come.
_DRAFT_ROW_KEYS = (
    "characterCount", "characterLimit", "charactersRemaining", "overLimit",
    "characterLimitWarning", "userTags", "platformMetadata", "prefilledSettings",
    "platformOptions", "mediaRequired", "settingsRequired", "pinterestBoardId",
    "pinterestBoard", "platformMediaRules", "derivedTitle", "mentions",
)


def _draft_result_from_row(
    wid: str,
    row: dict[str, Any],
    *,
    spec: dict[str, Any],
    scheduled_for: str | None,
    campaign_id: str | None,
    media_urls: list[str] | None,
    needs_reconnect: list[dict],
) -> dict[str, Any]:
    """The `drafts` route's row for one created draft, as `_draft_one_post` returned it.

    The route owns what was stored and what the post still needs; the links,
    the next step and the account-health warning stay here, with the reads
    and the instructions they come from.
    """
    post_id = row["postId"]
    result: dict[str, Any] = {
        "success": True,
        "postId": post_id,
        "workspaceId": wid,
        "text": row["text"],
        "accountId": row["accountId"],
        "platform": row["platform"],
        "accountName": row.get("accountName", ""),
        "accountHandle": row.get("accountHandle", ""),
        "hashtags": row.get("hashtags") or [],
        "status": "draft",
        "scheduled": False,
        **_post_links(wid, post_id),
        **_draft_links(wid, post_id),
    }
    result.update({k: row[k] for k in _DRAFT_ROW_KEYS if k in row})
    if campaign_id:
        result["campaignId"] = campaign_id
    if spec.get("goal"):
        result["goal"] = spec["goal"]
    if scheduled_for:
        result["scheduledFor"] = scheduled_for
        result["nextStep"] = DRAFT_NOT_SCHEDULED_NEXT_STEP
    if media_urls:
        result["mediaUrls"] = media_urls
    # Only when the draft could go out as it stands. `blocked` is what the
    # route's readiness checks found; a board question and an account to
    # reconnect are the two blockers it does not judge.
    blocked = row.get("blocked") or row.get("pinterestBoard") or needs_reconnect
    if "nextStep" not in result and not blocked:
        result["nextStep"] = DRAFT_SAVED_NEXT_STEP
    if needs_reconnect:
        result["accountHealthWarnings"] = needs_reconnect
        result["accountHealthMessage"] = ACCOUNT_HEALTH_DRAFT_MESSAGE
    return result


async def _draft_posts_via_next(
    wid: str,
    specs: list[dict[str, Any]],
    *,
    parsed_schedule: datetime | None,
    scheduled_for: str | None,
    campaign_id: str | None,
    media_urls: list[str] | None = None,
    first_must_succeed: bool = False,
) -> list[dict[str, Any]] | dict[str, Any]:
    """Several `_draft_one_post`s in one call to the Next.js `drafts` route.

    Returns one entry per spec in order, each a draft result or its
    `{"error": ...}` payload, or a whole-request refusal (a dict). With
    `first_must_succeed` a refused first draft comes back alone, and nothing
    was written. One `requestId` per tool call, so a retry after a timeout
    returns the drafts already written instead of writing them twice.
    """
    failed = [{"error": _DRAFT_FAILED} for _ in specs]
    try:
        answer = await asyncio.to_thread(
            nextjs_client.create_drafts,
            wid,
            specs,
            owner_id=get_user_id(),
            request_id=str(uuid.uuid4()),
            campaign_id=campaign_id,
            media_urls=media_urls,
            scheduled_for=_iso_for_next(parsed_schedule) if parsed_schedule else None,
            first_must_succeed=first_must_succeed,
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. `media_not_in_library` and
        # `too_many_posts` are the product refusing the request; the payload
        # is the answer.
        return refusal.payload
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route already filed the $exception
        # (`api.internal.create_drafts`); exc_info here would file a second one.
        logger.error("[MCP draft] drafts route failed (%s): %s", e.status_code, e)
        return failed
    except Exception as e:
        logger.error("[MCP draft] Error: %s", e, exc_info=True)
        return failed

    health: dict[str, list[dict]] = {}
    out: list[dict[str, Any]] = []
    for spec, row in zip(specs, answer.get("posts") or []):
        if row.get("status") != "created":
            out.append({k: v for k, v in row.items() if k not in ("status", "accountId")})
            continue
        account_id = row["accountId"]
        if account_id not in health:
            # Soft-warn (don't block) when the account is unhealthy, as
            # `_draft_one_post` does: the model surfaces the reconnect prompt now.
            issues = await _check_account_health(wid, account_id)
            health[account_id] = [
                i for i in issues if i.get("issue") in ("needs_reconnect", "pending_payment")
            ]
        out.append(
            _draft_result_from_row(
                wid,
                row,
                spec=spec,
                scheduled_for=scheduled_for,
                campaign_id=campaign_id,
                media_urls=media_urls,
                needs_reconnect=health[account_id],
            )
        )
    return out


@mcp.tool(annotations=_annot("Create draft post"))
@requires("write")
async def create_post(
    text: str,
    account_id: str,
    hashtags: list[str] | str | None = None,
    goal: str | None = None,
    scheduled_for: str | None = None,
    campaign_id: str | None = None,
    user_tags: list[dict] | None = None,
    pinterest_board_id: str | None = None,
    platform_options: dict[str, Any] | None = None,
    variants: list[str] | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Save ONE draft for ONE social account. Nothing is sent: schedule_post or publish_post does that.

    Several versions for the same account are one call: `text` is version A,
    `variants` up to 3 more, each its own draft. One idea on several accounts
    is create_campaign. The result carries `characterCount` /
    `characterLimit` (`overLimit` when the text cannot publish), and, when
    they apply: `mediaRequired` (TikTok and YouTube need a video, Instagram
    and Pinterest an image or video), `derivedTitle` (YouTube takes the first
    100 characters unless `platform_options.title` is set), `settingsRequired`
    (TikTok's audience is chosen by the user at `settingsUrl`) and
    `pinterestBoard`.

    Args:
        text: Post copy. @handle links by itself on X, Threads, Instagram (max 20 per caption), TikTok, YouTube and Bluesky (full handle, e.g. @name.bsky.social); on Facebook and Pinterest it stays plain text; on LinkedIn it links only with `user_tags`.
        account_id: Social-account id (from list_social_accounts), not a platform name.
        hashtags: Appended to the text as #tags, counted in its limit (YouTube: video tags). A list or comma/space-separated string.
        goal: e.g. "Educate", "Engage", "Promote", "Entertain".
        scheduled_for: ISO 8601. Proposes a time on the draft; only schedule_post schedules.
        campaign_id: Add this draft to an existing campaign.
        user_tags: LinkedIn company: [{company: "<its LinkedIn Page URL>"}] with "@<Company name>" in the text; Antwork finds the Page and links its exact name. LinkedIn people can't be looked up, only the user's own connected accounts. Instagram people on the media: [{username, platform: "instagram", type: "photo_tag", x, y (0-1 from left/top), mediaIndex (carousel photo, 0-based)}]; a photo needs x/y (centre if omitted), a reel takes the username only, a story either. Tagged accounts must be public.
        pinterest_board_id: Pinterest only, from `boards` in get_post_context. Omitted = the account's first board.
        platform_options: Only what the user asked for. Instagram: publishType ("timeline" | "story"), postToGrid. Facebook: publishType ("timeline" | "story"; a story is one photo or one video, its text is not shown). Pinterest: pinTitle (≤100), link (the pin's destination URL, https). YouTube: privacyStatus ("public" | "unlisted" | "private"), title (≤100), categoryId (e.g. "22", "28"), madeForKids. TikTok settings are set by the user at `settingsUrl`, not here.
        variants: Up to 3 alternative versions for the same account.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    if not account_id or not isinstance(account_id, str):
        return {"error": "account_id is required. Call list_social_accounts to find the right one."}

    alt_texts = _normalize_variant_texts(text, variants)
    if isinstance(alt_texts, dict):
        return alt_texts
    if alt_texts and not campaign_id:
        campaign_id = f"camp-{uuid.uuid4().hex[:12]}"

    hashtags = _normalize_hashtags(hashtags)

    parsed_schedule = None
    if scheduled_for:
        try:
            parsed_schedule = datetime.fromisoformat(scheduled_for)
        except ValueError:
            # error-reporting: log-only — refusal tier. The model passed a
            # malformed date; the returned message is how it learns to retry.
            return {"error": "Invalid scheduled_for format. Use ISO 8601."}

    draft_input = {
        "account_id": account_id,
        "hashtags": hashtags,
        "goal": goal,
        "user_tags": user_tags,
        "pinterest_board_id": pinterest_board_id,
        "platform_options": platform_options,
    }
    alternatives: list[dict[str, Any]] | None = None
    if DRAFT_WRITES_VIA_NEXT:
        # Every version in one call. The first must be saved for the others
        # to be: variants of a post that could not be drafted are not drafted.
        drafted = await _draft_posts_via_next(
            wid,
            [_draft_spec(text=t, **draft_input) for t in [text, *alt_texts]],
            parsed_schedule=parsed_schedule,
            scheduled_for=scheduled_for,
            campaign_id=campaign_id,
            first_must_succeed=True,
        )
        if isinstance(drafted, dict):
            return drafted
        result, alternatives = drafted[0], drafted[1:]
    else:
        result = await _draft_one_post(
            wid,
            text=text,
            parsed_schedule=parsed_schedule,
            scheduled_for=scheduled_for,
            campaign_id=campaign_id,
            **draft_input,
        )
    if result.get("error"):
        return result

    # Brand-voice safety net. Every draft MUST be written in THIS account's
    # voice — the happy path loads the account's recent posts via
    # get_post_context first, but the model sometimes skips that and drafts
    # off-voice from memory. There's no reliable per-conversation server
    # state to hard-block on (context is per-request; user_id spans all
    # conversations), so instead we attach a reminder to this response —
    # unavoidably in context at draft time — and tell the model to
    # self-check and redraft if the copy is off.
    result["voiceReminder"] = (
        "This account's voice is its own recent posts (get_post_context). A "
        "draft written without them, or that does not sound like them, can be "
        "deleted (delete_post) and redrafted."
    )
    if alt_texts:
        if alternatives is None:
            alternatives = [
                await _draft_one_post(
                    wid,
                    text=alt,
                    parsed_schedule=parsed_schedule,
                    scheduled_for=scheduled_for,
                    campaign_id=campaign_id,
                    **draft_input,
                )
                for alt in alt_texts
            ]
        result["variants"] = _variant_entries(result, alt_texts, alternatives)
    return await _stamp_connections(result, wid)


_MAX_POST_VARIANTS = 3
_VARIANT_LABELS = "ABCD"


def _normalize_variant_texts(text: str, variants: Any) -> list[str] | dict[str, Any]:
    """The alternative versions worth drafting, or a refusal the model can fix.

    Blank entries and exact repeats of another version are dropped rather than
    refused: a repeat would be a second draft nobody can tell apart from the
    first, and the model sending one is not worth failing the whole call over.
    """
    if variants is None:
        return []
    if isinstance(variants, str):
        variants = [variants]
    if not isinstance(variants, list):
        return {"error": "variants must be a list of alternative post texts."}
    seen = {(text or "").strip()}
    out: list[str] = []
    for v in variants:
        if not isinstance(v, str):
            continue
        key = v.strip()
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(v)
    if len(out) > _MAX_POST_VARIANTS:
        return {
            "error": "too_many_variants",
            "message": (
                f"Pass at most {_MAX_POST_VARIANTS} variants (four versions "
                "counting `text`). More than that is a list to read, not a "
                "choice to make."
            ),
        }
    return out


def _variant_entries(
    primary: dict[str, Any],
    alt_texts: list[str],
    drafted: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Every version of a post, A first, from the alternatives' draft results.

    Each alternative is its own draft, the same path as version A. One failing
    does not unwind the others: A already exists, and a version that could not
    be saved is reported in its own slot.
    """
    entries: list[dict[str, Any]] = [{**_variant_entry(primary), "label": "A"}]
    for i, (alt, result) in enumerate(zip(alt_texts, drafted), start=1):
        label = _VARIANT_LABELS[i]
        if result.get("error"):
            entries.append({"label": label, "text": alt, "error": result["error"]})
            continue
        entries.append({**_variant_entry(result), "label": label})
    return entries


def _variant_entry(draft: dict[str, Any]) -> dict[str, Any]:
    """One version's own fields and links, nothing account-wide."""
    keep = (
        "postId", "workspaceId", "text", "accountId", "platform",
        "accountName", "accountHandle", "hashtags", "status", "campaignId",
        "goal", "scheduledFor", "userTags", "characterCount", "characterLimit",
        "charactersRemaining", "editUrl", "mediaUrl", "settingsUrl",
    )
    return {k: draft[k] for k in keep if k in draft}



# A published post is history. The web app refuses to edit one
# (`/api/posts/update`); these tools did not, so an edit "succeeded" on our copy
# while the live post kept its old text, and the model then re-published it
# into `post_already_published` three times (prd, 2026-10-12). Same code as the
# publish/schedule routes so the model reads one message for one situation.
def _published_post_refusal(post: dict[str, Any], post_id: str) -> dict[str, Any] | None:
    if post.get("status") != "published":
        return None
    return {
        "error": "post_already_published",
        "message": (
            "This post is already published and cannot be edited here. Changes "
            "would not reach the live post; to post a revised version, create a "
            "new post."
        ),
        "postId": post_id,
    }



# `update_post` writes through the Next.js `update-post` route (`updatePost`,
# the composer's edit) instead of `firestore.posts.update_post` plus the
# schedule / unschedule calls. ON since the route reached prd (2026-10-22);
# the old path goes in PR 5.
UPDATE_WRITES_VIA_NEXT = True

#: The character block the route measures on the saved text.
_CHAR_KEYS = ("characterCount", "characterLimit", "charactersRemaining", "overLimit", "characterLimitWarning")

#: The notices the route reads off the saved post, passed through as they come.
_UPDATE_NOTICE_KEYS = ("publishBlocker", "pinterestBoardCreated", "platformOptions", "derivedTitle", "mentions", "pinterestBoard")


def _utc_iso(value: str) -> str:
    """An ISO 8601 time with its offset; a naive one is UTC, as Cloud Run's clock reads it."""
    when = datetime.fromisoformat(value)
    return (when if when.tzinfo else when.replace(tzinfo=timezone.utc)).isoformat()


async def _update_post_via_next(
    post: dict[str, Any],
    wid: str,
    post_id: str,
    *,
    reschedule: bool,
    text: str | None,
    account_id: str | None,
    hashtags: list[str] | None,
    goal: str | None,
    status: str | None,
    scheduled_for: str | None,
    campaign_id: str | None,
    pinterest_board_id: str | None,
    platform_options: dict[str, Any] | None,
) -> dict[str, Any]:
    """`update_post` through the Next.js `update-post` route.

    The tool keeps what is about the call: the post lookup, the scope it
    already checked, the account rebind's refusal, and the account health a
    schedule needs (a read that mints reconnect links). The route folds the
    hashtags, checks the board and the settings, creates a `newBoardName`
    board, runs the dispatch guards, writes, and schedules or unschedules;
    this maps its answer onto the result the tool has always returned.
    """
    if reschedule:
        health = await _account_health_refusal(
            wid, account_id or _post_account_id(post), verb="schedule"
        )
        if health:
            return await _stamp_connections({**health, "postId": post_id}, wid)

    failed = {"error": "Failed to update post."}
    try:
        answer = await asyncio.to_thread(
            nextjs_client.update_post,
            wid,
            post_id,
            actor_id=get_user_id(),
            text=text,
            hashtags=hashtags,
            accountId=account_id,
            goal=goal,
            campaignId=campaign_id,
            # Scheduling, rescheduling or re-committing is one `scheduled` with
            # its time; `draft` moves a scheduled post back (its task cancelled).
            status="scheduled" if reschedule else status,
            scheduledFor=_utc_iso(scheduled_for) if reschedule and scheduled_for else None,
            pinterestBoardId=pinterest_board_id,
            platformOptions=platform_options,
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier: the route declined a
        # malformed call with a code, and the payload is the answer.
        return {**refusal.payload, "postId": post_id}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route already filed the $exception
        # (`api.internal.update_post`); exc_info here would file a second one.
        logger.error("[MCP update_post] update-post route failed (%s): %s", e.status_code, e)
        message = str(e)
        return {"error": message} if message.startswith("Updated other fields") else failed
    except Exception as e:
        logger.error("[MCP update_post] Error: %s", e, exc_info=True)
        return failed

    if "refused" in answer:
        refused = answer["refused"]
        return await _stamp_connections(refused, wid) if answer.get("guard") else refused

    try:
        updated_fields = [
            k for k, v in {
                "text": answer.get("text"), "account_id": account_id,
                "hashtags": answer.get("hashtags"), "goal": goal, "status": status,
                "scheduled_for": scheduled_for if reschedule else None,
                "campaign_id": campaign_id,
                "pinterest_board_id": answer.get("pinterestBoardId"),
                "platform_options": platform_options or None,
            }.items() if v is not None
        ]
        fresh = await asyncio.to_thread(get_post_by_id, post_id) or {}
        response = {
            "success": True,
            "postId": post_id,
            "updatedFields": updated_fields,
            **{
                k: v for k, v in fresh.items()
                if k not in ("id", "metrics", "platformMetrics", "metricsUpdatedAt")
            },
            **{k: answer[k] for k in _CHAR_KEYS if k in answer},
            **_post_links(wid, post_id),
            **{k: answer[k] for k in _UPDATE_NOTICE_KEYS if answer.get(k)},
        }
        return await _stamp_connections(response, wid)
    except Exception as e:
        logger.error("[MCP update_post] Error: %s", e, exc_info=True)
        return failed


@mcp.tool(name="update_post", annotations=_annot("Update post", destructive=True, open_world=True))
@requires("write")
async def update_post_tool(
    post_id: str,
    text: str | None = None,
    account_id: str | None = None,
    hashtags: list[str] | str | None = None,
    goal: str | None = None,
    status: str | None = None,
    scheduled_for: str | None = None,
    campaign_id: str | None = None,
    pinterest_board_id: str | None = None,
    platform_options: dict[str, Any] | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Change a draft or scheduled post; returns it as saved, with its links. A published post cannot be edited.

    `account_id` moves the post to another account (its platform follows).
    The same idea on another account with its own copy is a new draft.

    Args:
        post_id: The post ID to update.
        text: New post text.
        account_id: A different social account id to publish to.
        hashtags: Appended to the text as #tags, counted in its limit (YouTube: video tags). A list or comma/space-separated string.
        goal: Updated goal.
        status: "draft" or "scheduled".
        scheduled_for: ISO 8601 datetime for scheduling. Scheduling or moving the time needs the publish scope.
        campaign_id: Grouping id shared by related drafts.
        pinterest_board_id: Pinterest only, an id from `boards` in get_post_context.
        platform_options: Settings to change, merged into the post's own (keys as in create_post); null resets one to the platform default. Pinterest also takes newBoardName, which creates that board and sets it. TikTok settings are set by the user at `settingsUrl`.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    from app.firestore.social_accounts import get_social_account

    # Resolve workspace from the post itself
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid
    refusal = _published_post_refusal(post, post_id)
    if refusal:
        return refusal
    if status and status not in VALID_STATUSES:
        return {"error": f"Invalid status. Must be one of: {sorted(VALID_STATUSES)}"}

    # Determine whether the scheduled time actually changed. Without this,
    # every edit to a scheduled post's text/hashtags re-mints Cloud Tasks
    # via the Next.js endpoint — a 1–3s user-visible round-trip on every
    # save, even when only the body changed. Compare datetimes (not raw
    # strings) so ISO format variations (Z vs +00:00, with/without ms) don't
    # cause spurious reschedules. On parse failure, fall back to "reschedule"
    # so we never silently skip a real change.
    reschedule_needed = False
    if scheduled_for is not None:
        existing_iso = post.get("scheduledFor") if isinstance(post, dict) else None
        try:
            new_dt = datetime.fromisoformat(scheduled_for)
        except (ValueError, TypeError):
            # error-reporting: log-only — refusal tier, same as create_post.
            return {"error": "Invalid scheduled_for format. Use ISO 8601."}
        if existing_iso:
            try:
                existing_dt = datetime.fromisoformat(existing_iso)
                # Align timezone-awareness so naive vs aware compare doesn't crash.
                if new_dt.tzinfo is None and existing_dt.tzinfo is not None:
                    existing_dt = existing_dt.replace(tzinfo=None)
                elif new_dt.tzinfo is not None and existing_dt.tzinfo is None:
                    existing_dt = existing_dt.replace(tzinfo=new_dt.tzinfo)
                reschedule_needed = existing_dt != new_dt
            except (ValueError, TypeError):
                # error-reporting: log-only — deliberate fail-safe. An
                # unparseable stored date reschedules rather than risk
                # silently skipping a real change.
                reschedule_needed = True
        else:
            reschedule_needed = True

    # A status of `scheduled` is a commitment: it consumes plan quota and needs a
    # Cloud Task. Both live behind the Next.js schedule endpoint, so route there
    # even when the time did not move. Writing it directly here used to skip both,
    # producing a post that showed as scheduled and never published.
    # Moving a scheduled post back to draft is not a plain status write: the
    # Cloud Task minted when it was scheduled is still queued, and a status
    # flip alone leaves it to publish at the old time anyway. Route through
    # Next.js, which cancels the task and clears `cloudTaskName` — the same
    # sequence the web app's own "Move to draft" has always run.
    unschedules_post = status == "draft" and post.get("status") == "scheduled"

    commits_post = status in ("scheduled", "published")
    if commits_post and not reschedule_needed:
        stored_iso = post.get("scheduledFor") if isinstance(post, dict) else None
        stored_dt = None
        if stored_iso:
            try:
                stored_dt = datetime.fromisoformat(stored_iso)
            except (ValueError, TypeError):
                # error-reporting: log-only — an unparseable stored date is
                # handled by the refusal just below, which tells the model to
                # pass an explicit scheduled_for.
                stored_dt = None

        # The schedule endpoint rejects a past time, and an old draft's stored
        # `scheduledFor` is usually its creation instant. Refuse here with a code
        # the model can act on rather than letting that surface as a bare 400.
        now = datetime.now(timezone.utc)
        if stored_dt is not None and stored_dt.tzinfo is None:
            stored_dt = stored_dt.replace(tzinfo=timezone.utc)
        if stored_dt is None or stored_dt <= now:
            return {
                "error": "scheduled_time_required",
                "message": (
                    "This post has no usable future scheduled time, so it cannot "
                    "be scheduled. Call update_post again with an explicit "
                    "scheduled_for (ISO 8601, in the future)."
                ),
                "postId": post_id,
            }

        scheduled_for = stored_dt.isoformat()
        reschedule_needed = True

    # Anything that queues the post for a platform (scheduling a draft, moving
    # a scheduled post's time, re-committing `status="scheduled"`) goes through
    # the same Next.js schedule endpoint schedule_post uses, so it needs the
    # same `publish` scope. Checked before any write or board creation, so a
    # `write`-only token is refused with nothing changed. Moving a scheduled
    # post back to draft only takes work out of the queue and stays `write`.
    if reschedule_needed:
        require_scope("publish")

    # Re-bind to a new social account if requested. Resolve here so we can
    # also stash the platform alongside the accountId in update_post.
    new_platform: str | None = None
    if account_id is not None:
        account = await asyncio.to_thread(get_social_account, account_id)
        if not account or account.get("workspaceId") != wid or not account.get("isActive"):
            return {
                "error": (
                    f"Social account '{account_id}' not found in this workspace, "
                    "or it has been disconnected."
                )
            }
        new_platform = account.get("platform", "") or None
        if new_platform not in VALID_PLATFORMS:
            return {"error": f"Account is bound to an unknown platform: {new_platform!r}"}

    # Same coercion as create_post: a flattened list must not cost the edit.
    # `None` survives as `None`, which is this tool's "leave it alone".
    hashtags = _normalize_hashtags(hashtags)

    if UPDATE_WRITES_VIA_NEXT:
        return await _update_post_via_next(
            post,
            wid,
            post_id,
            reschedule=reschedule_needed,
            text=text,
            account_id=account_id,
            hashtags=hashtags,
            goal=goal,
            status=status,
            scheduled_for=scheduled_for,
            campaign_id=campaign_id,
            pinterest_board_id=pinterest_board_id,
            platform_options=platform_options,
        )

    # The board belongs to the account the post will be bound to after this
    # call, so validate against that one. Written as a field-level merge so the
    # composer's other Pinterest settings for the account survive.
    target_account = account_id or post.get("accountId") or ""
    target_platform = new_platform or post.get("platform") or ""

    # Hashtags fold into the text (the new text, else the stored one), as in
    # create_post; a tag the text already carries is not added again.
    if hashtags is not None:
        base = text if text is not None else (post.get("text") or "")
        folded, hashtags = fold_for_platform(target_platform, base, hashtags)
        if text is not None or folded != base:
            text = folded
    board_id = (pinterest_board_id or "").strip() or None
    metadata_patch: dict[str, dict[str, Any]] | None = None
    if board_id:
        if target_platform != "pinterest":
            return {"error": "pinterest_board_id only applies to a Pinterest post."}
        board_problem = await pinterest_boards.validate_board_choice(wid, target_account, board_id)
        if board_problem:
            return {**board_problem, "postId": post_id}
        metadata_patch = {target_account: {"boardId": board_id}}

    settings = platform_settings.normalize(target_platform, platform_options, allow_actions=True)
    if settings.get("error"):
        return {
            **settings,
            "postId": post_id,
            "settingsUrl": _post_edit_url(wid, post_id, "settings"),
        }
    # A Pinterest `newBoardName`: the composer's "Create board", made after
    # every setting above passed, so a refused edit leaves no board behind.
    created_board: dict[str, Any] | None = None
    new_board_name = settings.get(platform_settings.NEW_BOARD_KEY)
    if new_board_name:
        if board_id:
            return {
                "error": (
                    "pinterest_board_id and platform_options.newBoardName both name "
                    "a board. Pass one of them."
                ),
                "postId": post_id,
            }
        created = await pinterest_boards.create_board(wid, target_account, new_board_name)
        if created.get("error"):
            return {**created, "postId": post_id}
        created_board = created["board"]
        board_id = created_board["id"]
        metadata_patch = {target_account: {"boardId": board_id}}
    if settings["patch"]:
        metadata_patch = metadata_patch or {target_account: {}}
        metadata_patch[target_account].update(settings["patch"])


    # Rescheduling goes straight to the Next.js schedule endpoint, so it has to
    # pass the same gate schedule_post runs first: a date picker once
    # committed a post over the character limit, or with no video for
    # TikTok, which then failed inside a Cloud Task at a time nobody watched.
    # Checked against the post as it will be after this edit, before any write.
    if reschedule_needed:
        candidate = dict(post)
        if text is not None:
            candidate["text"] = text
            candidate["content"] = {**(post.get("content") or {}), "text": text}
        if account_id is not None:
            candidate["accountId"] = account_id
            candidate["platform"] = new_platform
        if metadata_patch:
            merged = dict(post.get("platformMetadata") or {})
            for acc, fields in metadata_patch.items():
                merged[acc] = {
                    k: v
                    for k, v in {**(merged.get(acc) or {}), **fields}.items()
                    if v is not None
                }
            candidate["platformMetadata"] = merged
        refusal = await _campaign_dispatch_guards(candidate, wid, verb="schedule", full=True)
        if refusal:
            return await _stamp_connections({**refusal, "postId": post_id}, wid)

    try:
        # First, write all field updates EXCEPT scheduled_for when we're going
        # to reschedule. The Next.js schedule endpoint owns Cloud Tasks state,
        # the "scheduled" status flip and the quota check — calling it again
        # here would double-write.
        await asyncio.to_thread(
            update_post,
            post_id=post_id,
            updated_by=get_user_id(),
            text=text,
            account_id=account_id,
            platform=new_platform,
            campaign_id=campaign_id,
            hashtags=hashtags,
            goal=goal,
            status=None if (commits_post or reschedule_needed or unschedules_post) else status,
            scheduled_for=None,
            platform_metadata_patch=metadata_patch,
        )

        if unschedules_post:
            try:
                await asyncio.to_thread(nextjs_client.unschedule_post, wid, post_id)
            except nextjs_client.InternalRefusal as refusal:
                # error-reporting: log-only — refusal tier, same as the
                # reschedule path below.
                return {**refusal.payload, "postId": post_id}
            except Exception as task_err:
                logger.error(
                    "[MCP update_post] Unschedule failed: %s", task_err, exc_info=True
                )
                return {
                    "error": (
                        "Updated other fields but failed to unschedule: "
                        f"{task_err}"
                    )
                }

        # Only round-trip through the Next.js schedule endpoint when the time
        # actually moved — otherwise we'd recreate identical Cloud Tasks on
        # every text-only edit.
        if reschedule_needed:
            try:
                await asyncio.to_thread(
                    nextjs_client.schedule_post, wid, post_id, scheduled_for
                )
            except nextjs_client.InternalRefusal as refusal:
                # error-reporting: log-only — refusal tier. A plan limit declining
                # a request is a product outcome, not a defect.
                # Re-emit the payload so the model can tell the user precisely
                # what happened instead of retrying against a wall.
                return {**refusal.payload, "postId": post_id}
            except Exception as task_err:
                logger.error("[MCP update_post] Reschedule failed: %s", task_err, exc_info=True)
                return {
                    "error": (
                        f"Updated other fields but failed to reschedule: {task_err}"
                    )
                }

        updated_fields = [
            k for k, v in {
                "text": text, "account_id": account_id, "hashtags": hashtags,
                "goal": goal, "status": status,
                "scheduled_for": scheduled_for if reschedule_needed else None,
                "campaign_id": campaign_id,
                "pinterest_board_id": board_id,
                "platform_options": platform_options or None,
            }.items() if v is not None
        ]
        # Return the freshly persisted post so the model does not need a
        # second get_post round-trip after every save.
        fresh = await asyncio.to_thread(get_post_by_id, post_id) or {}
        response = {
            "success": True,
            "postId": post_id,
            "updatedFields": updated_fields,
            # `postId` above is the id; an editable post has no metrics yet.
            **{
                k: v for k, v in fresh.items()
                if k not in ("id", "metrics", "platformMetrics", "metricsUpdatedAt")
            },
            **_char_limit_info(fresh.get("platform", ""), fresh.get("text", "")),
            **_post_links(wid, post_id),
        }
        # Warn, don't block — the same call as posts/update, which collects
        # these into `validationWarnings` and saves the post anyway. Matters
        # most when `account_id` moved the post to a platform with stricter
        # media rules than the one it was drafted for.
        blocker = _publish_blockers(fresh)
        if blocker:
            response["publishBlocker"] = blocker
        if created_board:
            response["pinterestBoardCreated"] = created_board
        options_block = platform_settings.describe(fresh)
        if options_block:
            response["platformOptions"] = options_block
        title_notice = platform_rules.derived_title_notice(
            fresh.get("platform", ""),
            fresh.get("text", ""),
            has_explicit_title=_has_explicit_youtube_title(fresh),
        )
        if title_notice:
            response["derivedTitle"] = title_notice
        mention_notice = platform_rules.draft_mention_notice(
            fresh.get("platform", ""), fresh.get("text", ""), fresh.get("userTags")
        )
        if mention_notice:
            response["mentions"] = mention_notice
        # Only when this edit moved the post onto a Pinterest account: ordinary
        # edits should not cost a Pinterest round trip each.
        if account_id is not None and new_platform == "pinterest":
            board_notice = await pinterest_boards.draft_board_notice(
                wid, account_id, pinterest_boards.chosen_board_id(fresh)
            )
            if board_notice:
                response["pinterestBoard"] = board_notice
        return await _stamp_connections(response, wid)
    except Exception as e:
        logger.error("[MCP update_post] Error: %s", e, exc_info=True)
        return {"error": "Failed to update post."}


@mcp.tool(name="delete_post", annotations=_annot("Delete post", destructive=True, open_world=True))
@requires("write")
async def delete_post_tool(
    post_id: str,
    delete_from_platforms: bool | list[str] | None = None,
    preserve_analytics: bool | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Delete a post. Drafts and scheduled posts are removed; a published post is hidden but keeps its metrics history unless `preserve_analytics=false`.

    Args:
        post_id: The post ID to delete.
        delete_from_platforms: True also deletes it from every platform it
            was published to; a list of platform names limits that to those.
            TikTok has no delete API. Omitted, the live posts stay.
        preserve_analytics: Published posts only; defaults to true.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid
    try:
        user_id = get_user_id()
        result = await asyncio.to_thread(
            nextjs_client.delete_post,
            wid,
            post_id,
            delete_from_platforms=delete_from_platforms,
            preserve_analytics=preserve_analytics,
            user_id=user_id,
        )
        response = {"success": True, "postId": post_id, **result}
        # Instagram and TikTok offer no delete for these connections, so the
        # cascade reports them instead of queueing a task that could only fail.
        unsupported = result.get("platformDeletionUnsupported") or []
        if unsupported:
            names = " and ".join(
                (platform_rules.PLATFORM_MEDIA_RULES.get(p) or {}).get("displayName", p)
                for p in unsupported
            )
            response["platformDeletionNote"] = (
                f"Antwork cannot delete posts from {names}. The post is removed "
                f"from Antwork but is still live on {names}; it has to be "
                "removed in that platform's own app."
            )
        return await _stamp_connections(response, wid)
    except Exception as e:
        logger.error("[MCP delete_post] Error: %s", e, exc_info=True)
        return {"error": f"Failed to delete post {post_id}."}


async def _wait_for_publish_completion(
    post_id: str,
    target_platforms: list[str],
    *,
    timeout_seconds: float = 25.0,
    poll_interval: float = 1.5,
) -> dict[str, Any]:
    """Poll Firestore until the target platform's `platformStatus` entry
    reaches a terminal `status` (`success` or `failed`). Single-account posts
    only have one entry, but the helper still accepts a list for symmetry.

    Times out gracefully so the agent gets at least a partial answer when a
    publish is genuinely slow — the caller surfaces a `pending` flag.
    """
    from time import monotonic

    from app.firestore.client import get_db

    deadline = monotonic() + timeout_seconds
    db = get_db()

    def _read_status() -> dict[str, Any]:
        doc = db.collection("posts").document(post_id).get()
        if not doc.exists:
            return {}
        return (doc.to_dict() or {}).get("platformStatus") or {}

    last_status: dict[str, Any] = {}
    while True:
        last_status = await asyncio.to_thread(_read_status)
        terminal = sum(
            1
            for p in target_platforms
            if isinstance(last_status.get(p), dict)
            and last_status[p].get("status") in ("success", "failed")
        )
        if terminal >= len(target_platforms):
            return {"complete": True, "platformStatus": last_status}
        if monotonic() >= deadline:
            return {"complete": False, "platformStatus": last_status}
        await asyncio.sleep(poll_interval)


def _format_publish_results(
    platform_status: dict[str, Any],
    target_platforms: list[str],
) -> tuple[dict[str, Any], list[str]]:
    """Flatten the raw `platformStatus` map into a tool-response shape and
    collect every live URL surfaced by the publish flow.
    """
    formatted: dict[str, Any] = {}
    all_urls: list[str] = []

    for p in target_platforms:
        entry = platform_status.get(p)
        if not isinstance(entry, dict):
            formatted[p] = {"status": "pending"}
            continue

        status = entry.get("status", "pending")
        out: dict[str, Any] = {"status": status}

        if status == "success":
            top_url = entry.get("publishedUrl")
            if top_url:
                out["url"] = top_url
                if top_url not in all_urls:
                    all_urls.append(top_url)
        elif status == "failed":
            if entry.get("errorMessage"):
                out["error"] = entry["errorMessage"]
            if entry.get("actionableAdvice"):
                out["advice"] = entry["actionableAdvice"]

        formatted[p] = out

    return formatted, all_urls


# ---------------------------------------------------------------------------
# Dispatch — publish_post / schedule_post, for one post or several
# ---------------------------------------------------------------------------
#
# A campaign is N independent post documents sharing a `campaignId`. Each still
# binds to exactly one account, gets its own Cloud Task and fails on its own.
# What batching adds is that one tool call can dispatch the whole set.
#
# One tool per verb (2026-10-16). `schedule_campaign` / `publish_campaign`
# were the batched twins of these two, and a model had to know which of four
# to pick; now each takes `post_ids` or `campaign_id`, and a single id keeps
# the exact single-post contract (top-level refusal codes, which
# `mcp_results` reads to classify outcomes).
#
# Why batching matters: `publish_post` waits for the platform to answer — it
# polls for up to `_PUBLISH_POLL_TIMEOUT` seconds. Four sequential calls is
# four times that, past most hosts' tool timeout. The batch fires all N at
# once and runs ONE polling loop that reads every document per tick, so a
# four-account publish costs what a one-account publish costs.

#: Above this a "campaign" is a bulk operation with different failure
#: characteristics, and the poll loop stops being cheap.
_MAX_CAMPAIGN_POSTS = 10

#: Seconds publish_post waits for the platform before answering `pending`.
_PUBLISH_POLL_TIMEOUT = 25.0

RETRY_QUEUED_MESSAGE = (
    "This post had failed to publish. It was requeued and goes out in about "
    "a minute; get_post shows the outcome."
)


# The dispatch guards on the post itself (character limit, text, media, video
# length, TikTok audience) run in the Next.js publish-post / schedule-post /
# retry-post routes (`dispatch-guards.ts`), which refuse with the same payloads.
# ON means the tools stop running their own copy and keep only account health;
# the route's refusal comes back as `InternalRefusal`. ON since those routes
# reached prd (2026-10-22); the old checks go in PR 5.
GUARDS_VIA_NEXT = True

#: The codes those guards answer with, wherever they run. The TikTok two are
#: the route asking for the user's choices on a TikTok post, or TikTok saying
#: the creator cannot post right now.
_GUARD_CODES = frozenset({
    "over_character_limit", "text_required", "media_required",
    "unsupported_media", "video_too_long", "tiktok_privacy_required",
    "tiktok_choices_needed", "tiktok_creator_unavailable",
})


def _tiktok_settings_by_post(
    tiktok_settings: dict[str, Any] | None, post_ids: list[str]
) -> dict[str, dict[str, Any]] | dict[str, Any]:
    """`tiktok_settings` per post id, or a refusal.

    One post takes the settings themselves; several take them keyed by post
    id, so each TikTok post carries its own answers. Only routed here: the
    Next.js route checks them against the creator's live options.
    """
    if not tiktok_settings:
        return {}
    if not isinstance(tiktok_settings, dict):
        return {"error": "invalid_arguments", "message": "tiktok_settings must be an object."}
    if post_ids and set(tiktok_settings) <= set(post_ids) and all(
        isinstance(v, dict) for v in tiktok_settings.values()
    ):
        return {"byPost": tiktok_settings}
    if len(post_ids) == 1:
        return {"byPost": {post_ids[0]: tiktok_settings}}
    return {
        "error": "invalid_arguments",
        "message": (
            "With several posts, tiktok_settings is keyed by post id: "
            "{\"<post_id>\": {privacyLevel, ...}}, each with that post's own answers."
        ),
    }


async def _queue_publish(wid: str, post_id: str, settings: dict[str, Any] | None) -> Any:
    extra = {"tiktok_settings": settings} if settings is not None else {}
    return await asyncio.to_thread(nextjs_client.publish_post, wid, post_id, **extra)


async def _queue_schedule(
    wid: str, post_id: str, scheduled_for: str, settings: dict[str, Any] | None
) -> Any:
    extra = {"tiktok_settings": settings} if settings is not None else {}
    return await asyncio.to_thread(nextjs_client.schedule_post, wid, post_id, scheduled_for, **extra)


def _is_guard_refusal(entry: dict[str, Any]) -> bool:
    return entry.get("status") == "refused" and entry.get("error") in _GUARD_CODES


async def _campaign_dispatch_guards(
    post: dict, wid: str, *, verb: str, full: bool = False
) -> dict | None:
    """The checks every dispatch runs first: publish, schedule, retry, reschedule.

    Character limit, then platform rules, then account health — in that order,
    because the cheapest and most likely failure should be the one reported.
    Returns a ready-to-return refusal, or None when the post can go.

    With `GUARDS_VIA_NEXT` the Next.js route checks the post, so only account
    health runs here, unless `full`: `update_post`'s old path writes the edit
    before it schedules, so it must refuse before the write itself.
    """
    if GUARDS_VIA_NEXT and not full:
        return await _account_health_refusal(wid, _post_account_id(post), verb=verb)
    char_info = _char_limit_info(post.get("platform") or "", dispatch_text(post))
    if char_info.get("overLimit"):
        return {
            "error": "over_character_limit",
            "message": char_info["characterLimitWarning"],
            **char_info,
        }

    blocker = _publish_blockers(post)
    if blocker:
        return blocker

    return await _account_health_refusal(wid, _post_account_id(post), verb=verb)


async def _account_health_refusal(wid: str, account_id: str | None, *, verb: str) -> dict | None:
    """The dispatch guard that stays in the agent: can the target account post?

    A read that mints reconnect links, so it is the MCP layer's. The checks on
    the post itself run in Next.js once the switches move them there.
    """
    health_issues = await _check_account_health(wid, account_id)
    if pending_refusal := _pending_payment_refusal(health_issues, verb):
        return pending_refusal
    if health_issues:
        return {
            "error": "account_needs_reconnect",
            "message": (
                f"Cannot {verb}: the target account is missing or needs to be "
                "reconnected. The reauthUrl in `issues` fixes it."
            ),
            "issues": health_issues,
        }
    return None


def _place_guard_refusals(
    results: list[dict], early: list[dict | str], answered: list[dict]
) -> list[dict]:
    """Put each post's early outcome into `results`, in post order; return the rest.

    `early` holds retries and refusals, and a post id where a post went to
    its route. A route's dispatch-guard refusal takes that post's place, which
    is where the refusal sat when the guards ran in the tool; every other
    answer is returned, in order, for the caller to report after them.
    """
    guard_refused = {e["postId"]: e for e in answered if _is_guard_refusal(e)}
    for entry in early:
        if isinstance(entry, str):
            if entry in guard_refused:
                results.append(guard_refused[entry])
        else:
            results.append(entry)
    return [e for e in answered if e["postId"] not in guard_refused]


def _dispatch_ids(post_ids: list[str] | None, post_id: str | None) -> list[str]:
    """`post_ids` plus the `post_id` alias, deduplicated, in the order given."""
    ids: list[str] = []
    for pid in [*(post_ids or []), post_id]:
        pid = pid.strip() if isinstance(pid, str) else ""
        if pid and pid not in ids:
            ids.append(pid)
    return ids


async def _single_target(
    post_id: str, workspace_id: str | None
) -> tuple[dict, str] | dict[str, Any]:
    """`(post, wid)` for a single-post dispatch, or the not-found refusal."""
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    return post, user_wid


async def _resolve_campaign_targets(
    wid: str,
    post_ids: list[str] | None,
    campaign_id: str | None,
) -> tuple[list[dict], list[dict]] | dict:
    """The posts a batched dispatch applies to.

    Accepts explicit `post_ids` or a `campaign_id` to look them up. A post
    that cannot be found is reported as its own failed entry rather than
    aborting the batch, because one bad ID should not cancel three healthy
    posts.

    Returns `(posts, failures)` or an error dict when there is nothing to act on.
    """
    ids = [pid for pid in (post_ids or []) if isinstance(pid, str) and pid]
    if campaign_id and not ids:
        listed = await asyncio.to_thread(
            get_workspace_posts, wid, limit=_MAX_CAMPAIGN_POSTS + 1, campaign_id=campaign_id
        )
        ids = [p["id"] for p in listed]
        if not ids:
            return {"error": f"No posts found for campaign {campaign_id!r} in this workspace."}

    if not ids:
        return {"error": "Pass post_ids (or post_id), or a campaign_id whose posts to act on."}
    if len(ids) > _MAX_CAMPAIGN_POSTS:
        return {
            "error": "too_many_posts",
            "message": (
                f"One call covers at most {_MAX_CAMPAIGN_POSTS} posts. "
                "Split the set and call again."
            ),
        }

    fetched = await asyncio.gather(*[asyncio.to_thread(get_post_by_id, pid) for pid in ids])
    posts: list[dict] = []
    failures: list[dict] = []
    for pid, post in zip(ids, fetched):
        if not post or post.get("workspaceId") != wid:
            failures.append({"postId": pid, "status": "not_found", "error": "Post not found."})
            continue
        posts.append(post)
    return posts, failures


async def _wait_for_campaign_completion(
    post_platforms: dict[str, str],
    *,
    timeout_seconds: float = _PUBLISH_POLL_TIMEOUT,
    poll_interval: float = 1.5,
) -> dict[str, dict[str, Any]]:
    """Poll every post in one loop, reading them all per tick.

    The single-post helper reads one document every 1.5s. Running it N times
    over would be N times the reads AND N times the wall clock. `get_all`
    fetches the whole set in one round trip, so N posts cost one publish's
    worth of both.

    Returns `{postId: platformStatus}` — partial when the deadline passes,
    which the caller reports as `pending` rather than as failure.
    """
    from time import monotonic

    from app.firestore.client import get_db

    deadline = monotonic() + timeout_seconds
    db = get_db()
    post_ids = list(post_platforms)

    def _read_all() -> dict[str, dict[str, Any]]:
        refs = [db.collection("posts").document(pid) for pid in post_ids]
        out: dict[str, dict[str, Any]] = {}
        for snap in db.get_all(refs):
            if snap.exists:
                out[snap.id] = (snap.to_dict() or {}).get("platformStatus") or {}
        return out

    while True:
        statuses = await asyncio.to_thread(_read_all)
        done = sum(
            1
            for pid, platform in post_platforms.items()
            if isinstance(statuses.get(pid, {}).get(platform), dict)
            and statuses[pid][platform].get("status") in ("success", "failed")
        )
        if done >= len(post_platforms) or monotonic() >= deadline:
            return statuses
        await asyncio.sleep(poll_interval)


async def _retry_failed(post: dict, wid: str) -> dict[str, Any]:
    """Requeue a post whose publish failed, through the same guards as a publish.

    Was `retry_failed_post` until 2026-10-16. That tool checked platform
    rules only, so a retry against a token that had died, or text over the
    limit, queued a task that could only fail again; it now runs every
    dispatch guard. The Next.js route requeues it a minute out (a fresh Cloud
    Task), so there is nothing to wait for here.
    """
    post_id = post["id"]
    refusal = await _campaign_dispatch_guards(post, wid, verb="retry")
    if refusal:
        return {**refusal, "postId": post_id}
    try:
        queued = await asyncio.to_thread(nextjs_client.retry_post, wid, post_id)
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A plan limit declining a
        # request is a product outcome, not a defect; the payload is the answer.
        return {**refusal.payload, "postId": post_id}
    except Exception as e:
        logger.error("[MCP publish_post retry] Error: %s", e, exc_info=True)
        return {"error": f"Failed to retry post {post_id}."}
    return {
        **(queued if isinstance(queued, dict) else {}),
        "postId": post_id,
        "status": "scheduled",
        "retried": True,
        "message": RETRY_QUEUED_MESSAGE,
    }


async def _publish_single(
    post: dict, wid: str, tiktok_settings: dict[str, Any] | None = None
) -> dict[str, Any]:
    """publish_post for one post: dispatch, then wait for the platform."""
    post_id = post["id"]
    if post.get("status") == "failed":
        return await _stamp_connections(await _retry_failed(post, wid), wid)

    # Refuse what the platform is guaranteed to reject — over the limit, no
    # copy, missing media, a dead token. The internal publish route does not
    # check these, so without this the post queues, fails inside a Cloud Task,
    # and the model reports a success it never got.
    refusal = await _campaign_dispatch_guards(post, wid, verb="publish")
    if refusal:
        return await _stamp_connections({**refusal, "postId": post_id}, wid)

    try:
        queue_result = await _queue_publish(wid, post_id, tiktok_settings)
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A plan limit declining a
        # request is a product outcome, not a defect; the payload is the answer.
        # Re-emit it so the model reports the real reason instead of retrying.
        refused = {**refusal.payload, "postId": post_id}
        # A dispatch guard answered by the route reads as it did from here.
        return await _stamp_connections(refused, wid) if refused.get("error") in _GUARD_CODES else refused
    except Exception as e:
        logger.error("[MCP publish_post] Error: %s", e, exc_info=True)
        return {"error": f"Failed to publish post {post_id}."}

    target_platform = post.get("platform") or ""
    if not target_platform:
        return await _stamp_connections({"postId": post_id, **queue_result}, wid)

    completion = await _wait_for_publish_completion(
        post_id, [target_platform], timeout_seconds=_PUBLISH_POLL_TIMEOUT
    )
    per_platform, all_urls = _format_publish_results(
        completion["platformStatus"], [target_platform]
    )
    response: dict[str, Any] = {"postId": post_id, "platforms": per_platform}
    if all_urls:
        response["url"] = all_urls[0]
    if not completion["complete"]:
        response["pending"] = True
        response["message"] = (
            "Publish is still in progress. get_post in a few seconds returns "
            "the final URL."
        )
    return await _stamp_connections(response, wid)


@mcp.tool(annotations=_annot("Publish posts now", destructive=True, open_world=True))
@requires("publish")
async def publish_post(
    post_ids: list[str] | None = None,
    campaign_id: str | None = None,
    post_id: str | None = None,
    workspace_id: str | None = None,
    tiktok_settings: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Publish one post, several, or a whole campaign now, and wait for the platforms to answer (about half a minute).

    A post whose earlier publish failed is retried (requeued about a minute
    out, `retried: true`). Every post first passes the same checks: character
    limit, required media and settings, a connected account. One post answers
    with its live `url`; several come back per post in `posts` with
    `publishedCount`, and a post that cannot go is reported on its own while
    the rest still publish (at most 10 per call). A TikTok post answers
    `tiktok_choices_needed` until the user has answered each choice; never
    answer for them.

    Args:
        post_ids: The posts to publish.
        campaign_id: Every post of a campaign (from create_campaign) instead.
        post_id: One post; the same as `post_ids=[post_id]`.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        tiktok_settings: A TikTok post's settings, as the user answered the
            `tiktokChoices` a first call returned: {privacyLevel, allowComment,
            allowDuet, allowStitch, commercialContent: {enabled, yourBrand,
            brandedContent}, userConsented: true}. Keyed by post id for
            several posts. Only the user's own answers for this post.
    """
    ids = _dispatch_ids(post_ids, post_id)
    if len(ids) == 1 and not campaign_id:
        target = await _single_target(ids[0], workspace_id)
        if isinstance(target, dict):
            return target
        tiktok = _tiktok_settings_by_post(tiktok_settings, ids)
        if "error" in tiktok:
            return tiktok
        return await _publish_single(*target, tiktok.get("byPost", {}).get(ids[0]))

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    resolved = await _resolve_campaign_targets(wid, ids, campaign_id)
    if isinstance(resolved, dict):
        return resolved
    posts, results = resolved
    tiktok = _tiktok_settings_by_post(tiktok_settings, [p["id"] for p in posts])
    if "error" in tiktok:
        return tiktok
    tiktok_by_post = tiktok.get("byPost", {})

    dispatchable: list[dict] = []
    # In post order: retries and refusals, and a slot (the post id) for each
    # dispatched post, where the route's guard refusal goes, as it did when
    # the guards ran here.
    early: list[dict | str] = []
    for post in posts:
        if post.get("status") == "failed":
            early.append(await _retry_failed(post, wid))
            continue
        refusal = await _campaign_dispatch_guards(post, wid, verb="publish")
        if refusal:
            early.append({"postId": post["id"], "status": "refused", **refusal})
            continue
        dispatchable.append(post)
        early.append(post["id"])

    async def _queue(post: dict) -> dict[str, Any]:
        try:
            await _queue_publish(wid, post["id"], tiktok_by_post.get(post["id"]))
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — refusal tier, same as a single publish.
            return {"postId": post["id"], "status": "refused", **refusal.payload}
        except Exception as e:
            logger.error("[MCP publish_post batch] Error: %s", e, exc_info=True)
            return {"postId": post["id"], "status": "failed", "error": "Failed to publish."}
        return {"postId": post["id"], "status": "queued"}

    queued = list(await asyncio.gather(*[_queue(p) for p in dispatchable]))
    queued = _place_guard_refusals(results, early, queued)
    by_id = {p["id"]: p for p in dispatchable}
    live = {r["postId"]: by_id[r["postId"]].get("platform") or "" for r in queued if r["status"] == "queued"}
    live = {pid: platform for pid, platform in live.items() if platform}

    statuses = await _wait_for_campaign_completion(live) if live else {}

    urls: list[str] = []
    pending = False
    for entry in queued:
        pid = entry["postId"]
        platform = live.get(pid)
        if entry["status"] != "queued" or not platform:
            results.append(entry)
            continue
        formatted, post_urls = _format_publish_results(statuses.get(pid, {}), [platform])
        detail = formatted.get(platform, {})
        if detail.get("status") == "pending":
            pending = True
        urls.extend(u for u in post_urls if u not in urls)
        results.append({"postId": pid, "platform": platform, **detail})

    published = [r for r in results if r.get("status") == "success"]
    payload: dict[str, Any] = {
        "success": bool(published) or any(r.get("retried") for r in results),
        "publishedCount": len(published),
        "posts": results,
    }
    if campaign_id:
        payload["campaignId"] = campaign_id
    if urls:
        payload["urls"] = urls
    if pending:
        payload["pending"] = True
        payload["message"] = (
            "At least one post is still publishing. list_posts with the "
            "campaign_id, or get_post, returns the final URLs in a few seconds."
        )
    return await _stamp_connections(payload, wid)


async def _schedule_single(
    post: dict, wid: str, scheduled_for: str, tiktok_settings: dict[str, Any] | None = None
) -> dict[str, Any]:
    """schedule_post for one post: guards, then the Next.js schedule endpoint."""
    post_id = post["id"]
    # Scheduling a post that cannot publish only moves the failure to a time
    # when nobody is watching. The token could still die before the time; the
    # check catches the common "scheduling to the broken account" case.
    refusal = await _campaign_dispatch_guards(post, wid, verb="schedule")
    if refusal:
        return await _stamp_connections({**refusal, "postId": post_id}, wid)
    try:
        result = await _queue_schedule(wid, post_id, scheduled_for, tiktok_settings)
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A plan limit declining a
        # request is a product outcome, not a defect; the payload is the answer.
        # Re-emit it so the model reports the real reason instead of retrying.
        refused = {**refusal.payload, "postId": post_id}
        # A dispatch guard answered by the route reads as it did from here.
        return await _stamp_connections(refused, wid) if refused.get("error") in _GUARD_CODES else refused
    except Exception as e:
        logger.error("[MCP schedule_post] Error: %s", e, exc_info=True)
        return {"error": f"Failed to schedule post {post_id} for {scheduled_for}."}
    payload = result if isinstance(result, dict) else {"result": result}
    payload.update(_post_links(wid, post_id))
    return await _stamp_connections(payload, wid)


@mcp.tool(annotations=_annot("Schedule posts", destructive=True, open_world=True))
@requires("publish")
async def schedule_post(
    scheduled_for: str,
    post_ids: list[str] | None = None,
    campaign_id: str | None = None,
    post_id: str | None = None,
    workspace_id: str | None = None,
    tiktok_settings: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Schedule one post, several, or a whole campaign to publish automatically at `scheduled_for`.

    Every post first passes the same checks as publish_post. Several posts
    come back per post in `posts` with `scheduledCount`; one that cannot be
    scheduled is reported on its own and the rest still go (at most 10 per
    call). Different times per post are separate calls.

    Args:
        scheduled_for: ISO 8601 datetime (e.g. "2026-04-01T10:00:00Z"), in the future and at most 30 days ahead.
        post_ids: The posts to schedule.
        campaign_id: Every post of a campaign (from create_campaign) instead.
        post_id: One post; the same as `post_ids=[post_id]`.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        tiktok_settings: As publish_post's.
    """
    ids = _dispatch_ids(post_ids, post_id)
    if len(ids) == 1 and not campaign_id:
        target = await _single_target(ids[0], workspace_id)
        if isinstance(target, dict):
            return target
        tiktok = _tiktok_settings_by_post(tiktok_settings, ids)
        if "error" in tiktok:
            return tiktok
        return await _schedule_single(*target, scheduled_for, tiktok.get("byPost", {}).get(ids[0]))

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    resolved = await _resolve_campaign_targets(wid, ids, campaign_id)
    if isinstance(resolved, dict):
        return resolved
    posts, results = resolved
    tiktok = _tiktok_settings_by_post(tiktok_settings, [p["id"] for p in posts])
    if "error" in tiktok:
        return tiktok
    tiktok_by_post = tiktok.get("byPost", {})

    dispatchable: list[dict] = []
    early: list[dict | str] = []
    for post in posts:
        refusal = await _campaign_dispatch_guards(post, wid, verb="schedule")
        if refusal:
            early.append({"postId": post["id"], "status": "refused", **refusal})
            continue
        dispatchable.append(post)
        early.append(post["id"])

    async def _one(post: dict) -> dict[str, Any]:
        try:
            await _queue_schedule(wid, post["id"], scheduled_for, tiktok_by_post.get(post["id"]))
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — refusal tier. A plan limit declining
            # a request is a product outcome, not a defect.
            return {"postId": post["id"], "status": "refused", **refusal.payload}
        except Exception as e:
            logger.error("[MCP schedule_post batch] Error: %s", e, exc_info=True)
            return {"postId": post["id"], "status": "failed", "error": "Failed to schedule."}
        return {
            "postId": post["id"],
            "platform": post.get("platform"),
            "status": "scheduled",
            "scheduledFor": scheduled_for,
        }

    scheduled_entries = list(await asyncio.gather(*[_one(p) for p in dispatchable]))
    results.extend(_place_guard_refusals(results, early, scheduled_entries))
    scheduled = [r for r in results if r.get("status") == "scheduled"]
    payload: dict[str, Any] = {
        "success": bool(scheduled),
        "scheduledCount": len(scheduled),
        "posts": results,
    }
    if campaign_id:
        payload["campaignId"] = campaign_id
    return await _stamp_connections(payload, wid)


# What create_campaign deliberately does NOT do is take one body and a list of
# accounts. `variants` carries the copy per account, because the voice is per
# account — a LinkedIn company page and a personal profile do not sound alike,
# and a shape that made the shared body the easy path would quietly undo that.
# Shared media, on the other hand, goes on once: `media_urls` reaches every
# draft in the same call.

#: Per-draft fields a campaign row keeps. The rest of `_draft_one_post`'s
#: result (account-wide rules, the full text the model just wrote) would repeat
#: once per variant.
_CAMPAIGN_ROW_KEYS = (
    "postId", "accountId", "platform", "accountName", "status",
    "mediaRequired", "settingsRequired", "derivedTitle", "pinterestBoard",
    "prefilledSettings", "accountHealthWarnings",
    "characterCount", "characterLimit", "overLimit",
    "editUrl", "mediaUrl", "settingsUrl", "publishUrl", "scheduleUrl",
)


@mcp.tool(annotations=_annot("Create a campaign (one idea, several accounts)"))
@requires("write")
async def create_campaign(
    variants: list[dict],
    campaign_id: str | None = None,
    media_urls: list[str] | None = None,
    scheduled_for: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Draft one idea across several accounts in one call: one independent draft per account, grouped as a campaign. Nothing is sent.

    Each variant carries its own copy for its account; there is no shared-body
    parameter. `media_urls` goes on every draft. The result's `posts` has one
    row per variant with its `postId` and links, or the reason it was not
    created (the others are still created). schedule_post / publish_post with
    the `campaignId` sends the set.

    Args:
        variants: One per account: `{"account_id": str, "text": str}` plus
            optional `hashtags`, `goal`, `user_tags`, `pinterest_board_id`,
            `platform_options`, as in create_post.
        campaign_id: An existing campaign to add these to. Omitted = a new one.
        media_urls: Library media URLs attached to every post in the campaign.
        scheduled_for: ISO 8601. Proposes a time on every draft; nothing is scheduled.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    if not isinstance(variants, list) or not variants:
        return {
            "error": "variants is required: one entry per account, each with its own account_id and text."
        }
    if len(variants) > _MAX_CAMPAIGN_POSTS:
        return {
            "error": "too_many_posts",
            "message": f"A campaign covers at most {_MAX_CAMPAIGN_POSTS} accounts.",
        }

    parsed_schedule = None
    if scheduled_for:
        try:
            parsed_schedule = datetime.fromisoformat(scheduled_for)
        except ValueError:
            # error-reporting: log-only — refusal tier. The model passed a
            # malformed date; the returned message is how it learns to retry.
            return {"error": "Invalid scheduled_for format. Use ISO 8601."}

    # Same rule as attach_media: only files Antwork holds. An outside URL
    # saved on a draft only fails at publish ("Expected Firebase Storage URL"
    # on Instagram, 2026-10-16), so it is refused before any draft is written.
    # With the switch on, the route refuses it the same way.
    if media_urls and not DRAFT_WRITES_VIA_NEXT:
        foreign = await asyncio.to_thread(_media_outside_workspace, wid, media_urls, set())
        if foreign:
            return {
                "error": "media_not_in_library",
                "message": (
                    "media_urls takes files already in this workspace's media library. "
                    "Import an outside URL with add_media(url=...) first; list_media "
                    "lists what is there."
                ),
                "notInLibrary": foreign,
            }

    effective_campaign = campaign_id or f"camp-{uuid.uuid4().hex[:12]}"

    # Each slot is a refusal row for a variant the tool could not parse, or the
    # draft input of one it can.
    slots: list[dict[str, Any]] = []
    inputs: list[dict[str, Any]] = []
    for variant in variants:
        if not isinstance(variant, dict):
            slots.append({"status": "rejected", "error": "Each variant must be an object."})
            continue
        account_id = variant.get("account_id") or variant.get("accountId")
        if not account_id or not isinstance(account_id, str):
            slots.append({"status": "rejected", "error": "variant.account_id is required."})
            continue
        slots.append({"input": len(inputs)})
        inputs.append({
            "text": variant.get("text") or "",
            "account_id": account_id,
            "hashtags": _normalize_hashtags(variant.get("hashtags")),
            "goal": variant.get("goal"),
            "user_tags": variant.get("user_tags") or variant.get("userTags"),
            "pinterest_board_id": variant.get("pinterest_board_id") or variant.get("pinterestBoardId"),
            "platform_options": variant.get("platform_options") or variant.get("platformOptions"),
        })

    if DRAFT_WRITES_VIA_NEXT:
        drafted_all = (
            await _draft_posts_via_next(
                wid,
                [_draft_spec(**i) for i in inputs],
                parsed_schedule=parsed_schedule,
                scheduled_for=scheduled_for,
                campaign_id=effective_campaign,
                media_urls=media_urls,
            )
            if inputs
            else []
        )
        if isinstance(drafted_all, dict):
            return drafted_all
    else:
        # Sequential, not gathered. Each draft is one small Firestore write,
        # and running them in order keeps the campaign's createdAt ordering
        # equal to the order the model asked for — which is what the list uses
        # to pick the entry that stands for the set.
        drafted_all = [
            await _draft_one_post(
                wid,
                parsed_schedule=parsed_schedule,
                scheduled_for=scheduled_for,
                campaign_id=effective_campaign,
                media_urls=media_urls,
                **i,
            )
            for i in inputs
        ]

    rows: list[dict[str, Any]] = []
    created = 0
    for slot in slots:
        if "input" not in slot:
            rows.append(slot)
            continue
        account_id = inputs[slot["input"]]["account_id"]
        drafted = drafted_all[slot["input"]]
        if drafted.get("error"):
            rejected = {"accountId": account_id, "status": "rejected", "error": drafted["error"]}
            if drafted.get("boards") is not None:
                rejected["boards"] = drafted["boards"]
            rows.append(rejected)
            continue

        created += 1
        rows.append({k: drafted[k] for k in _CAMPAIGN_ROW_KEYS if k in drafted})

    if not created:
        return {"error": "No posts were created.", "posts": rows}

    payload: dict[str, Any] = {
        "success": True,
        "campaignId": effective_campaign,
        "scheduled": False,
        "createdCount": created,
        "posts": rows,
        "voiceReminder": (
            "Each post sounds like its own account only if it was written from "
            "that account's recent posts (get_post_context)."
        ),
    }
    if scheduled_for:
        payload["scheduledFor"] = scheduled_for
    if media_urls:
        payload["mediaUrls"] = media_urls
    # Stamped ONCE, for the whole set.
    return await _stamp_connections(payload, wid)


# `list_media` and `delete_media` read and delete through the Next.js
# `list-media` / `delete-media` routes (`src/lib/media/library.ts`), the library
# the web media page and `/api/v1/media` use, instead of `get_workspace_media` /
# `delete_media_item` here. ON since 2026-10-23.
MEDIA_LIBRARY_VIA_NEXT = True


def _signed_media_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The route's items with each stored `url` made fetchable, as `get_workspace_media` did."""
    return [{**item, "url": ensure_firebase_token(item.get("url") or "")} for item in items]


@mcp.tool(annotations=_annot("List media library", read_only=True))
@requires("read")
async def list_media(
    media_type: str | None = None,
    limit: int = 30,
    workspace_id: str | None = None,
    cursor: str | None = None,
) -> dict[str, Any]:
    """The workspace media library: images, videos and PDFs, with URLs to attach.

    `libraryUrl` is the library page in the web app. `nextCursor`, when not
    null, is passed back as `cursor` for the next page.

    Args:
        media_type: "image", "video", "document" (PDFs), or omitted for all.
        limit: Max items per page (default 30, max 100).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        cursor: `nextCursor` from the previous page.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped = min(max(1, limit), 100)
    # Normalize aliases: PDFs are stored as "document" in the DB
    normalized_type = "document" if media_type and media_type.lower() in ("pdf", "document") else media_type
    if MEDIA_LIBRARY_VIA_NEXT:
        try:
            page = await asyncio.to_thread(
                nextjs_client.list_media,
                wid,
                actor_id=get_user_id(),
                media_type=normalized_type or None,
                limit=clamped,
                cursor=cursor or None,
            )
        except nextjs_client.InternalServerError as e:
            # error-reporting: log-only — the route reported its own failure.
            logger.error("[MCP list_media] route failed: %s", e)
            return {"error": "Failed to list media."}
        except Exception:
            logger.exception("[MCP list_media] failed for workspace %s", wid)
            return {"error": "Failed to list media."}
        items = await asyncio.to_thread(_signed_media_items, page.get("items") or [])
        next_cursor = page.get("nextCursor")
    else:
        items, next_cursor = await asyncio.to_thread(
            get_workspace_media,
            wid,
            media_type=normalized_type,
            limit=clamped,
            cursor_id=cursor or None,
        )
    return await _stamp_connections(
        {
            "media": items,
            "totalCount": len(items),
            "workspaceId": wid,
            "nextCursor": next_cursor,
            "libraryUrl": _workspace_page_url(wid, "media"),
        },
        wid,
    )


# Post media writes go through the Next.js `post-media` route (`attachMedia`)
# instead of the Firestore helpers below: `attach_media`, every `add_media`
# source and the upload ticket. ON since the route reached prd (2026-10-22);
# the old helpers go in PR 5.
MEDIA_WRITES_VIA_NEXT = True


@mcp.tool(annotations=_annot("Attach media to post", destructive=True))
@requires("write")
async def attach_media(
    post_id: str,
    media_urls: list[str],
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Set the exact media list on a post: reorder, remove or clear.

    Replaces the post's media with `media_urls` in that order; an empty list
    removes all of it. Appending is `add_media`. PDFs render only on LinkedIn
    (document posts). Leaving a post without media its platform requires
    still saves, with a `publishBlocker` in the result.

    Args:
        post_id: The post ID to set media on.
        media_urls: Media URLs from list_media (or this workspace's storage).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    if MEDIA_WRITES_VIA_NEXT:
        return await _attach_media_via_next(post_id, media_urls, workspace_id)
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    refusal = _published_post_refusal(post, post_id)
    if refusal:
        return refusal
    # Only files Antwork holds. The publishers read media from this workspace's
    # storage and refuse anything else, so an outside URL saved here only fails
    # at publish: on 2026-10-16 five CloudFront JPEGs went onto an Instagram
    # post, passed the extension-based publish check, and every attempt failed
    # with "Expected Firebase Storage URL". An outside file goes in through
    # add_media(url=...), which downloads it. URLs already on the post stay
    # allowed, so reordering an older post never fails on its own media.
    foreign = await asyncio.to_thread(
        _media_outside_workspace, user_wid, media_urls, set(_post_media_urls(post))
    )
    if foreign:
        return {
            "error": "media_not_in_library",
            "message": (
                "attach_media takes files already in this workspace's media library. "
                "Import an outside URL with add_media(url=..., attach_to_post_ids=[post_id]) "
                "first; list_media lists what is there."
            ),
            "notInLibrary": foreign,
        }
    # An empty list is "remove everything", not a mistake.
    #
    # This used to refuse it. `attach_media` is the only writer of
    # `content.mediaUrls` — `update_post` has no media argument and there is no
    # detach tool — so refusing the empty list made removing a post's last
    # attachment impossible over MCP: removal is "attach the shorter list", so
    # removing the final image sends `media_urls: []`. Nothing downstream needs
    # a non-empty list: the Firestore
    # write takes `[]` happily, posts are created with no media all the time,
    # and the platform's own media requirement is checked at publish.
    try:
        await asyncio.to_thread(
            attach_media_to_post, post_id, media_urls, get_user_id()
        )
        result = {"success": True, "postId": post_id, "mediaCount": len(media_urls)}
        # Tell the model whether the attachment actually satisfied the platform.
        # Attaching a JPEG to a TikTok post reads as success everywhere else —
        # media count went up — and then publish fails on "no video file found"
        # (tiktok/publisher.ts:120). Non-blocking: the attach itself worked.
        blocker = platform_rules.check_media_for_publish(
            post.get("platform") or "", media_urls
        )
        if blocker:
            result["publishBlocker"] = blocker
        # Also non-blocking: Instagram demotes media an account has already
        # posted (originality rules, 2026-04-30). Reuse is sometimes deliberate,
        # so the model hears it and tells the user rather than being refused.
        if post.get("platform") == "instagram" and post.get("accountId") and media_urls:
            reused = await asyncio.to_thread(
                find_media_reuse_on_account, post["accountId"], post_id, media_urls
            )
            if reused:
                result["originalityWarning"] = {
                    "message": (
                        "This media already went out on this Instagram account. "
                        "Instagram shows reposted media to fewer people, so use a "
                        "new image or video unless the repeat is intentional."
                    ),
                    "reusedIn": reused[:5],
                }
        return await _stamp_connections(result, user_wid)
    except Exception as e:
        logger.error("[MCP attach_media] Error: %s", e, exc_info=True)
        return {"error": f"Failed to attach media to post {post_id}."}


async def _attach_media_via_next(
    post_id: str, media_urls: list[str], workspace_id: str | None
) -> dict[str, Any]:
    """`attach_media` through the Next.js `post-media` route (`mode: "replace"`).

    The route owns the lookup, the published refusal, the library-only check,
    the write, the publish blocker and the Instagram originality warning; this
    maps its per-target answer back onto the result `attach_media` has always
    returned. Resolving the workspace first instead of reading the post first
    gives the same answer: an unresolved workspace was "Post not found." too.
    """
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid:
        return {"error": "Post not found."}
    failed = {"error": f"Failed to attach media to post {post_id}."}
    try:
        answer = await asyncio.to_thread(
            nextjs_client.attach_media,
            user_wid,
            [post_id],
            list(media_urls),
            mode="replace",
            actor_id=get_user_id(),
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. `media_not_in_library` is
        # the product refusing an outside file; the payload is the answer.
        return refusal.payload
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route already filed the $exception
        # (`api.internal.post_media`); exc_info here would file a second one.
        logger.error("[MCP attach_media] post-media route failed (%s): %s", e.status_code, e)
        return failed
    except Exception as e:
        logger.error("[MCP attach_media] Error: %s", e, exc_info=True)
        return failed

    for miss in answer.get("notAttached") or []:
        reason = miss.get("reason")
        if reason == "post_not_found":
            return {"error": "Post not found."}
        if reason == "post_already_published":
            return _published_post_refusal({"status": "published"}, post_id)
        return failed

    result: dict[str, Any] = {"success": True, "postId": post_id, "mediaCount": len(media_urls)}
    blocker = (answer.get("publishBlockers") or {}).get(post_id)
    if blocker:
        result["publishBlocker"] = blocker
    if answer.get("originalityWarning"):
        result["originalityWarning"] = answer["originalityWarning"]
    return await _stamp_connections(result, user_wid)


# Posts one `add_media` call may attach to. The upload ticket stores the ids,
# so it is the ticket's bound.
_MAX_ATTACH_POSTS = MAX_TICKET_POSTS


def _merge_post_ids(attach_to_post_ids: list[str] | None) -> list[str] | dict[str, Any]:
    """The posts media attaches to, deduplicated, in the order given.

    Returns a refusal past `_MAX_ATTACH_POSTS`.
    """
    merged: list[str] = []
    for pid in attach_to_post_ids or []:
        pid = (pid or "").strip() if isinstance(pid, str) else ""
        if pid and pid not in merged:
            merged.append(pid)
    if len(merged) > _MAX_ATTACH_POSTS:
        return {
            "error": "too_many_posts",
            "message": f"One call attaches to at most {_MAX_ATTACH_POSTS} posts.",
        }
    return merged


async def _attach_to_posts(
    wid: str, url: str | list[str], post_ids: list[str], *, updated_by: str
) -> dict[str, Any]:
    """Append *url* (one, or several in order) to each post in *post_ids*.

    Shared by every `add_media` source and the upload endpoint, so they answer
    in one shape:

        attached:        [postId, ...]
        notAttached:     [{postId, reason, message}, ...]
        publishBlockers: {postId: blocker}   # attached, but cannot publish yet

    A target fails alone: a post in another workspace, or already published,
    is refused while the rest still get the file. Appending never removes
    anything already on a post (`append_media_to_post` is an ArrayUnion).
    """
    new_urls = [url] if isinstance(url, str) else list(url)
    if MEDIA_WRITES_VIA_NEXT:
        return await _append_media_via_next(wid, new_urls, post_ids, updated_by=updated_by)
    attached: list[str] = []
    not_attached: list[dict[str, str]] = []
    blockers: dict[str, Any] = {}
    for pid in post_ids:
        post = await asyncio.to_thread(get_post_by_id, pid)
        if not post or post.get("workspaceId") != wid:
            not_attached.append({
                "postId": pid,
                "reason": "post_not_found",
                "message": f"Post {pid} is not in this workspace.",
            })
            continue
        if post.get("status") == "published":
            not_attached.append({
                "postId": pid,
                "reason": "post_already_published",
                "message": "This post is already published; media cannot be added to it.",
            })
            continue
        try:
            await asyncio.to_thread(append_media_to_post, pid, new_urls, updated_by)
        except Exception:
            logger.exception("[MCP attach] appending media to post %s failed", pid)
            not_attached.append({
                "postId": pid,
                "reason": "attach_failed",
                "message": "Saving the attachment failed. `add_media(media_urls=[...])` can retry it.",
            })
            continue
        attached.append(pid)
        urls = _post_media_urls(post)
        urls = [*urls, *(u for u in new_urls if u not in urls)]
        blocker = platform_rules.check_media_for_publish(post.get("platform") or "", urls)
        if blocker:
            blockers[pid] = blocker
    return {"attached": attached, "notAttached": not_attached, "publishBlockers": blockers}


def _all_attach_failed(post_ids: list[str]) -> dict[str, Any]:
    return {
        "attached": [],
        "notAttached": [
            {
                "postId": pid,
                "reason": "attach_failed",
                "message": "Saving the attachment failed. `add_media(media_urls=[...])` can retry it.",
            }
            for pid in post_ids
        ],
        "publishBlockers": {},
    }


async def _append_media_via_next(
    wid: str, new_urls: list[str], post_ids: list[str], *, updated_by: str
) -> dict[str, Any]:
    """`_attach_to_posts` through the Next.js `post-media` route (`mode: "append"`).

    The route answers in this function's shape already. When the call itself
    fails, every target reads `attach_failed`, the answer one failed write per
    post gave before.
    """
    if not post_ids:
        return {"attached": [], "notAttached": [], "publishBlockers": {}}
    try:
        answer = await asyncio.to_thread(
            nextjs_client.attach_media,
            wid,
            list(post_ids),
            new_urls,
            mode="append",
            actor_id=updated_by,
        )
    except (nextjs_client.InternalRefusal, nextjs_client.InternalServerError) as e:
        # error-reporting: log-only — a 5xx was filed by the route itself, and a
        # refusal means a malformed request the route answered with a code.
        # Neither gets a second $exception from here.
        logger.error("[MCP attach] post-media route refused or failed: %s", e)
        return _all_attach_failed(post_ids)
    except Exception:
        logger.exception("[MCP attach] appending media through the post-media route failed")
        return _all_attach_failed(post_ids)
    return {
        "attached": answer.get("attached") or [],
        "notAttached": answer.get("notAttached") or [],
        "publishBlockers": answer.get("publishBlockers") or {},
    }


# Hosts ChatGPT serves conversation attachments from. `download_url` arrives as
# a tool argument, so without an allowlist this tool would be a general-purpose
# "fetch any URL from our Cloud Run egress" gadget driven by whatever the model
# was told to pass. `add_media(url=...)` is deliberately open (its whole purpose
# is a user-supplied public URL); `file` has exactly one legitimate source.
_CHATGPT_FILE_HOSTS = ("files.oaiusercontent.com", "oaiusercontent.com")
# ChatGPT also serves attachments (`sediment://` file ids) from OpenAI's own
# Azure storage accounts, e.g. `oaisdmntprdenmarkeast.blob.core.windows.net`.
# On 2026-10-12 prd logs showed refusals for these, all of them real
# attachments from desktop ChatGPT. Matched by account-name prefix, never by
# `blob.core.windows.net` alone: anyone can create a storage account there, so
# the bare suffix would reopen the fetch-any-URL gadget the allowlist exists to close.
_CHATGPT_BLOB_HOST = re.compile(r"oaisdmntpr[a-z0-9]*\.blob\.core\.windows\.net")


def _with_https(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value if not value or "://" in value else f"https://{value}"


def _is_https_url(value: str) -> bool:
    """An absolute https URL with a dotted hostname, at most 2,048 characters."""
    value = value.strip()
    if len(value) > 2048:
        return False
    try:
        parsed = urlparse(value)
    except ValueError:
        # error-reporting: log-only — this IS the validity predicate.
        return False
    host = parsed.hostname or ""
    return parsed.scheme == "https" and "." in host and not host.endswith(".")


def _url_scheme(value: str) -> str:
    """The scheme of `value`, or "" — for logging what a rejected ref looked like.

    Deliberately returns the scheme rather than the string: `sediment://` and
    `https://` are the whole diagnosis, and the string itself may be a signed
    URL, which is a credential.
    """
    try:
        return urlparse(value).scheme or ""
    except ValueError:
        # error-reporting: log-only — an unparseable string IS the answer here.
        # This runs only on the refusal path, to describe what was rejected.
        return ""


def _url_host(value: str) -> str:
    """The hostname of `value`, or "". A host is not a secret; the path is."""
    try:
        return (urlparse(value).hostname or "").lower()
    except ValueError:
        # error-reporting: log-only — same as `_url_scheme`: unparseable is a
        # valid, expected outcome on the path that reports a rejected ref.
        return ""


def _is_chatgpt_file_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
    except ValueError:
        # error-reporting: log-only — a string the model passed that does not
        # parse as a URL is the answer to this function, not a fault. Returning
        # False routes it to the same actionable refusal as the mobile
        # placeholder.
        return False
    if parsed.scheme != "https" or not parsed.hostname:
        return False
    host = parsed.hostname.lower()
    if _CHATGPT_BLOB_HOST.fullmatch(host):
        return True
    return any(host == h or host.endswith("." + h) for h in _CHATGPT_FILE_HOSTS)


class ChatGptFile(BaseModel):
    """A file ChatGPT passes from the conversation.

    The four fields, the two that are required, and the snake_case spelling are
    all fixed by the Apps SDK reference: a parameter named in
    `_meta["openai/fileParams"]` must declare exactly these and require exactly
    `download_url` and `file_id`. Do not add fields — the tool stops receiving
    files if the schema drifts from that shape.

    Extra keys are ignored rather than rejected (Pydantic's default), because
    ChatGPT has been observed sending `size` alongside these and a stricter
    model would fail the whole call over a field we do not need.
    """

    download_url: str
    file_id: str
    # Plain `str` with an empty default rather than `str | None`. Optional
    # fields typed as unions render as `anyOf: [string, null]` in the JSON
    # schema, and the Apps SDK reference documents these two as plain strings.
    # We cannot exercise ChatGPT's schema validator from here, so the shape
    # stays as literal as it can be — a rejected schema means the tool
    # silently never receives a file, which is the failure this tool exists
    # to remove. Empty means absent; both are read with `or`.
    mime_type: str = ""
    file_name: str = ""


_LOCAL_FILE_HINT = (
    "If the file is on disk or in your code-execution sandbox, `add_media(upload={})` "
    "gives an address to send it to with one curl."
)


def _mb(n: int) -> str:
    if n >= 1024 * 1024 * 1024:
        return f"{round(n / (1024 * 1024 * 1024))} GB"
    return f"{round(n / (1024 * 1024))} MB"


# Where a file past the link-fetch cap can still go. A link is fetched whole
# into the agent's memory, so that path stops at `urlFetchBytes`; the upload
# endpoint and the web app's Media page stream straight to storage and take
# video and PDF up to `videoPdfBytes`, the same ceiling the web has.
_BIG_FILE_HINT = (
    f"Video and PDF up to {_mb(upload_size_cap_for_mime('video/mp4') or 0)} can still be "
    "added: from a shell or sandbox, `add_media(upload={})` and one curl; otherwise "
    "ask the user to upload it on the Media page of the antwork.io web app, then "
    "attach it with `list_media` + `add_media(media_ids=[...])`."
)


def _url_upload_failure_response(failure: UrlUploadFailure) -> dict[str, Any]:
    """The `add_media(url=...)` error for a URL that did not become a file.

    One message per cause, each naming what to do next, because the old
    single "Failed to download file from URL" sent models back to the same
    link (many calls, including chatgpt.com
    and claude.ai conversation pages that can never be a file).
    """
    if failure.code == "remote_http_error":
        status = failure.status
        if status in (401, 403):
            why = f"The host refused the download (HTTP {status}): the link needs a login or blocks automated downloads."
        elif status in (404, 410):
            why = f"The host says the file does not exist (HTTP {status}). The link may be wrong or expired."
        elif status is not None and status >= 500:
            why = f"The host had an error (HTTP {status}). Trying again later may work."
        else:
            why = f"The host answered HTTP {status} instead of the file."
        msg = f"{why} Ask the user for a direct, public link to the file. {_LOCAL_FILE_HINT}"
    elif failure.code == "not_a_file":
        msg = (
            "That link is a web page, not a file: a chat or share page (for example a chatgpt.com "
            "or claude.ai conversation link) or a gallery page. Pass a direct link to the image, "
            f"video or PDF itself. {_LOCAL_FILE_HINT}"
        )
    elif failure.code == "unsupported_type":
        msg = (
            "The link downloaded, but the file is not a supported type. Supported: PNG, JPEG, GIF, "
            "WebP, AVIF, MP4, MOV, WebM and PDF (not SVG or HEIC)."
        )
    elif failure.code == "too_large":
        size = f" ({_mb(failure.size)})" if failure.size else ""
        cap = f"The limit is {_mb(failure.max_size)} for this file type. " if failure.max_size else ""
        msg = (
            f"The file is too large to fetch from a link{size}. {cap}Images can be up to "
            f"{_mb(upload_size_cap_for_mime('image/png') or 0)}. {_BIG_FILE_HINT}"
        )
    elif failure.code == "empty_file":
        msg = "The link returned an empty or truncated file. Ask the user for a working direct link."
    elif failure.code == "blocked_url":
        msg = "That URL is not a public internet address, so it cannot be fetched. Use a public https link."
    elif failure.code == "fetch_timeout":
        msg = f"The host took too long to send the file. Try again. {_LOCAL_FILE_HINT}"
    elif failure.code == "fetch_failed":
        msg = (
            "Could not connect to that host (DNS, TLS or connection error). Check the link is a "
            f"public https URL. {_LOCAL_FILE_HINT}"
        )
    else:
        msg = "The file downloaded but could not be stored. Try again."
    out: dict[str, Any] = {"error": msg, "code": failure.code}
    if failure.status is not None:
        out["httpStatus"] = failure.status
    return out



class UploadRequest(BaseModel):
    """`add_media(upload=...)`: what is known about a file to be sent by curl.

    Both optional. The endpoint reads the type from the bytes; when given, they
    are checked against the caps before an address is issued.
    """

    mime_type: str | None = None
    byte_size: int | None = None


# The ChatGPT file argument, advertised as the plain object the Apps SDK
# documents (`ChatGptFile`'s own schema), while the argument model still
# accepts `null`. A model fills unused arguments with null often enough that
# refusing it would fail calls that use another source.
_ChatGptFileArg = Annotated[
    ChatGptFile | None,
    WithJsonSchema(
        {
            k: v
            for k, v in ChatGptFile.model_json_schema().items()
            if k not in ("title", "description")
        }
    ),
]

_ADD_MEDIA_SOURCES = "`file`, `url`, `upload`, or `media_ids` / `media_urls`"


def _invalid_add_media(message: str) -> dict[str, Any]:
    return {"error": "invalid_arguments", "message": message}


@mcp.tool(
    name="add_media",
    annotations=_annot("Add media", open_world=True),
    meta={"openai/fileParams": ["file"]},
)
@requires("media")
async def add_media(
    file: _ChatGptFileArg = None,
    url: str | None = None,
    upload: UploadRequest | None = None,
    media_ids: list[str] | None = None,
    media_urls: list[str] | None = None,
    attach_to_post_ids: list[str] | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Store one file in the media library and append it to posts, in one call.

    Exactly one source: `file`, `url`, `upload`, or `media_ids` / `media_urls`
    (already in the library, from list_media).

    `attach_to_post_ids` lists every post it goes on; nothing already there is
    removed (`attach_media` sets the exact list). The result names the posts
    that got it (`attached`), those that did not and why (`notAttached`), and
    those that still cannot publish (`publishBlockers`). A file is never read
    into the call as base64.

    PNG, JPEG, GIF, WebP, AVIF images up to 10 MB; MP4, MOV, WebM video and
    PDF up to 1 GB by `upload`, 100 MB by `url` or `file`.

    Args:
        file: A file the user attached to a ChatGPT conversation. ChatGPT
            fills it in and Antwork downloads it; it is never synthesized.
            ChatGPT's mobile apps send no usable file, which the result says.
        url: Public HTTPS URL of the file (e.g. an AI-generated image already
            hosted). Antwork downloads it.
        upload: A file in a shell or code-execution sandbox: `{}` returns a
            one-time `uploadUrl` (10 minutes), and
            `curl -sS -X PUT --data-binary @<path> '<uploadUrl>'` stores and
            attaches it; that response is the result. `mime_type` and
            `byte_size` are optional.
        media_ids: Library media ids to add to the posts.
        media_urls: Library media URLs to add to the posts.
        attach_to_post_ids: Every post to add the media to.
        workspace_id: Workspace ID or name. Optional if the user has only one.
    """
    sources = [
        name
        for name, present in (
            ("file", file is not None),
            ("url", bool(url and url.strip())),
            ("upload", upload is not None),
            ("library", bool(media_ids) or bool(media_urls)),
        )
        if present
    ]
    if len(sources) != 1:
        given = ", ".join(sources) if sources else "none"
        return _invalid_add_media(
            f"Pass exactly one source: {_ADD_MEDIA_SOURCES}. Got: {given}."
        )

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    post_ids = _merge_post_ids(attach_to_post_ids)
    if isinstance(post_ids, dict):
        return post_ids

    source = sources[0]
    if source == "file":
        result = await _add_chatgpt_file(wid, file, post_ids)
    elif source == "url":
        result = await _add_from_url(wid, url.strip(), post_ids)
    elif source == "upload":
        result = await _add_upload_address(wid, upload, post_ids)
    else:
        result = await _add_library_items(wid, media_ids or [], media_urls or [], post_ids)
    return await _stamp_connections(result, wid)


async def _stored_response(
    wid: str, url: str, post_ids: list[str], mime_type: str, url_hint: str | None, **extra: Any
) -> dict[str, Any]:
    """Register a stored file in the library, attach it, and say what happened."""
    duration_seconds = await _measure_video_duration(url, mime_type)
    media_id, media_type = await asyncio.to_thread(
        register_media_record,
        wid,
        url,
        mime_type=mime_type,
        url_hint=url_hint,
        duration_seconds=duration_seconds,
    )
    response: dict[str, Any] = {
        "success": True,
        "url": url,
        "mediaId": media_id,
        "type": media_type,
        **extra,
    }
    if post_ids:
        response.update(await _attach_to_posts(wid, url, post_ids, updated_by=get_user_id()))
    return response


async def _add_chatgpt_file(wid: str, file: ChatGptFile, post_ids: list[str]) -> dict[str, Any]:
    """`add_media(file=...)`: download a ChatGPT attachment server-side.

    The only local-file path on ChatGPT: its tool runtime has no shell holding
    the attachment, so an upload address has nothing to send. The bytes never
    enter the conversation, so a 100 MB video costs the same context as a 10 KB
    one.

    KNOWN LIMITATION: the ChatGPT mobile apps send a placeholder string with no
    URL, an OpenAI bug (openai/openai-apps-sdk-examples#185). The refusal below
    routes the user to the web app.
    """
    if not _is_chatgpt_file_url(file.download_url):
        # The mobile placeholder lands here: `download_url` is a bare token
        # like "chat_upload", which is a valid string and so passes schema
        # validation, but is not a URL and never will be.
        # The SHAPE, never the value: a working `download_url` is a signed
        # URL and therefore a credential. Scheme and host are what
        # discriminate between the known failures, and logging only
        # `client` and `file_id` is what made the first real occurrence
        # take a log dig, a PostHog query and a code read to identify.
        logger.warning(
            "[MCP add_media file] unusable download_url "
            "(client=%r, scheme=%r, host=%r, file_id_scheme=%r, url_is_file_id=%s)",
            get_client_name(),
            _url_scheme(file.download_url),
            _url_host(file.download_url),
            _url_scheme(file.file_id),
            file.download_url == file.file_id,
        )
        return {
            "error": (
                "ChatGPT did not send a fetchable file reference, so there are "
                "no bytes to download. The user can add the file in Antwork: "
                "the post's `mediaUrl` opens it in the composer with media open, "
                "and `libraryUrl` is the Media page, after which `list_media` and "
                "`add_media(media_ids=[...])` put it on the post. If the image is "
                "already hosted somewhere public, `add_media(url=...)` works "
                "instead."
            ),
            "recoverable": True,
            "libraryUrl": _workspace_page_url(wid, "media"),
            **(
                {"mediaUrl": _post_edit_url(wid, post_ids[0], "media")}
                if post_ids
                else {}
            ),
        }

    try:
        logger.info(
            "[MCP add_media file] workspace=%s file_id=%s mime=%s",
            wid, file.file_id, file.mime_type,
        )
        try:
            url = await asyncio.wait_for(
                asyncio.to_thread(upload_from_url, wid, file.download_url, prefix="upload"),
                timeout=120,
            )
        except asyncio.TimeoutError:
            # error-reporting: log-only — no `exc_info`, so the bridge in
            # `analytics/errors.py` leaves it alone. A slow fetch from
            # OpenAI's file host is their latency, not a line of our code.
            logger.error("[MCP add_media file] download timed out after 120s")
            return {"error": "Downloading the file from ChatGPT timed out after 120 seconds."}

        if not url:
            # `upload_from_url` returns None for both "too big" and "fetch
            # failed", and the caps are the interesting half of that.
            return {
                "error": (
                    "Could not store the file. It may exceed the size limit "
                    "(10 MB for images, 100 MB for video and PDF from a "
                    "ChatGPT attachment), or the download link from ChatGPT "
                    "may have expired — those are short-lived, so ask the "
                    "user to re-attach and try again. A bigger video or PDF "
                    "(up to 1 GB) can be uploaded on the Media page of the "
                    "antwork.io web app and then attached with `list_media` + "
                    "`add_media(media_ids=[...])`."
                )
            }

        return await _stored_response(
            wid,
            url,
            post_ids,
            file.mime_type or "application/octet-stream",
            file.file_name or None,
            fileName=file.file_name,
        )
    except Exception as e:
        logger.error("[MCP add_media file] Error: %s", e, exc_info=True)
        return {"error": "Failed to store the file from ChatGPT."}


# `add_media(url=...)` fetches and stores the link through the Next.js
# `media-ingest` route (`ingestUrl`, `src/lib/media/ingest-url.ts`), the same
# store `POST /api/v1/media` uses, instead of `fetch_and_upload_from_url` here.
# The rate limit and the attach stay here either way. ON since 2026-10-23, once
# that route was live on prd.
MEDIA_INGEST_VIA_NEXT = True


async def _add_from_url(wid: str, source_url: str, post_ids: list[str]) -> dict[str, Any]:
    """`add_media(url=...)`: fetch a public link server-side (SSRF-safe)."""
    wait = url_fetch_limiter.retry_after(get_user_id())
    if wait:
        logger.warning("[MCP add_media url] rate limited user=%s", get_user_id())
        return {
            "error": (
                f"Too many URL uploads in a short time. Try again in {max(1, round(wait / 60))} "
                "minute(s), or use `add_media(upload={})` for local files."
            )
        }
    if MEDIA_INGEST_VIA_NEXT:
        return await _add_from_url_via_next(wid, source_url, post_ids)
    try:
        logger.info("[MCP add_media url] workspace=%s host=%s", wid, _url_host(source_url))
        try:
            stored = await asyncio.wait_for(
                asyncio.to_thread(fetch_and_upload_from_url, wid, source_url, prefix="upload"),
                timeout=60,
            )
        except asyncio.TimeoutError:
            # error-reporting: log-only — deliberately. No `exc_info`, so the
            # bridge in `analytics/errors.py` leaves it alone: a 60s timeout
            # fetching a user-supplied URL is a slow remote host, not a line of
            # our code anyone would change.
            logger.error("[MCP add_media url] upload timed out after 60s")
            return {"error": "Upload timed out after 60 seconds."}
        if isinstance(stored, UrlUploadFailure):
            return _url_upload_failure_response(stored)

        # The type was read from the bytes when the file was stored; the
        # library record and the duration probe take it from the stored URL.
        return await _stored_response(wid, stored, post_ids, _mime_from_stored_url(stored), source_url)
    except Exception as e:
        logger.error("[MCP add_media url] Error: %s", e, exc_info=True)
        return {"error": "Failed to upload media."}


async def _add_from_url_via_next(wid: str, source_url: str, post_ids: list[str]) -> dict[str, Any]:
    """`_add_from_url` with the fetch, store and library record in Next.js.

    Answers exactly as the Python path does: the route's failure is the same
    `UrlUploadFailure`, worded by `_url_upload_failure_response`, and a stored
    file is registered there with the type the Python derives, then attached
    here by `_attach_to_posts`.
    """
    try:
        logger.info("[MCP add_media url] workspace=%s host=%s (via Next.js)", wid, _url_host(source_url))
        try:
            answer = await asyncio.to_thread(
                nextjs_client.ingest_media, wid, source_url, actor_id=get_user_id()
            )
        except httpx.TimeoutException:
            # error-reporting: log-only — the route's own fetch gives up at 60s;
            # past that the remote host is slow, not a line of ours.
            logger.error("[MCP add_media url] upload timed out after 60s")
            return {"error": "Upload timed out after 60 seconds."}
        failure = answer.get("failure")
        if isinstance(failure, dict):
            return _url_upload_failure_response(
                UrlUploadFailure(
                    str(failure.get("code") or "storage_failed"),
                    status=failure.get("status"),
                    size=failure.get("size"),
                    max_size=failure.get("maxSize"),
                )
            )
        response: dict[str, Any] = {
            "success": True,
            "url": answer["url"],
            "mediaId": answer["mediaId"],
            "type": answer["type"],
        }
        if post_ids:
            response.update(await _attach_to_posts(wid, answer["url"], post_ids, updated_by=get_user_id()))
        return response
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own `$exception`.
        logger.error("[MCP add_media url] Next.js failed: %s", e)
        return {"error": "Failed to upload media."}
    except Exception as e:
        logger.error("[MCP add_media url] Error: %s", e, exc_info=True)
        return {"error": "Failed to upload media."}


_EXT_TO_MIME = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "gif": "image/gif",
    "webp": "image/webp",
    "avif": "image/avif",
    "mp4": "video/mp4",
    "mov": "video/quicktime",
    "webm": "video/webm",
    "pdf": "application/pdf",
}


def _mime_from_stored_url(stored_url: str) -> str:
    """The type of a file we stored, from the extension our store gave it."""
    path = unquote(urlparse(stored_url).path)
    ext = path.rsplit(".", 1)[-1].lower() if "." in path.rsplit("/", 1)[-1] else ""
    return _EXT_TO_MIME.get(ext, "application/octet-stream")


async def _add_upload_address(
    wid: str, upload: UploadRequest, post_ids: list[str]
) -> dict[str, Any]:
    """`add_media(upload=...)`: a one-time address for one curl.

    That one request stores the file, adds it to the library and attaches it
    to every listed post (`app/uploads/router.py`); its JSON response is the
    result, so no further Antwork call is needed.
    """
    mime_type, byte_size = upload.mime_type, upload.byte_size
    cap = None
    if mime_type:
        cap = upload_size_cap_for_mime(mime_type)
        if cap is None:
            return {
                "error": (
                    f"Unsupported mime_type {mime_type!r}. Allowed: image/png, "
                    "image/jpeg, image/gif, image/webp, image/avif, video/mp4, "
                    "video/quicktime, video/webm, application/pdf."
                )
            }
    # 0 is a model's placeholder for "size unknown", not a size: on 2026-10-18
    # one agent sent it for an image and a video and was refused twice. The
    # endpoint checks the real bytes anyway.
    if byte_size:
        limit = cap or upload_size_cap_for_mime("video/mp4") or 0
        if byte_size <= 0 or byte_size > limit:
            kind = "image" if mime_type and mime_type.startswith("image/") else "video/PDF"
            return {
                "error": (
                    f"byte_size {byte_size} out of range for {kind} "
                    f"(max {_mb(limit)})."
                )
            }

    try:
        ticket = await asyncio.to_thread(mint_upload_ticket, get_user_id(), wid, post_ids)
    except Exception:
        logger.exception("[MCP add_media upload] cannot mint an upload ticket")
        return {
            "error": (
                "Antwork could not issue an upload address. The user can add the "
                "file at the post's `mediaUrl` (the post in the Antwork composer "
                "with media open) or on the Media page at `libraryUrl`; "
                "`add_media(url=...)` takes a public URL."
            ),
            "libraryUrl": _workspace_page_url(wid, "media"),
        }

    upload_url = f"{AGENT_PUBLIC_URL}/uploads/{ticket}"
    upload_host = urlparse(AGENT_PUBLIC_URL).hostname or AGENT_PUBLIC_URL
    logger.info(
        "[MCP add_media upload] workspace=%s posts=%d mime=%s size=%s",
        wid, len(post_ids), mime_type, byte_size,
    )
    return {
        "uploadUrl": upload_url,
        "method": "PUT",
        "expiresInSeconds": UPLOAD_TICKET_TTL,
        "attachesTo": post_ids,
        "instruction": (
            "Run (in your shell or code execution sandbox): "
            f"curl -sS -X PUT --data-binary @<local_path> '{upload_url}'. "
            "The JSON it prints is the result: the stored file's mediaId and url, "
            "and which posts it was attached to (attached / notAttached). No "
            "further Antwork call is needed. The address works once."
        ),
        # A sandbox with a network allowlist (Claude's code execution) refuses
        # the PUT until the user allows our host. Seen 2026-10-15 with the old
        # storage.googleapis.com address: blocked, the model base64-encoded the
        # file into an upload tool, which failed. Naming the block and its fix
        # stops that improvisation.
        "ifUploadBlocked": (
            f"The upload goes to {upload_host}. If it cannot connect (a sandbox "
            "network allowlist), the user can allow that domain: on claude.ai "
            "under Settings > Capabilities, then retry the same command within "
            f"{UPLOAD_TICKET_TTL // 60} minutes. Otherwise the user adds the file "
            "in Antwork: the post's `mediaUrl` opens it in the composer with media "
            "open, and `libraryUrl` is the Media page."
        ),
        "libraryUrl": _workspace_page_url(wid, "media"),
    }


def _media_outside_workspace(wid: str, media_urls: list[str], allowed: set[str]) -> list[str]:
    """The URLs that are neither this workspace's library or storage nor in `allowed`."""
    candidates = [
        u for u in dict.fromkeys(media_urls or [])
        if isinstance(u, str) and u and u not in allowed and not _is_workspace_storage_url(u, wid)
    ]
    if not candidates:
        return []
    in_library = get_media_types_by_url(wid, candidates)
    return [u for u in candidates if u not in in_library]


def _is_workspace_storage_url(media_url: str, wid: str) -> bool:
    """A Firebase Storage download URL for an object under this workspace."""
    try:
        parsed = urlparse(media_url)
    except ValueError:
        # error-reporting: log-only — an unparseable string is simply not one.
        return False
    if parsed.scheme != "https" or (parsed.hostname or "").lower() != "firebasestorage.googleapis.com":
        return False
    _, sep, encoded = parsed.path.partition("/o/")
    return bool(sep) and unquote(encoded).startswith(f"workspaces/{wid}/")


async def _add_library_items(
    wid: str, media_ids: list[str], media_urls: list[str], post_ids: list[str]
) -> dict[str, Any]:
    """`add_media(media_ids=... | media_urls=...)`: append library items to posts.

    Every item is checked against the workspace: an id must name a media doc
    in it, a URL must be one of its library files or its storage. One that is
    not is listed in `notFound`, and the rest still go on the posts.
    """
    if not post_ids:
        return _invalid_add_media(
            "`media_ids` / `media_urls` are already in the library; pass "
            "`attach_to_post_ids` with the posts to add them to."
        )

    urls: list[str] = []
    not_found: list[str] = []
    for mid in dict.fromkeys(m.strip() for m in media_ids if isinstance(m, str) and m.strip()):
        item = await asyncio.to_thread(get_media_by_id, mid)
        if not item or item.get("workspaceId") != wid or not item.get("url"):
            not_found.append(mid)
        elif item["url"] not in urls:
            urls.append(item["url"])

    wanted = list(dict.fromkeys(u.strip() for u in media_urls if isinstance(u, str) and u.strip()))
    if wanted:
        in_library = await asyncio.to_thread(get_media_types_by_url, wid, wanted)
        for media_url in wanted:
            if media_url in in_library or _is_workspace_storage_url(media_url, wid):
                if media_url not in urls:
                    urls.append(media_url)
            else:
                not_found.append(media_url)

    if not urls:
        return {
            "error": "media_not_found",
            "message": (
                "None of those are in this workspace's media library. `list_media` "
                "lists what is there."
            ),
            "notFound": not_found,
        }

    result = await _attach_to_posts(wid, urls, post_ids, updated_by=get_user_id())
    response: dict[str, Any] = {"success": True, "mediaUrls": urls, **result}
    if not_found:
        response["notFound"] = not_found
    return response


@mcp.tool(annotations=_annot("Delete media item", destructive=True))
@requires("media")
async def delete_media(media_id: str, workspace_id: str | None = None) -> dict[str, Any]:
    """Delete a media item from the workspace media library.

    This removes the Firestore record. The file in storage may still exist
    but will no longer appear in the media library.

    Args:
        media_id: The media item ID to delete.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    if MEDIA_LIBRARY_VIA_NEXT:
        return await _delete_media_via_next(media_id, workspace_id)
    item = await asyncio.to_thread(
        get_media_by_id, media_id
    )
    if not item:
        return {"error": "Media not found."}
    # Verify the user has access to the workspace this media belongs to
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or item.get("workspaceId") != user_wid:
        return {"error": "Media not found."}

    # Refuse to delete a file a post is still using.
    #
    # The web media library already does this — its bulk delete only offers
    # files it computes as unused — so without this the same operation had two
    # safety levels, and the looser one was the one a model drives on its own
    # from "tidy up my media library".
    #
    # It is not merely cosmetic. `get_media_types_by_url` gives the publish
    # guards a second opinion on whether an attachment is a video, precisely
    # because reading the type off the URL extension misfires on files stored
    # without one. Deleting the library document removes that second opinion,
    # so a later publish can be falsely refused — the exact failure the
    # fallback was written to prevent.
    in_use = await asyncio.to_thread(find_posts_using_media, user_wid, item.get("url", ""))
    if in_use:
        return {
            "error": (
                f"{item.get('name') or 'That file'} is attached to "
                f"{len(in_use)} post(s). Remove it from them first, then delete it."
            ),
            "usedInPosts": in_use,
        }

    try:
        await asyncio.to_thread(delete_media_item, media_id)
        return await _stamp_connections({"success": True, "deletedMediaId": media_id}, user_wid)
    except Exception as e:
        logger.error("[MCP delete_media] Error: %s", e, exc_info=True)
        return {"error": f"Failed to delete media {media_id}."}


async def _delete_media_via_next(media_id: str, workspace_id: str | None) -> dict[str, Any]:
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid:
        return {"error": "Media not found."}
    try:
        await asyncio.to_thread(
            nextjs_client.delete_media, user_wid, actor_id=get_user_id(), media_id=media_id
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — not this workspace's file, or still on a post.
        payload = refusal.payload
        if payload.get("error") == "media_in_use":
            in_use = payload.get("usedInPosts") or []
            return {
                "error": (
                    f"{payload.get('name') or 'That file'} is attached to "
                    f"{len(in_use)} post(s). Remove it from them first, then delete it."
                ),
                "usedInPosts": in_use,
            }
        return {"error": "Media not found."}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP delete_media] route failed: %s", e)
        return {"error": f"Failed to delete media {media_id}."}
    except Exception as e:
        logger.error("[MCP delete_media] Error: %s", e, exc_info=True)
        return {"error": f"Failed to delete media {media_id}."}
    return await _stamp_connections({"success": True, "deletedMediaId": media_id}, user_wid)


async def _fetch_recent_posts_for_platforms(
    workspace_id: str,
    accounts: list[dict],
    target_platforms: list[str],
    max_posts_per_account: int = 5,
) -> dict[str, list[dict]]:
    """Fetch recent posts from connected accounts matching target platforms.

    Returns {account_id: [posts]} — keyed by account so workspaces with
    multiple accounts on the same platform (e.g., two LinkedIn accounts)
    don't collapse into one entry. Failures are logged and skipped.
    """
    from app.mcp import post_cache

    matching = [
        a for a in accounts
        if a.get("platform") in target_platforms
        and a.get("id")
        and _token_can_publish(a.get("tokenHealthStatus"))
    ]
    if not matching:
        return {}

    result: dict[str, list[dict]] = {}

    async def _fetch_one(account: dict) -> None:
        platform = account["platform"]
        account_id = account["id"]

        cached = post_cache.get(workspace_id, account_id, min_count=max_posts_per_account)
        if cached is not None:
            result[account_id] = cached
            return

        try:
            posts = await asyncio.to_thread(
                nextjs_client.fetch_posts,
                workspace_id,
                account_id,
                platform,
                max_posts_per_account,
            )
            post_cache.put(workspace_id, account_id, posts)
            result[account_id] = posts
        except Exception as e:
            # error-reporting: log-only — per-account and best-effort; the
            # other accounts still return, and the cache retries next call.
            logger.warning(
                "[MCP] Failed to fetch recent %s posts for account %s: %s",
                platform, account_id, e,
            )

    await asyncio.gather(*[_fetch_one(a) for a in matching])
    return result


# ---------------------------------------------------------------------------
# Workspace identity tools
# ---------------------------------------------------------------------------


# `update_workspace` writes through the Next.js `update-workspace` route
# (`editWorkspace` in `src/lib/workspaces/update-workspace.ts`), the function the
# web app's identity modal and `PATCH /api/v1/workspaces/{id}` call, instead of
# validating and writing here. ON since 2026-10-23.
WORKSPACE_WRITES_VIA_NEXT = True


def _workspace_edit_refusal(payload: dict[str, Any]) -> dict[str, Any]:
    """The route's refusal, in the sentences `update_workspace` has always used."""
    code = payload.get("error")
    value = payload.get("value")
    if code == "invalid_name":
        if payload.get("reason") == "empty":
            return {"error": "Workspace name cannot be empty."}
        return {"error": "Workspace name must be 60 characters or fewer."}
    if code == "invalid_website":
        return {"error": "website must be an https:// URL (or empty to clear it)."}
    if code == "invalid_logo_url":
        return {"error": "logo_url must be an https:// URL (or empty to clear it)."}
    if code == "invalid_preferred_times":
        return {"error": f"Invalid time format '{value}'. Use HH:MM (e.g. '09:00')."}
    if code == "invalid_timezone":
        return {"error": f"Unknown timezone '{value}'. Use an IANA name, e.g. 'Europe/Madrid'."}
    if code == "no_fields":
        return {"error": "No fields to update. Provide at least one parameter."}
    return {"error": payload.get("message") or "Failed to update the workspace."}


async def _update_workspace_via_next(wid: str, fields: dict[str, Any]) -> dict[str, Any]:
    try:
        saved = await asyncio.to_thread(
            nextjs_client.update_workspace, wid, actor_id=get_user_id(), fields=fields
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a field the rules refuse; the model is told which.
        return _workspace_edit_refusal(refusal.payload)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP update_workspace] route failed for workspace %s: %s", wid, e)
        return {"error": "Failed to update the workspace."}
    except Exception:
        logger.exception("[MCP update_workspace] failed for workspace %s", wid)
        return {"error": "Failed to update the workspace."}
    forget_workspace(wid)
    result: dict[str, Any] = {
        "success": True,
        "workspaceId": wid,
        "updatedFields": saved.get("updatedFields") or [],
    }
    if saved.get("workspace"):
        result["workspace"] = saved["workspace"]
    return await _stamp_connections(result, wid)


@mcp.tool(name="update_workspace", annotations=_annot("Update workspace", destructive=True))
@requires("write")
async def update_workspace_tool(
    name: str | None = None,
    website: str | None = None,
    logo_url: str | None = None,
    timezone: str | None = None,
    preferred_times: list[str] | None = None,
    tag_outbound_links: bool | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Update the workspace's identity (name, website, logo) or its settings.

    Only the fields passed change. The result's `workspace` is the workspace
    as saved, settings included.

    Args:
        name: The workspace / brand name (60 characters max).
        website: Brand website URL.
        logo_url: URL to the brand logo image.
        timezone: IANA timezone for scheduling, e.g. "Europe/Madrid".
        preferred_times: Preferred posting times as HH:MM, e.g. ["09:00", "18:00"].
        tag_outbound_links: Append UTM parameters to links on the workspace's own
            website when a post publishes, so clicks stop reading as "direct"
            traffic. Needs `website` set; no other site's links are touched.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    # One tool where there were two (`update_workspace_identity`,
    # `update_workspace_settings`). Neither was needed from a chat, and both wrote the same
    # document through the same function, so two
    # descriptions in every session's tool list bought nothing.
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    if WORKSPACE_WRITES_VIA_NEXT:
        fields = {
            key: value
            for key, value in (
                ("name", name),
                ("website", website),
                ("logoUrl", logo_url),
                ("timezone", timezone),
                ("preferredTimes", preferred_times),
                ("tagOutboundLinks", tag_outbound_links),
            )
            if value is not None
        }
        return await _update_workspace_via_next(wid, fields)

    updates: dict[str, Any] = {}
    updated_fields: list[str] = []

    if name is not None:
        trimmed = name.strip()
        if not trimmed:
            return {"error": "Workspace name cannot be empty."}
        if len(trimmed) > 60:
            return {"error": "Workspace name must be 60 characters or fewer."}
        updates["name"] = trimmed
        updated_fields.append("name")
    # https only, with a real hostname, or empty to clear. Both values are
    # fetched server-side later (logo inlining).
    # A bare `example.com` gets https:// rather than an error.
    website = _with_https(website)
    logo_url = _with_https(logo_url)
    for label, value in (("website", website), ("logo_url", logo_url)):
        if value and not _is_https_url(value):
            return {"error": f"{label} must be an https:// URL (or empty to clear it)."}
    if website is not None:
        updates["website"] = website
        updated_fields.append("website")
    if logo_url is not None:
        updates["logoUrl"] = logo_url
        updated_fields.append("logoUrl")
    if timezone is not None:
        updates["settings.defaultPostingSchedule.timezone"] = timezone
        updated_fields.append("timezone")
    if preferred_times is not None:
        time_pattern = re.compile(r"^\d{2}:\d{2}$")
        for t in preferred_times:
            if not time_pattern.match(t):
                return {"error": f"Invalid time format '{t}'. Use HH:MM (e.g. '09:00')."}
        updates["settings.defaultPostingSchedule.preferredTimes"] = preferred_times
        updated_fields.append("preferredTimes")
    if tag_outbound_links is not None:
        updates["settings.tagOutboundLinks"] = tag_outbound_links
        updated_fields.append("tagOutboundLinks")

    if not updates:
        return {"error": "No fields to update. Provide at least one parameter."}

    try:
        await asyncio.to_thread(_update_workspace, wid, updates)
    except Exception:
        logger.exception("[MCP update_workspace] failed for workspace %s", wid)
        return {"error": "Failed to update the workspace."}

    result: dict[str, Any] = {"success": True, "workspaceId": wid, "updatedFields": updated_fields}
    # The workspace as saved (identity and scheduling settings), which is what
    # `get_workspace_settings` used to be called for afterwards. The write
    # drops the cached document, so this read is fresh.
    try:
        workspace = await asyncio.to_thread(get_workspace, wid)
    except Exception as e:
        # error-reporting: log-only — the write committed; only the echo is lost.
        logger.warning("[MCP update_workspace] re-read failed: %s", e)
        workspace = None
    if workspace:
        result["workspace"] = _workspace_block(wid, workspace)
    return await _stamp_connections(result, wid)


# ---------------------------------------------------------------------------
# Instrumentation
# ---------------------------------------------------------------------------


def _instrument_registered_tools(server) -> int:
    """Wrap every registered tool so an escaping exception is reported.

    This covers the *other* failure mode. Tools signal expected failures by
    returning ``{"error": ...}``, and those are logged at the `except` site and
    picked up by the bridge in `app/analytics/errors.py`. What is left is an
    exception that escapes a tool body entirely — no `except` ran, so nothing
    logged it, and FastMCP turns it into ``isError: true`` several layers away
    where the traceback is already gone.

    Done here, once, rather than by editing 39 decorator lines: a wrapper on
    each definition is 39 chances to forget the 40th. Safe because
    `Tool.from_function` computes `fn_metadata`, `parameters` and
    `output_schema` at registration time and `Tool.run` looks up `self.fn` at
    call time, so replacing `fn` afterwards cannot change the advertised
    schema. `tests/mcp/test_tool_instrumentation.py` fails loudly if a future
    SDK version breaks either assumption.

    The exception is re-raised: FastMCP still builds the same `isError` result
    the client was getting before.
    """
    count = 0
    for tool in server._tool_manager.list_tools():
        tool.fn = _reporting_wrapper(tool.name, tool.fn)
        count += 1
    return count


def _reporting_wrapper(registered_tool_name: str, fn):
    # Named `registered_tool_name`, not `tool_name`, and the distinction is
    # load-bearing: this value comes from `_tool_manager.list_tools()` and is
    # therefore bounded, whereas `tool_name` in `main.py` is read off the
    # client's request body. `tests/test_fingerprint_stability.py` allowlists
    # only the former, so passing a client-supplied name into a grouping key
    # fails the suite instead of quietly minting an issue per call.
    @functools.wraps(fn)
    async def wrapped(*args, **kwargs):
        try:
            result = await fn(*args, **kwargs)
        except Exception as exc:
            mcp_sdk.record_tool_raised(registered_tool_name)
            # Grouped per (tool, exception type). Not per user, not per message
            # — one broken tool is one issue however many people hit it.
            errors.report_error(
                exc,
                f"mcp.tool.{registered_tool_name}",
                fingerprint=(
                    f"mcp_tool_raised:{registered_tool_name}:{type(exc).__name__}"
                ),
                tool_name=registered_tool_name,
            )
            raise
        # The outcome `$mcp_tool_call` reports: tools refuse by returning
        # `{"error": ...}`, which the SDK alone reads as a success.
        mcp_sdk.record_tool_result(result)
        return result

    return wrapped


_INSTRUMENTED_TOOL_COUNT = _instrument_registered_tools(mcp)


def _inline_schema_refs(server) -> int:
    """Rewrite every advertised input schema without `$ref` / `$defs`.

    A Pydantic model parameter (`UploadRequest` on `add_media`) is
    emitted as `{"$ref": "#/$defs/ChatGptFile"}`, a property with no `type`.
    Anthropic's connector directory asks for a `type` on every parameter,
    and OpenAI's Apps SDK documents a file
    parameter as an inline `type: object`. Inlining satisfies both.

    Only the advertised `parameters` change. Calls are still validated by
    `fn_metadata`, so the argument model is exactly what it was. The model's
    docstring is not carried over: it is a note to us, and every session would
    pay for it in the tool list.
    """
    inlined = 0
    for tool in server._tool_manager._tools.values():
        params = tool.parameters
        defs = params.get("$defs")
        if not defs:
            continue

        def resolve(node):
            if isinstance(node, dict):
                ref = node.get("$ref")
                if isinstance(ref, str) and ref.startswith("#/$defs/"):
                    target = {k: v for k, v in defs[ref.rsplit("/", 1)[-1]].items() if k != "description"}
                    return resolve({**target, **{k: v for k, v in node.items() if k != "$ref"}})
                return {k: resolve(v) for k, v in node.items()}
            if isinstance(node, list):
                return [resolve(v) for v in node]
            return node

        tool.parameters = resolve({k: v for k, v in params.items() if k != "$defs"})
        inlined += 1
    return inlined


_SCHEMA_REFS_INLINED = _inline_schema_refs(mcp)


# ---------------------------------------------------------------------------
# Argument normalization
# ---------------------------------------------------------------------------


_CAMEL_BOUNDARY_1 = re.compile(r"(.)([A-Z][a-z]+)")
_CAMEL_BOUNDARY_2 = re.compile(r"([a-z0-9])([A-Z])")


def _camel_to_snake(name: str) -> str:
    """Convert a camelCase or PascalCase key to snake_case.

    `accountId` -> `account_id`, `userTags` -> `user_tags`. A key that is
    already snake_case passes through unchanged.
    """
    step = _CAMEL_BOUNDARY_1.sub(r"\1_\2", name)
    return _CAMEL_BOUNDARY_2.sub(r"\1_\2", step).lower()


def _normalize_tool_arguments(arguments: Any, known: frozenset[str]) -> Any:
    """Reconcile the argument keys a host sent with the names a tool declares.

    Every payload this server RETURNS is camelCase (`accountId`, `postId`),
    while tool arguments are snake_case (`account_id`, `post_id`). A host that
    echoes a returned field name back as an argument therefore sends a key the
    tool cannot bind, and the SDK rejects the whole call one layer above the
    tool body — before `_resolve_wid`, the permission guard, or any readable
    `{"error": ...}` gets to answer. Two key-only fixes:

      - camelCase -> snake_case when the snake_case form is a real parameter,
        so `accountId` reaches `account_id`.
      - drop a key that matches no parameter (e.g. a `status` argument that
        does not exist), which is what the SDK's own extra-field handling does,
        but without failing the whole call.

    Values are never touched. An exact key always wins over a remapped one, so
    a payload that carries both forms keeps the exact match.
    """
    if not isinstance(arguments, dict) or not known:
        return arguments
    normalized = {k: v for k, v in arguments.items() if k in known}
    dropped: list[str] = []
    for key, value in arguments.items():
        if key in known:
            continue
        snake = _camel_to_snake(key)
        if snake in known and snake not in normalized:
            normalized[snake] = value
        else:
            dropped.append(key)
    if dropped:
        # Pruning is silent by design, but a dropped key is the evidence when a
        # call still fails downstream — e.g. the host sent a name we do not map,
        # so a required argument stayed absent. Name the keys so the next one is
        # diagnosable. Log tier: we know what this is and the call recovers.
        logger.info("[MCP] normalizer dropped unmapped argument keys: %s", sorted(dropped))
    return normalized


#: Cut tools a client with a stale tool list still calls, and what replaced
#: each. The SDK's bare "Unknown tool" gave a model nothing to retry with, so an
#: agent could call a cut tool again and again before finding its replacement.
#: A name that is also in `LEGACY_TOOL_ALIASES` is served, not refused; the
#: message stays for the day its alias is dropped.
REMOVED_TOOLS: dict[str, str] = {
    "upload_media": "Use `add_media`.",
    "attach_chatgpt_file": "Use `add_media(file=...)`.",
    "request_upload_url": "Use `add_media(upload={})`, which returns the upload address.",
    "register_uploaded_media": (
        "Nothing to register: an `add_media(upload={})` upload attaches the file itself. "
        "If the post still has no media, its `mediaUrl` is where to add it."
    ),
    "whoami": "Use `list_workspaces`.",
    "get_workspace_settings": "Use `get_post_context` to read them, `update_workspace` to change them.",
    "get_calendar": "Use `list_posts(group_by_day=True)`.",
    "schedule_campaign": "Use `schedule_post(campaign_id=...)`.",
    "publish_campaign": "Use `publish_post(campaign_id=...)`.",
    "retry_failed_post": "Use `publish_post(post_id=...)` on the failed post.",
    "disconnect_social_account": (
        "Disconnecting an account happens in the Antwork web app, on the Connections page, "
        "because it can change the bill."
    ),
}


def _present(args: dict[str, Any], *keys: str) -> dict[str, Any]:
    """The named arguments the caller actually sent, minus nulls."""
    return {k: args[k] for k in keys if args.get(k) is not None}


def _legacy_attach_chatgpt_file(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    out = _present(args, "file", "workspace_id")
    if args.get("attach_to_post_id"):
        out["attach_to_post_ids"] = [args["attach_to_post_id"]]
    return "add_media", out


def _legacy_upload_media(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    out = _present(args, "workspace_id")
    if args.get("image_url"):
        out["url"] = args["image_url"]
    return "add_media", out


def _legacy_request_upload_url(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    return "add_media", {"upload": _present(args, "mime_type", "byte_size"), **_present(args, "workspace_id")}


def _legacy_get_calendar(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    return "list_posts", {"group_by_day": True, **_present(args, "date_from", "date_to", "workspace_id")}


def _legacy_schedule_campaign(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    return "schedule_post", _present(args, "scheduled_for", "campaign_id", "post_ids", "workspace_id")


def _legacy_publish_campaign(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    return "publish_post", _present(args, "campaign_id", "post_ids", "workspace_id")


def _legacy_retry_failed_post(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    return "publish_post", _present(args, "post_id", "workspace_id")


#: Cut tools still served, under their old names and argument shapes, by the
#: tool that replaced each.
#:
#: A published ChatGPT app keeps the tool list it was published with, which can
#: predate a cut: one advertising `attach_chatgpt_file` and not `add_media`
#: would leave an image attached in ChatGPT with no tool that could take it.
#: These names are never listed, so every other client still sees the current
#: surface. Drop an alias once the name stops arriving: the `[MCP] legacy tool`
#: log line counts it.
#:
#: Each entry: the old tool's parameter names (so camelCase keys normalize the
#: same way a live tool's do), and the translation to the new call.
LEGACY_TOOL_ALIASES: dict[str, tuple[frozenset[str], Any]] = {
    "attach_chatgpt_file": (frozenset({"file", "attach_to_post_id", "workspace_id"}), _legacy_attach_chatgpt_file),
    "upload_media": (frozenset({"image_url", "mime_type", "workspace_id"}), _legacy_upload_media),
    "request_upload_url": (frozenset({"mime_type", "byte_size", "workspace_id"}), _legacy_request_upload_url),
    "whoami": (frozenset(), lambda args: ("list_workspaces", {})),
    "get_workspace_settings": (frozenset({"workspace_id"}), lambda args: ("list_workspaces", {})),
    "get_calendar": (frozenset({"date_from", "date_to", "workspace_id"}), _legacy_get_calendar),
    "schedule_campaign": (
        frozenset({"scheduled_for", "campaign_id", "post_ids", "workspace_id"}),
        _legacy_schedule_campaign,
    ),
    "publish_campaign": (frozenset({"campaign_id", "post_ids", "workspace_id"}), _legacy_publish_campaign),
    "retry_failed_post": (frozenset({"post_id", "workspace_id"}), _legacy_retry_failed_post),
}


def _normalize_registered_tool_arguments(server) -> int:
    """Snake-case and prune tool-call keys before the SDK validates them.

    Same reach-into-the-registry approach as `_instrument_registered_tools`,
    but on the tool manager's `call_tool` (which receives the raw arguments)
    rather than `Tool.fn` (the body). Wrapping the body cannot help: a shape
    mismatch is rejected during validation, before the body ever runs.
    `tests/mcp/test_argument_normalization.py` guards the SDK assumptions.
    """
    manager = server._tool_manager
    known_by_tool = {
        tool.name: frozenset((tool.parameters or {}).get("properties", {}))
        for tool in manager.list_tools()
    }
    original_call_tool = manager.call_tool

    @functools.wraps(original_call_tool)
    async def call_tool(name, arguments=None, *args, **kwargs):
        if name not in known_by_tool and name in LEGACY_TOOL_ALIASES:
            old_keys, translate = LEGACY_TOOL_ALIASES[name]
            old_args = _normalize_tool_arguments(arguments or {}, old_keys) if old_keys else {}
            new_name, arguments = translate(old_args if isinstance(old_args, dict) else {})
            logger.info("[MCP] legacy tool %s served by %s", name, new_name)
            name = new_name
        if name not in known_by_tool and name in REMOVED_TOOLS:
            raise ToolError(
                f"`{name}` no longer exists. {REMOVED_TOOLS[name]} "
                "Refresh this server's tool list."
            )
        known = known_by_tool.get(name)
        if known and isinstance(arguments, dict):
            arguments = _normalize_tool_arguments(arguments, known)
        return await original_call_tool(name, arguments, *args, **kwargs)

    manager.call_tool = call_tool
    return len(known_by_tool)


_NORMALIZED_TOOL_COUNT = _normalize_registered_tool_arguments(mcp)

#: Every tool name this server advertises.
#:
#: Exists so the middleware can bound a client-supplied `params.name` before it
#: reaches a fingerprint. `tools/call` carries whatever name the client felt like
#: sending — and an LLM inventing a tool that does not exist is the ordinary
#: case, not an attack — so interpolating it straight into a grouping key mints a
#: fresh PostHog issue per hallucination. Anything not in here folds to
#: `unregistered`, which is one issue meaning "clients are calling tools we do
#: not have" rather than an unbounded stream of them.
REGISTERED_TOOL_NAMES: frozenset[str] = frozenset(
    tool.name for tool in mcp._tool_manager.list_tools()
)
