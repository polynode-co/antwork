"""MCP server exposing Antwork workspace tools and resources.

Runs as a Streamable HTTP transport mounted on the FastAPI app at /mcp.
Authenticates via OAuth Bearer token. The token is user-scoped — a single
token grants access to all workspaces the user belongs to.

If the user has one workspace, it's auto-selected. If multiple, the resolution
ladder in `_resolve_wid` handles it and every workspace-scoped result carries
the workspace list inline (`workspaceHeader`), so `list_workspaces` is a tool
of last resort rather than a required first step.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from mcp.server.mcpserver import MCPServer
from mcp.types import Icon, ToolAnnotations
from pydantic import BaseModel

from app import analytics
from app.analytics import errors, events
from app.config import AGENT_PUBLIC_URL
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
    bump_connections_modified_at,
    get_connections_modified_at,
    get_workspace,
    get_workspace_daily_metrics,
    get_workspace_settings,
)
from app.firestore.workspace import (
    update_workspace as _update_workspace,
)
from app.mcp import nextjs_client, pinterest_boards, platform_rules, post_defaults, ui_errors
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
    host_supports_ui,
    host_supports_ui_actions,
    peek_pending_payment_accounts,
    peek_social_accounts,
    resolve_workspace_id,
)
from app.mcp.rate_limit import url_fetch_limiter
from app.mcp.weighted_count import weighted_length
from app.storage.firebase_storage import (
    InvalidMediaPayload,
    UrlUploadFailure,
    fetch_and_upload_from_url,
    finalize_signed_upload,
    mint_signed_upload_url,
    probe_video_duration_seconds,
    upload_from_url,
    upload_image_to_storage,
    upload_size_cap_for_mime,
)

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
    the enriched reads used by the iframes hoist it to the top level.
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
        return media_problem

    settings_problem = platform_rules.check_platform_settings_for_publish(platform, post)
    if settings_problem:
        # The card's own settings panel is the first place to fix it, but a host
        # that shows no card (or a user who missed it) needs somewhere to go: the
        # post itself in the composer, not "open it in Antwork" and a hunt.
        wid, post_id = post.get("workspaceId"), post.get("id")
        if wid and post_id:
            from app.config import NEXTJS_PUBLIC_URL

            base = NEXTJS_PUBLIC_URL.rstrip("/")
            settings_problem["postUrl"] = f"{base}/workspace/{wid}/compose?postId={post_id}"
    return settings_problem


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
    payload: dict, wid: str, *, with_avatars: bool = False
) -> dict[str, Any]:
    """Annotate a tool response with workspace-context freshness signals.

    The account list rides on EVERY workspace-scoped result, not just the ones
    whose iframe needs it. It used to be peek-only unless a caller opted in,
    which meant it was absent from about two thirds of results — and the model
    is told to read it instead of calling `list_social_accounts`, so an absence
    sends it straight back to the tool. One Firestore query here replaces an
    entire MCP round-trip the user waits for.

    `with_avatars=True` additionally inlines `profileImageDataUrl`, which only
    an iframe can render. It is off by default because it is not free: it
    fetches and base64s every avatar, and the resulting weight is what pushed
    `list_social_accounts` past ChatGPT's tool-result cap on 2026-08-30 — the
    tool succeeded, the model received nothing, and it re-called in a loop.
    The `workspaceAccounts` projection below drops avatars anyway.

    Adds:
      - `connectionsModifiedAt`: workspace's social-account mutation stamp
        (bumped on OAuth callback / disconnect).
      - `activeWorkspace`: `{id, name, switchedAt}` for the resolved
        workspace. `switchedAt` is bumped whenever the user's default
        workspace changes (via `set_default_workspace` or
        `resolve_workspace_id`'s auto-promotion). The default is account-wide,
        so a switch made in one client shows up in every other one.
      - `recentWorkspaceSwitch` (only when fresh — switched in the last
        2 minutes): human-readable hint the LLM can quote to the user.

    Both stamps let the LLM detect that state mutated between turns:
    timestamp deltas signal stale context, the human-readable notice
    surfaces intent so the assistant can mention the switch upfront.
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

    # Resolve the workspace name from the cached user-workspaces list so we
    # don't add an extra Firestore round trip per tool call. get_user_workspaces
    # is already memoized per-request in app.mcp.context.
    workspace_name = ""
    try:
        for w in await get_user_workspaces():
            if w.get("id") == wid:
                workspace_name = w.get("name", "") or ""
                break
    except Exception as e:
        # error-reporting: log-only — the name is cosmetic; the id still
        # identifies the workspace everywhere it matters.
        logger.warning("[MCP _stamp_connections] workspace name read failed: %s", e)

    # The user's workspace list, piggybacked so the model can answer "which
    # workspaces do I have" and resolve a name the user typed without calling
    # `list_workspaces`. That tool plus `list_social_accounts` are frequent
    # calls, often repeated within seconds.
    #
    # Named `workspaceHeader` because it was first added to seed the MCP-App
    # iframes' workspace header, which is gone; the field name is part of the
    # instructions the model reads, so it stays.
    #
    # `get_user_workspaces()` is already memoized per-request and is loaded
    # just above to resolve the name, so shipping the list costs no extra
    # read. Kept lean (no logos) because it rides on every workspace-scoped
    # result the model reads.
    try:
        ws_list = await get_user_workspaces()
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
        # error-reporting: log-only — purely an optimization; the header
        # re-fetches on its own if absent.
        logger.warning("[MCP _stamp_connections] header payload failed: %s", e)

    # Same principle as the header list: the calendar / posts-table iframes
    # each call list_social_accounts on mount to populate their platform
    # pickers. Peek only — if this request never loaded accounts, nothing is
    # shipped and the iframe falls back to fetching, so no tool pays a read it
    # didn't already owe. Kept lean (no tokens, no avatars) because this rides
    # on results the model reads too.
    cached_accounts = peek_social_accounts(wid)
    if cached_accounts is None:
        try:
            if with_avatars:
                cached_accounts = await asyncio.to_thread(
                    get_workspace_social_accounts,
                    wid,
                    inline_avatars=_inline_previews_for_host(),
                )
                # Only the avatar-bearing list is worth caching for the rest of
                # the request; the lean one is loaded at the end of the tool
                # and has no second reader.
                cache_social_accounts(wid, cached_accounts)
            else:
                cached_accounts = await asyncio.to_thread(
                    get_workspace_social_accounts, wid, inline_avatars=False
                )
        except Exception as e:
            # error-reporting: log-only — same contract as the header above.
            # The iframe falls back to fetching, which is what it did before
            # this existed, so a failure here costs a round-trip, not the render.
            logger.warning("[MCP _stamp_connections] account preload failed: %s", e)
            cached_accounts = None
    # Accounts waiting on payment ride alongside, never inside
    # `workspaceAccounts`: the iframes' platform pickers read that list as
    # "accounts you can post to", and these cannot post. Present only when
    # there are some, so the common result carries nothing extra.
    if pending_payment and "pendingPaymentAccounts" not in payload:
        payload["pendingPaymentAccounts"] = pending_payment

    if cached_accounts is not None:
        payload["workspaceAccounts"] = [
            {
                "id": a.get("id"),
                "platform": a.get("platform"),
                "accountName": a.get("accountName") or a.get("name") or "",
                "isActive": a.get("isActive", True),
            }
            for a in cached_accounts
        ]
        # Nothing to post to. A signup that connects the AI first and never
        # opens the app sees no step for this anywhere: on a phone the consent
        # page cannot open the first-account tab (it broke the connector's
        # sign-in), so the chat is the only place left to say it. Stated as a
        # fact, not an instruction; the server instructions say what to do.
        if not any(a.get("isActive", True) for a in cached_accounts):
            payload["workspaceSetup"] = {
                "hasSocialAccounts": False,
                "note": (
                    "No social account is connected to this workspace, so nothing "
                    "can be published yet. get_connection_urls returns the links "
                    "to connect one."
                ),
            }

    # The post card's author block: the one account this post is bound to,
    # avatar included. The card used to call `list_social_accounts` on every
    # mount just to draw this, and a host re-mounts every card in a
    # conversation when it is reopened, so one reload cost one call per card
    # on screen. The list is already in hand above, so this costs no read.
    # Single-post results only (top-level `accountId`), and only where the
    # avatar-bearing list was loaded, so it is one inlined avatar at most.
    account_id = payload.get("accountId")
    if with_avatars and cached_accounts is not None and isinstance(account_id, str):
        bound = next((a for a in cached_accounts if a.get("id") == account_id), None)
        if bound is not None:
            payload["postAccount"] = {
                k: bound[k]
                for k in (
                    "id",
                    "platform",
                    "accountName",
                    "accountHandle",
                    "profileImageUrl",
                    "profileImageDataUrl",
                    "tokenHealthStatus",
                )
                if bound.get(k)
            }

    active: dict[str, Any] = {"id": wid}
    if workspace_name:
        active["name"] = workspace_name
    if switch_ts is not None:
        active["switchedAt"] = switch_ts
        # Recent switch → also emit a plain-English hint. 120s window covers
        # the "user switched, then asked something" interleave without
        # bothering the LLM with stale notices on every subsequent tool call.
        delta = int(time.time()) - switch_ts
        if 0 <= delta < 120:
            label = workspace_name or wid
            payload["recentWorkspaceSwitch"] = (
                f"The active workspace became '{label}' {delta}s ago. If you did "
                "not switch it yourself in this turn, it was switched from another "
                "session — mention it to the user in your reply. Either way, treat "
                "any prior workspace-scoped data you'd cached as stale and re-fetch "
                "what you need from the new workspace before answering."
            )
    payload["activeWorkspace"] = active
    return payload


# ChatGPT flags imperative tool output as a "Suspicious Instruction".
FIRST_DRAFT_NEXT_STEP = (
    "This workspace has no posts yet. Its connected accounts are ready for a "
    "first draft: get_post_context returns an account's recent posts as its "
    "voice, and create_post saves a draft without publishing it."
)


async def _with_first_draft_hint(
    payload: dict[str, Any], wid: str, *, has_active_account: bool | None = None
) -> dict[str, Any]:
    """Add `nextStep: FIRST_DRAFT_NEXT_STEP` to a workspace with accounts and no posts.

    Costs at most two Firestore reads and usually one. The account side is
    free whenever the caller already knows it (`has_active_account`) or the
    stamp put `workspaceAccounts` on the payload, which is every
    workspace-scoped result. The posts side is a `.limit(1)` existence check,
    one read. Only when neither is known (whoami) does it pay for both, and it
    asks about posts first there, because a workspace that has posts settles
    the answer in one read.

    Best-effort: a failed read ships the payload without the hint. Never
    overwrites a `nextStep` the tool set itself, and skips error payloads.
    """
    if not isinstance(payload, dict) or payload.get("error") or "nextStep" in payload:
        return payload

    if has_active_account is None and isinstance(payload.get("workspaceAccounts"), list):
        has_active_account = any(
            a.get("isActive", True) for a in payload["workspaceAccounts"]
        )
    if has_active_account is None:
        cached = peek_social_accounts(wid)
        if cached is not None:
            has_active_account = any(a.get("isActive", True) for a in cached)
    if has_active_account is False:
        return payload

    try:
        if await asyncio.to_thread(workspace_has_posts, wid):
            return payload
        if has_active_account is None and not await asyncio.to_thread(
            workspace_has_active_social_account, wid
        ):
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
    return f"{base}/api/socials/{platform}/connect?{qs}"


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
    out and the user who just connected one is told nothing is there. Each
    entry carries `resumeCheckoutUrl`, the same place the web app sends them.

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
    url = _build_resume_checkout_url(wid)
    pending = [
        {
            **row,
            "isActive": False,
            "billingState": "pending_payment",
            "resumeCheckoutUrl": url,
            "message": PENDING_PAYMENT_MESSAGE,
        }
        for row in rows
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
    instructions=(
        "Antwork is a social media management platform. Use these tools to manage "
        "posts, view connected social accounts, and access analytics for a workspace.\n\n"
        "Workspace selection (READ THIS):\n"
        "- The server auto-selects when the user has one workspace OR when "
        "they've set a default via `set_default_workspace`. In both cases "
        "you can omit `workspace_id` and tools will still work.\n"
        "- If the user has multiple workspaces and no default, the FIRST "
        "thing to do when they name a workspace is call "
        "`set_default_workspace(workspace_id=\"<name or id>\")`. After that, "
        "every workspace-scoped tool resolves to it automatically — you do "
        "NOT need to thread `workspace_id` through follow-up calls.\n"
        "- If the user wants a one-off call against a different workspace "
        "without changing their default, pass `workspace_id` explicitly on "
        "that call. Explicit `workspace_id` always overrides the default.\n"
        "- If a tool returns 'you have multiple workspaces', call "
        "`list_workspaces` (it shows which is `isDefault`) and either pass "
        "`workspace_id` or call `set_default_workspace`. DON'T just ask the "
        "user the same question every turn — set the default once.\n"
        "- `workspace_id` accepts IDs and names, but IDs are exact; prefer "
        "the IDs returned by `list_workspaces` over names that might match "
        "multiple workspaces.\n\n"
        "The answer is usually already in your hand (READ THIS FIRST):\n"
        "- Every workspace-scoped tool result carries `workspaceHeader.workspaces` "
        "— the user's full workspace list with `id`, `name` and `isDefault`. "
        "That is the same data `list_workspaces` returns. If you already have a "
        "result from this turn or the previous one, READ IT. Do not call "
        "`list_workspaces` to learn something the last response already told you.\n"
        "- Every workspace-scoped tool result also carries `workspaceAccounts` "
        "— the workspace's connected accounts as `{id, platform, accountName, "
        "isActive}`. That is what you need to pick an `account_id`. Read it "
        "instead of calling `list_social_accounts` for the ID.\n"
        "- Call `list_workspaces` only when you have no recent result to read, "
        "or when the user asks for workspace detail those two fields omit "
        "(logos, counts). Call `list_social_accounts` only when you need a "
        "field `workspaceAccounts` omits (handles, token health, avatars), or "
        "when the freshness rule below says the stamp moved.\n"
        "- These two often open a conversation, and a repeat call "
        "can re-ask a question answered minutes "
        "earlier. Every one of them costs the user a round-trip they wait for.\n\n"
        "Workspace switches (IMPORTANT — read this once and apply it):\n"
        "- Switching workspace is something the user asks YOU to do — there "
        "is no workspace picker in the rendered iframes. When they say "
        "'switch to X' or 'show me X instead', call "
        "`set_default_workspace(workspace_id=\"X\")`; every later call "
        "without an explicit `workspace_id` then routes to X.\n"
        "- The default is account-wide, so it can also move because another "
        "session switched it. When it does, future tool calls without an "
        "explicit `workspace_id` route to the NEW workspace — your prior "
        "workspace-scoped data goes stale.\n"
        "- Every workspace-scoped tool result includes `activeWorkspace: "
        "{id, name, switchedAt}` (unix seconds). Track the `switchedAt` "
        "value: if a fresh tool call returns a HIGHER `switchedAt` than the "
        "value you saw in your previous workspace-scoped result, the user "
        "switched between turns. Treat prior workspace-scoped data "
        "(list_posts, list_social_accounts, get_performance, …) as stale "
        "and re-fetch what you need from the new workspace before answering.\n"
        "- When a tool response also carries a `recentWorkspaceSwitch` "
        "field (only present briefly after the switch — about 2 minutes), "
        "confirm the workspace in your reply, quoting the name from "
        "`activeWorkspace.name` (e.g. \"You're now looking at 'Sunrise "
        "Coffee' — here's what I see there.\"). Say so even when you made "
        "the switch yourself: it is the user's only confirmation that it "
        "took. Don't repeat the notice across multiple tool calls in the "
        "same turn; once is enough.\n\n"
        "Connection freshness (IMPORTANT — read this once and apply it):\n"
        "- Account connections are mutable. The user can connect or disconnect "
        "accounts in the connections panel between turns. Your prior view of "
        "list_social_accounts can go stale silently.\n"
        "- Every workspace-scoped tool result includes `connectionsModifiedAt` "
        "(unix seconds, bumped whenever an account is connected or "
        "disconnected) AND the current `workspaceAccounts` list. They travel "
        "together, so a result whose stamp has moved is already carrying the "
        "fresh list — the stamp tells you to distrust the account list from "
        "EARLIER turns, not to fetch a new one. Re-read `workspaceAccounts` "
        "from the newest result instead.\n"
        "- Call `list_social_accounts` when the newest result has no "
        "`workspaceAccounts`, or when the user asks about a field it omits "
        "(handles, token health, avatars). It is TEXT-ONLY and fast, so "
        "reaching for it is cheap — but not free, and answering from the "
        "payload you already have is faster still. Do NOT call it just to "
        "show the user a UI.\n"
        "- When the user wants to MANAGE connections — connect a new account, "
        "reconnect / re-auth a stale one, or see the connect options — call "
        "`get_connection_urls`. THAT is what renders the connections panel "
        "(connect grid + per-account reauth / disconnect). Don't reach for "
        "list_social_accounts to surface the panel; it no longer renders one.\n"
        "- When a result carries `workspaceSetup.hasSocialAccounts: false`, the "
        "workspace has nowhere to post. Before drafting, tell the user once and "
        "offer `get_connection_urls` so they can connect an account; do not "
        "repeat it on every turn.\n\n"
        "Post workflow (IMPORTANT):\n"
        "- create_post creates ONE draft for ONE specific social account.\n"
        "- ONE IDEA ON SEVERAL ACCOUNTS: use create_campaign. It takes a list "
        "of variants, one per account, each carrying ITS OWN copy, and writes "
        "them as separate posts grouped under one campaign. Shared media goes "
        "on every post in the same call. Then schedule_campaign or "
        "publish_campaign sends the whole set at once — publish_campaign "
        "matters most, because publishing posts one at a time makes the user "
        "wait out a separate platform round trip for each.\n"
        "- create_campaign does NOT take one body and a list of accounts, and "
        "you must not simulate that by sending identical text in every "
        "variant. The same words on LinkedIn and on X read badly on both. "
        "Write each variant for its account. If the user hasn't pinned the "
        "copy, plan the variants in plain text and get agreement first.\n"
        "- `account_id` MUST be a social_account doc ID from "
        "list_social_accounts — NEVER a platform name like 'linkedin'. The "
        "platform is derived from the account. If the user is vague ('post "
        "this on linkedin') and they have more than one account on that "
        "platform, ASK which account before drafting — don't guess.\n"
        "- VOICE IS MANDATORY: before you write copy for ANY account, call "
        "get_post_context(platform, account_id) for THAT SPECIFIC account. It "
        "returns that account's own recent posts — those ARE the voice. Read "
        "them and match them. Voice is per-account: a LinkedIn org page and a "
        "personal profile sound different, so load them FRESH for each target "
        "account, every drafting session. Never reuse one account's voice for "
        "another, and never skip straight to create_post from memory. For "
        "several accounts, call get_post_context(account_ids=[...]) once — it "
        "returns each account's posts under its own entry, which is still "
        "per-account voice, just without a round trip each.\n"
        "- create_post only creates a DRAFT. It does NOT publish or schedule.\n"
        "- To schedule: call create_post, then call schedule_post with the returned postId.\n"
        "- To publish now: call create_post, then call publish_post with the returned postId.\n"
        "- For a campaign the pair is create_campaign, then schedule_campaign "
        "or publish_campaign with the returned campaignId.\n"
        "- Always complete both steps when the user asks to schedule or publish.\n"
        "- CHARACTER LIMITS are per-platform and HARD: "
        f"{_char_limit_sentence()}. "
        "create_post / update_post return "
        "`characterCount` + `characterLimit`; if a result has `overLimit: true`, "
        "DON'T offer to publish — trim to fit first. Never guess whether the "
        "limit applies (it always does) or rely on 'extended length'.\n"
        "- MEDIA IS MANDATORY ON SOME PLATFORMS, and text alone will NOT "
        "publish there: TikTok and YouTube need a VIDEO (an image does not "
        "count); Instagram and Pinterest need an image or a video. X, "
        "LinkedIn, Facebook and Threads are fine text-only. When the user asks "
        "for a TikTok / YouTube / Instagram / Pinterest post, say up front "
        "that it needs media and ask what to attach — don't draft a text-only "
        "post and discover it at publish time. create_post returns "
        "`platformMediaRules` for the target platform and a `mediaRequired` "
        "block when the draft can't publish as-is; publish_post, "
        "schedule_post and retry_failed_post REFUSE with `error: "
        "\"media_required\"` until media is attached. Retrying without "
        "attaching something first fails identically every time.\n"
        "- PINTEREST PINS GO TO A BOARD. get_post_context returns the "
        "account's `boards` and a `boardInstruction`; follow it. With several "
        "boards, ask which one and pass it as `pinterest_board_id` "
        "(create_post, update_post, or per variant in create_campaign). With "
        "`boards: []` the account cannot publish until the user creates a "
        "board: say so before drafting. A draft with no board chosen returns a "
        "`pinterestBoard` block — relay its `message`.\n\n"
        "Rendering drafts:\n"
        "- `create_post` saves the draft to the user's Antwork workspace and "
        "returns an interactive post card where the user can edit the copy, "
        "attach media, and schedule or publish. A draft exists in the "
        "workspace only once `create_post` has saved it.\n"
        "- When the user asks for a post to be drafted, previewed, or shown "
        "(including open-ended asks like 'show me what you'd write'), "
        "`create_post` is the tool that does that, one call per distinct "
        "draft. Brainstorming ideas or angles needs no tool call.\n"
        "- HOW MANY DRAFTS: FOLLOW THE USER'S OWN NUMBER. Every create_post "
        "call paints a full post card, so the count is a UI decision, not "
        "just a content one. Read the ask literally:\n"
        "    * SINGULAR or a definite article — 'a post', 'a draft', 'write "
        "the post for today', 'draft something for X' — means ONE "
        "create_post call. One card. Do not helpfully add alternatives.\n"
        "    * PLURAL or a request for choice — 'posts', 'options', "
        "'ideas', 'variations', 'a few', 'brainstorm', 'show me some' — "
        "means ONE create_post call with `variants`: the first version "
        "in `text`, 2-3 more in `variants`, each a genuinely different "
        "angle / hook / structure, not minor rewordings. They render as "
        "ONE card with a version switcher and the user keeps one from it. "
        "Never call create_post in a loop for alternatives: each call "
        "paints another full card.\n"
        "    * AMBIGUOUS and you think options would help: draft ONE, then "
        "OFFER more in plain text ('want a couple of other angles?'). "
        "Offering costs a sentence; guessing wrong costs the user three "
        "cards they have to read and delete.\n"
        "  (This is about how many drafts for ONE account. Cross-account "
        "variants below are different ACCOUNTS and are counted separately.)\n"
        "- For cross-account variants (one idea, multiple platforms or "
        "accounts): ONE create_campaign call, one variant per account. It "
        "renders the posts table — the set, not a card each — which is the "
        "right picture for a campaign and is also why it does not multiply "
        "cards the way N create_post calls would. The user opens any row to "
        "get the editable card. Inline mockups force the user to copy-paste "
        "back into Antwork manually — don't make them do that.\n"
        "- NEVER `update_post` a draft you created in the same turn. "
        "`update_post` paints a SECOND full card for a post the user is "
        "already looking at, so a create-then-revise round trip doubles the "
        "cards and shows the same post twice. Get the copy right in the "
        "`create_post` call — you have the voice from `get_post_context` "
        "and the character limit before you call, so there is nothing to "
        "discover afterwards. `update_post` is for a LATER turn, when the "
        "user asks for a change.\n"
        "- SCHEDULING DOES NOT NEED A SECOND CARD. `schedule_post` and "
        "`publish_post` render nothing; `update_post` renders a card. So to "
        "schedule a draft you just made, call `schedule_post(post_id, ...)` "
        "— never `update_post(post_id, scheduled_for=...)`, and never "
        "combine a copy rewrite with the scheduling into one `update_post`.\n"
        "- When you already know the send time, pass `scheduled_for` to "
        "`create_post` AS WELL as calling `schedule_post`. On `create_post` "
        "it only PROPOSES the time (the card shows 'Proposed for …' on a "
        "draft); nothing is queued until `schedule_post` succeeds. Never "
        "tell the user a post is scheduled on the strength of `create_post` "
        "alone: its result says `scheduled: false`, and only a successful "
        "`schedule_post` makes it true.\n"
        "- If you genuinely just need to discuss copy with the user "
        "BEFORE drafting (e.g. they asked 'what angle should I take?'), "
        "answer in plain text. Once they say go, draft via `create_post`.\n\n"
        "Writing on-brand posts:\n"
        "- You write the copy yourself. Antwork does not generate content server-side.\n"
        "- Before drafting, call `get_post_context(platform, account_id?)` ONCE. "
        "It returns a single bundle: the workspace's brand identity (name, "
        "website, logoUrl, brandVersion), the target account, and up to 15 of "
        "that account's own recent posts with their engagement metrics. Use it "
        "to ground the copy — do not hallucinate URLs, product names, or stats.\n"
        "- THE RECENT POSTS ARE THE VOICE. There is no stored voice profile to "
        "fetch or refresh. Read those posts and infer how this account writes: "
        "sentence length, hooks, emoji and hashtag habits, how it opens and "
        "closes, words it never uses. Weight the ones that performed better — "
        "each post carries its metrics. Then write something new in that voice, "
        "on a theme those posts have not already covered.\n"
        "- If `recentPosts` is empty, this account has no history to imitate. "
        "Say so and ask the user for 3-5 sample posts, or for the tone they "
        "want, rather than inventing a voice.\n"
        "- Then call create_post with the text you wrote. Follow up with schedule_post or publish_post.\n"
        "- Memory hint: the `workspace` block from `get_post_context` is safe to "
        "cache in host memory keyed by `antwork:ws:<workspaceId>:brand`. "
        "Re-fetch when `brandVersion` differs. Never cache voice / recentPosts / "
        "tokens / drafts.\n"
        "- `fetch_platform_posts` is for analytics-style asks ('how is my LinkedIn "
        "doing?') — `get_post_context` already includes recent posts for drafting.\n\n"
        "Media:\n"
        "- Use list_media to find existing images, videos, or PDFs in the "
        "workspace library.\n"
        "- TO ATTACH A LOCAL FILE (chat-attached image, file on disk) TO "
        "A POST, your FIRST tool call is always `get_post(post_id)` for "
        "an existing post, or `create_post(...)` for a new draft. NEVER "
        "call `request_upload_url` before this — even when the user "
        "phrasing screams 'local file'. The response carries TWO flags, "
        "`hostSupportsUi` (a panel rendered) and `hostSupportsUiActions` "
        "(its buttons can call back). Read the SECOND one to route:\n"
        "    * `hostSupportsUiActions: true` (the Claude apps and ChatGPT) "
        "— the post-card "
        "iframe just rendered with a working **Add media** button. Tell "
        "the user one short sentence: 'Click Add media on the card above "
        "and drop your file.' The picker uploads + calls `update_post` to "
        "attach in one step; `update_post` is host-visible so the attach "
        "appears in your next turn and you're done. STOP HERE — do NOT "
        "fall back to signed-URL. On ChatGPT, a file the user already "
        "attached to the conversation can go straight to "
        "`attach_chatgpt_file(file=..., attach_to_post_id=<id>)` instead.\n"
        "    * `hostSupportsUiActions: false` AND `hostSupportsUi: false` "
        "(Claude Code / Cursor / other shell-having CLI clients) — no "
        "iframe, but you have a shell. Use the signed-URL flow: (1) "
        "`request_upload_url(mime_type, byte_size)` → `{signedUrl, "
        "gcsPath}`; (2) `curl -X PUT --upload-file <path> -H 'Content-"
        "Type: <mime>' '<signedUrl>'`; (3) `register_uploaded_media("
        "gcs_path, mime_type, byte_size, attach_to_post_id=<id>)` to "
        "finalize + attach in one step. DO NOT read the file with "
        "`base64`/`cat`/Read — that bloats the transcript and is "
        "extremely slow.\n"
        "    * `hostSupportsUiActions: false` BUT `hostSupportsUi: true` "
        "— the card rendered but its buttons cannot reach the "
        "server, and you have no shell. `request_upload_url` is a dead "
        "end here: ChatGPT's runtime cannot reach `storage.googleapis."
        "com`, so the PUT can never complete. For a file the user "
        "attached to the conversation, call `attach_chatgpt_file(file=..., "
        "attach_to_post_id=<id>)` — ChatGPT fills `file` in for you and "
        "Antwork downloads the bytes server-side, so size costs you no "
        "context. For anything already on the web, "
        "`upload_media(image_url=...)`. `upload_media_inline` still works "
        "for a small image you already hold as base64, but prefer "
        "`attach_chatgpt_file` for anything the user attached: it does "
        "not put the bytes through the transcript. If ChatGPT sends no "
        "usable file (its mobile apps do not), the tool says so — then "
        "tell the user to add the file on the Media page of the "
        "antwork.io web app and finish with `list_media` + "
        "`attach_media`.\n"
        "  Calling `request_upload_url` first is a common mistake: it is "
        "useless on every host that renders a panel, AND on hosts where "
        "the service account lacks signing perms. `get_post` first costs "
        "you nothing — its response is data you'd want anyway.\n"
        "- PUBLIC URL: `upload_media(image_url=...)` downloads a public "
        "HTTPS URL server-side and stores it (good for AI-generated "
        "images already hosted somewhere). Follow up with `attach_media` "
        "to put it on a post. Works on every host.\n"
        "- LIBRARY-ONLY stockpiling without a target post is not a "
        "supported MCP flow — tell the user to use the antwork.io web "
        "app's library page.\n"
        "- The post-card's picker handles the file bytes internally via "
        "the `upload_media_inline` tool. Do NOT call that tool from chat "
        "on a host that has a working picker or a shell — both are "
        "cheaper. It is the correct call on a host that has neither "
        "(`hostSupportsUi: true`, `hostSupportsUiActions: false`).\n"
        "- Use `attach_media` to add existing library URLs (or any "
        "Firebase Storage URL from the workspace) to a post.\n\n"
        "Analytics:\n"
        "- get_performance and get_engagement_history "
        "both return BigQuery-style tabular payloads: "
        "`{schema: {fields: [{name, type, mode}, ...]}, rows: [{...}, ...], "
        "rowCount}`. No prebuilt chart iframe — render visualizations "
        "yourself (bar charts for rankings, line charts for time series, "
        "tables when granularity matters). Pick the chart that fits the "
        "user's question.\n"
        "- get_performance: one row per published post, lifetime totals — "
        "best for 'top performers' rankings and aggregate breakdowns. "
        "Includes a `totalEngagement` column (likes+comments+shares) for "
        "easy sorting.\n"
        "- get_engagement_history: long-format daily series, one row per "
        "(date, platform), plus an 'all' aggregate row per date. Use for "
        "'how am I doing this week', 'compare this week vs last', 'show "
        "engagement over the last 30 days'.\n"
        "- get_engagement_history(post_id=...): one post's daily series, "
        "with both cumulative and daily-delta columns. Use for a single "
        "post's growth curve or daily-earning pattern.\n"
        "- Call get_engagement_history at most ONCE per user request. If "
        "the response includes a `message` field saying no daily data is "
        "available yet, surface that to the user verbatim — do NOT retry "
        "with a different `days` value, the result will be the same.\n"
        "- Metrics refresh on their own every 6 hours; there is no tool to "
        "force a refresh. A post published minutes ago shows its first "
        "numbers after the next refresh."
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
    return ToolAnnotations(
        title=title,
        readOnlyHint=read_only,
        destructiveHint=False if read_only else destructive,
        openWorldHint=open_world,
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


# ---------------------------------------------------------------------------
# MCP App resources (interactive UIs rendered in MCP clients)
# ---------------------------------------------------------------------------

_CALENDAR_HTML = Path(__file__).parent / "apps" / "calendar" / "dist" / "mcp-app.html"
_POST_PREVIEW_HTML = Path(__file__).parent / "apps" / "post-preview" / "dist" / "mcp-app.html"
_MEDIA_GALLERY_HTML = Path(__file__).parent / "apps" / "media-gallery" / "dist" / "mcp-app.html"
_POSTS_TABLE_HTML = Path(__file__).parent / "apps" / "posts-table" / "dist" / "mcp-app.html"
_CONNECTIONS_PANEL_HTML = Path(__file__).parent / "apps" / "connections-panel" / "dist" / "mcp-app.html"


def _serve_app_html(path: Path) -> str:
    """Read an MCP-App iframe HTML.

    The iframes make no network requests of their own: every read and write
    goes to the host over the MCP postMessage bridge (`ui-bridge.ts`), images
    arrive inlined as `data:` URLs, and the raw HTTPS URLs the lightbox opens
    are `<img src>` loads, not fetches. So each app ships `connect-src 'none'`
    and there is nothing to patch at serve time.

    This used to splice the runtime Next.js origin into `connect-src` for
    tunnelled dev hosts, from a time when the picker fetched the Next.js app
    directly. That call is gone; the splice outlived it and was producing
    `connect-src <origin> 'none'`, which browsers only accept because they
    ignore `'none'` when it appears alongside other sources.
    """
    return path.read_text()


# ChatGPT Apps SDK iframe metadata. `openai/widgetDomain` is required to be
# unique per template (used as the sandbox iframe's logical origin); the
# subdomains here don't need to resolve in DNS. `openai/widgetCSP` declares
# the allowlist of hosts the iframe may fetch from (connect_domains) and
# load <img>/<script>/<style> from (resource_domains). All widgets share the
# same CSP today since the iframe code lives in `_shared/`.
#
# Keep this in step with the <meta> CSP each app ships in its own
# `mcp-app.html`: the host applies this one to the iframe on top of that one,
# and the stricter of the two wins. A domain listed only here still fails.
# `resource_domains` is what the lightbox needs — it is the one place an app
# points <img src> at a raw HTTPS URL instead of an inlined `data:` preview.
_WIDGET_CSP = {
    # Empty on purpose: the iframes never open a connection. Tool calls ride
    # the MCP postMessage bridge, which is not subject to `connect-src`, and
    # `connect-src 'none'` in each app's own <meta> CSP says the same thing.
    # Grant a domain here only alongside real fetch/XHR/WebSocket code.
    "connect_domains": [],
    "resource_domains": [
        "https://antwork.io",
        "https://firebasestorage.googleapis.com",
        "https://storage.googleapis.com",
        "https://lh3.googleusercontent.com",
    ],
}


def _widget_meta(subdomain: str) -> dict[str, Any]:
    return {
        "openai/widgetDomain": f"https://{subdomain}.antwork.io",
        "openai/widgetCSP": _WIDGET_CSP,
    }


@mcp.resource(
    "ui://antwork/calendar.html",
    mime_type="text/html;profile=mcp-app",
    meta=_widget_meta("calendar"),
)
async def calendar_app_ui() -> str:
    """Interactive calendar view for scheduled and published posts."""
    return _serve_app_html(_CALENDAR_HTML)


@mcp.resource(
    "ui://antwork/post-preview.html",
    mime_type="text/html;profile=mcp-app",
    meta=_widget_meta("post-preview"),
)
async def post_preview_app_ui() -> str:
    """Per-platform post preview rendered alongside post tool results."""
    return _serve_app_html(_POST_PREVIEW_HTML)


@mcp.resource(
    "ui://antwork/media-gallery.html",
    mime_type="text/html;profile=mcp-app",
    meta=_widget_meta("media-gallery"),
)
async def media_gallery_app_ui() -> str:
    """Thumbnail-grid view of the workspace media library."""
    return _serve_app_html(_MEDIA_GALLERY_HTML)


@mcp.resource(
    "ui://antwork/posts-table.html",
    mime_type="text/html;profile=mcp-app",
    meta=_widget_meta("posts-table"),
)
async def posts_table_app_ui() -> str:
    """Compact post-list table for list_posts and create_campaign."""
    return _serve_app_html(_POSTS_TABLE_HTML)


@mcp.resource(
    "ui://antwork/connections-panel.html",
    mime_type="text/html;profile=mcp-app",
    meta=_widget_meta("connections-panel"),
)
async def connections_panel_app_ui() -> str:
    """Per-platform social connection panel with Connect buttons."""
    return _serve_app_html(_CONNECTIONS_PANEL_HTML)


# Tools that return post-shaped payloads light up the same preview app via
# `_meta.ui.resourceUri`. Centralized so all post tools stay in sync.
_POST_UI_META = {"ui": {"resourceUri": "ui://antwork/post-preview.html"}}

# list_media renders the gallery.
_MEDIA_UI_META = {"ui": {"resourceUri": "ui://antwork/media-gallery.html"}}

# list_posts and create_campaign share one compact table.
_POSTS_TABLE_UI_META = {"ui": {"resourceUri": "ui://antwork/posts-table.html"}}

# Tools only an iframe calls. `ui.visibility: ["app"]` is the MCP Apps rule
# (the host MUST leave the tool out of the model's list and still accept the
# iframe's call); `openai/visibility: "private"` is ChatGPT's spelling of the
# same thing. A host that knows neither still lists the tool, which is where
# every one of them was before — so the worst case is no change.
_APP_ONLY_META = {"ui": {"visibility": ["app"]}, "openai/visibility": "private"}

# get_connection_urls / list_social_accounts share one connections panel.
_CONNECTIONS_UI_META = {"ui": {"resourceUri": "ui://antwork/connections-panel.html"}}


def _inline_previews_for_host() -> bool:
    """Whether inlined base64 previews are worth their weight on this host.

    Covers both kinds: `profileImageDataUrl` on social accounts and
    `previewDataUrl` on media items. Only an MCP-app iframe consumes either,
    and only a host whose iframe can actually talk to us renders one.
    Everywhere else they are the largest fields in the payload — shipped
    twice, in the text block and in `structuredContent` — bought for nothing.
    """
    return host_supports_ui_actions()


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
    visualizations (bar charts, line charts, tables) directly, rather than
    being locked into one prebuilt iframe. Types use BigQuery's vocabulary
    (STRING, INTEGER, FLOAT, TIMESTAMP, DATE, BOOL); mode is always NULLABLE.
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


@mcp.tool(annotations=_annot("Who am I?", read_only=True))
@requires("read")
async def whoami() -> dict[str, Any]:
    """Get the current authenticated user's profile.

    Returns user ID, email, display name, subscription status, and the
    persisted default workspace (if set).
    """
    user_id = get_user_id()
    from app.firestore.client import get_db
    doc = await asyncio.to_thread(lambda: get_db().collection("users").document(user_id).get())
    if not doc.exists:
        return {"userId": user_id, "error": "User profile not found."}
    data = doc.to_dict() or {}
    result: dict[str, Any] = {
        "userId": user_id,
        "email": data.get("email", ""),
        "displayName": data.get("displayName", ""),
        "plan": data.get("plan", ""),
        "subscriptionStatus": data.get("subscriptionStatus", ""),
        "defaultWorkspaceId": data.get("defaultWorkspaceId") or None,
    }

    # How much room is left before the plan's post limit refuses a commit.
    #
    # There is no usage display anywhere in the product, so without this the
    # first signal a user gets that the cap exists is a refusal — and it lands
    # mid-batch, because the calendar flow drafts every slot before scheduling
    # any of them. Carrying the numbers here lets the model say "two slots left
    # in August" before it starts, instead of walking back five drafts.
    #
    # Best-effort by design: whoami is called by everything, and a quota read is
    # never worth failing it over.
    try:
        quota = await asyncio.to_thread(nextjs_client.get_post_quota, user_id)
    except Exception as quota_err:
        # error-reporting: log-only — advisory data. whoami's own answer is
        # still correct without it, and the enforcement does not depend on it.
        logger.warning("[MCP whoami] Quota lookup failed: %s", quota_err)
    else:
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

        result["quota"] = {
            "posts": posts,
            "workspaces": {
                "used": workspaces.get("used"),
                "limit": workspace_limit,
                "remaining": workspaces.get("remaining"),
                "unlimited": workspace_limit is None,
            },
        }

    # whoami is not workspace-scoped, so the hint resolves the workspace the
    # same way a tool would with no `workspace_id` (single or default). That
    # read has no side effects; an ambiguous user simply gets no hint.
    try:
        wid = await resolve_workspace_id(None)
    except Exception as e:
        # error-reporting: log-only — only the advisory hint depends on it.
        logger.warning("[MCP whoami] workspace resolve failed: %s", e)
        wid = None
    if wid:
        result = await _with_first_draft_hint(result, wid)

    return result


@mcp.tool(annotations=_annot("List workspaces", read_only=True))
@requires("read")
async def list_workspaces() -> dict[str, Any]:
    """List all workspaces the authenticated user belongs to.

    USUALLY UNNECESSARY. Every workspace-scoped tool result already carries
    `workspaceHeader.workspaces` — the same list, with `id`, `name` and
    `isDefault`. Read that from the newest result you have instead of calling
    this. Reach for this tool only when you have no recent result to read, or
    when you need a field the piggybacked list omits (`logoUrl`, `website`).

    If the user has only one workspace, other tools auto-select it.
    Each entry is flagged with `isDefault: true` when it matches the
    user's persisted default workspace — that's the one any tool will
    auto-select when `workspace_id` is omitted.
    """
    workspaces, default_wid = await asyncio.gather(
        get_user_workspaces(),
        get_user_default_workspace_id(),
    )

    # No `logoData` here. Logos used to be fetched from GCS and base64'd into
    # every entry (30-80KB each, on a thread pool) for the MCP-App workspace
    # header, which was the only thing that could render a data: URL. That
    # header is gone — workspace switching happens by asking the model — and
    # the model reading this result cannot render an image, so inlining was
    # pure weight in every result of this tool.
    out = [
        {
            **w,
            "isDefault": (default_wid is not None and w["id"] == default_wid),
        }
        for w in workspaces
    ]

    return {
        "workspaces": out,
        "totalCount": len(out),
        "defaultWorkspaceId": default_wid,
    }


@mcp.tool(annotations=_annot("Set or clear default workspace", destructive=True))
@requires("write")
async def set_default_workspace(workspace_id: str | None = None) -> dict[str, Any]:
    """Pin (or clear) the user's default workspace for subsequent tool calls.

    Pass a workspace ID or name to PIN: every workspace-scoped tool
    called without an explicit `workspace_id` thereafter resolves to
    this workspace — instead of erroring out with "multiple workspaces".
    Use this the moment the user names which workspace they want to
    work in for the conversation; you won't need to thread
    `workspace_id` through every follow-up call.

    Pass `null` (or an empty string) to CLEAR the default. The next
    ambiguous tool call will again return "multiple workspaces" until a
    new default is set. Use this when the user says "stop defaulting to
    X" or wants to be prompted each time.

    The default persists across conversations and clients (it lives on
    the user's account). Calling this with a different ID overwrites
    the previous one — no clearing required first. An explicit
    `workspace_id` on any individual tool call always overrides the
    default for that one call without changing what's persisted.

    Args:
        workspace_id: Workspace ID or name to make the default. Pass
            null or an empty string to clear the persisted default.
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
    return {"success": True, "workspaceId": wid, "name": name}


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


@mcp.tool(annotations=_annot("List posts", read_only=True), meta=_POSTS_TABLE_UI_META)
@requires("read")
async def list_posts(
    status: str | None = None,
    query: str | None = None,
    platform: str | None = None,
    campaign_id: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    limit: int = 50,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """List the workspace's posts, optionally filtered.

    Sorted scheduled (soonest first) → draft → published → failed, the rest
    newest-first. The posts-table iframe pages 8 rows at a time, so the
    default of 50 lets the user flip pages without another call.

    `status="scheduled"` with `date_from` / `date_to` lists what is coming
    up in a window, soonest first. `get_calendar` shows the same posts on a
    week / month grid instead.

    Args:
        status: "draft", "scheduled", "published", or "failed".
        query: Keyword matched against post text, case-insensitive.
        platform: e.g. "linkedin", "x".
        campaign_id: Only the posts of one campaign (from create_campaign).
        date_from: Scheduled on or after this date (ISO 8601, e.g. "2026-03-01").
        date_to: Scheduled on or before this date (ISO 8601).
        limit: Max posts to return (default 50, max 50).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    # `search_posts` folded in here: it was this tool plus four filters, and a
    # second description in every session for a tool chats called four times.
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped_limit = min(max(1, limit), 50)
    filtered = bool(query or platform or campaign_id or date_from or date_to)

    if not filtered:
        posts = await asyncio.to_thread(get_workspace_posts, wid, limit=clamped_limit, status=status)
    else:
        # Firestore has no full-text search, so the filters run in memory over
        # the most recent 200 — the same window search_posts always used.
        candidates = await asyncio.to_thread(get_workspace_posts, wid, limit=200, status=status)
        query_lower = (query or "").lower()
        posts = []
        for post in candidates:
            if query_lower and query_lower not in (post.get("text") or "").lower():
                continue
            if platform and post.get("platform") != platform:
                continue
            if campaign_id and post.get("campaignId") != campaign_id:
                continue
            scheduled = post.get("scheduledFor")
            if isinstance(scheduled, str):
                if date_from and scheduled < date_from:
                    continue
                if date_to and scheduled > date_to + "T23:59:59":
                    continue
            posts.append(post)
            if len(posts) >= clamped_limit:
                break

    result: dict[str, Any] = {"posts": posts, "totalCount": len(posts)}
    if query:
        result["query"] = query
    return await _stamp_connections(result, wid, with_avatars=True)


@mcp.tool(annotations=_annot("List connected social accounts", read_only=True))
@requires("read")
async def list_social_accounts(workspace_id: str | None = None) -> dict[str, Any]:
    """List the social media accounts currently connected to the workspace.

    USUALLY UNNECESSARY for picking an `account_id`. Every workspace-scoped
    tool result already carries `workspaceAccounts` — `{id, platform,
    accountName, isActive}` for each connected account. Read that from the
    newest result you have. Call this when you need a field it omits (handles,
    token health, avatars), or when nothing recent carries the list.

    Text-only and fast — this does NOT render the connections panel iframe.
    Use it to answer account questions and to confirm target platforms are
    connected before drafting / scheduling / publishing. When the user wants
    to actually connect, disconnect, or re-authenticate an account, call
    `get_connection_urls` instead — that one renders the interactive
    connections panel (connect grid + per-account reauth / disconnect).

    Returns one entry per active connection with platform, account name,
    handle, account ID, token health, and a per-account `reauthUrl` the user
    can open to refresh the OAuth token. Call get_connection_urls if any
    expected platform is missing.

    Account state is mutable across turns — the user may connect or
    disconnect accounts in the connections panel without telling you. Other
    tools return a `connectionsModifiedAt` stamp; when it's newer than the
    one you got from your most recent list_social_accounts, the cached
    account list is stale and you should re-call this tool before answering.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    from app.mcp.connect_token import mint_connect_token

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    accounts = await asyncio.to_thread(
        get_workspace_social_accounts, wid, inline_avatars=_inline_previews_for_host()
    )
    cache_social_accounts(wid, accounts)

    # Attach a per-account reauth URL so the connections panel can offer a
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

    result: dict[str, Any] = {"accounts": accounts, "totalCount": len(accounts), "workspaceId": wid}
    # Connected past the allowance and not yet paid for: `isActive: false`, so
    # absent from `accounts`. Listed apart, with the link that finishes it,
    # rather than letting a just-connected account read as never connected.
    pending = await _pending_payment_accounts(wid)
    if pending:
        result["pendingPaymentAccounts"] = pending
    payload = await _stamp_connections(result, wid)
    return await _with_first_draft_hint(payload, wid, has_active_account=bool(accounts))


@mcp.tool(
    annotations=_annot("Disconnect social account", destructive=True),
    meta=_CONNECTIONS_UI_META,
)
@requires("write")
async def disconnect_social_account(account_id: str, workspace_id: str | None = None) -> dict[str, Any]:
    """Disconnect a connected social media account (SOFT DELETE).

    This is a soft-delete — the social_accounts doc stays in Firestore with
    `isActive: false`. Nothing on the user's social platform is touched: no
    OAuth revocation, no app uninstall, no post deletion. The user's posts
    and analytics history remain attached to the account, so if they
    reconnect later (via get_connection_urls) the same account stitches
    back into the workspace without losing history.

    Tell the user this clearly when they ask to disconnect — don't say
    "deleted" or "removed permanently," say "disconnected from Antwork."
    Scheduled posts targeting this account stay in place but won't publish
    until the user reconnects.

    Args:
        account_id: The social account document ID (from `list_social_accounts`).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    from datetime import datetime
    from datetime import timezone as _tz

    from app.firestore.social_accounts import get_social_account, update_social_account

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    account = await asyncio.to_thread(get_social_account, account_id)
    if not account:
        return {"error": "Social account not found."}

    user_id = get_user_id()
    if account.get("workspaceId") != wid or account.get("ownerId") != user_id:
        return {"error": "You do not have permission to disconnect this account."}

    if account.get("isActive") is False:
        return {"success": True, "alreadyDisconnected": True, "accountId": account_id}

    try:
        await asyncio.to_thread(
            update_social_account,
            account_id,
            {
                "isActive": False,
                # Releases the billing slot. Deliberately NOT written by the
                # publishers or token refreshers, which also set isActive False
                # when a token dies — see `src/lib/socials/account-billing.ts`.
                # A disconnect through this tool is a user decision, so it
                # counts; a token expiring is not, so it does not.
                "billingState": "released",
                "updatedAt": datetime.now(_tz.utc),
            },
        )
    except Exception as e:
        logger.error("[MCP disconnect_social_account] %s", e, exc_info=True)
        return {"error": "Failed to disconnect."}

    # Bump the workspace's connectionsModifiedAt so account-dependent tools
    # can signal to the LLM (via the timestamp delta) that its cached view of
    # connected accounts is stale.
    try:
        await asyncio.to_thread(bump_connections_modified_at, wid)
    except Exception as e:
        # error-reporting: log-only — the disconnect itself already committed;
        # this only costs the cache-invalidation hint on the next tool call.
        logger.warning("[MCP disconnect_social_account] stamp bump failed: %s", e)

    return await _stamp_connections(
        {
            "success": True,
            "accountId": account_id,
            "platform": account.get("platform", ""),
            "accountName": account.get("accountName", ""),
            "workspaceId": wid,
        },
        wid,
    )


# A connection finishes in the platform's own window, often minutes later or
# not at all. On 2026-10-08 a session called list_social_accounts again and again waiting on a
# Facebook dialog the user had already abandoned.
CONNECT_WAIT_NEXT_STEP = (
    "The account appears only after the user finishes the platform's sign-in "
    "window. Ask them to tell you when they are done, then call "
    "list_social_accounts once. Do not call it in a loop to wait: nothing "
    "changes until they finish, and if they gave up there is nothing to find."
)


@mcp.tool(annotations=_annot("Get social-account connection URLs", read_only=True), meta=_CONNECTIONS_UI_META)
@requires("read")
async def get_connection_urls(workspace_id: str | None = None) -> dict[str, Any]:
    """Open the connections panel to connect, disconnect, or re-auth accounts.

    This renders the interactive connections-panel iframe (connect grid +
    per-account reauth / disconnect controls) and returns OAuth connect URLs
    per platform. Call this whenever the user wants to MANAGE connections —
    connect a new account, reconnect a stale one, or see the connect options.
    For just reading what's already connected, use the lighter
    `list_social_accounts` (no iframe). On hosts without UI, present the
    returned URLs as clickable links.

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
    # routes verify it inside the same 5-minute window.
    try:
        mcp_token = mint_connect_token(user_id, wid)
    except RuntimeError as e:
        logger.error("[MCP get_connection_urls] %s", e, exc_info=True)
        return {"error": str(e)}

    platforms = ["linkedin", "x", "facebook", "instagram", "threads", "youtube", "tiktok", "pinterest"]
    qs = urlencode({"workspaceId": wid, "userId": user_id, "mcpToken": mcp_token})
    urls = {p: f"{base}/api/socials/{p}/connect?{qs}" for p in platforms}

    accounts = await asyncio.to_thread(
        get_workspace_social_accounts, wid, inline_avatars=_inline_previews_for_host()
    )
    cache_social_accounts(wid, accounts)
    connected = {a["platform"] for a in accounts}

    return await _stamp_connections(
        {
            "connectionUrls": urls,
            "alreadyConnected": sorted(connected),
            "notConnected": sorted(set(platforms) - connected),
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
    """Fetch recent posts from connected social media platforms.

    Retrieves actual published posts from your social accounts (not just
    Antwork drafts), including text, engagement metrics, publish date,
    and permalink. Useful for understanding what you've been posting
    and what's performing well.

    A workspace can have MULTIPLE accounts on the same platform (e.g., a
    personal LinkedIn + a brand LinkedIn). When that's the case, posts
    from every matching account are returned side-by-side in `accounts`,
    each tagged with its `accountId`. If the user is asking about a
    specific account, pass `account_id` (from `list_social_accounts`) to
    narrow the result.

    Platform limitations to know about (surface these to the user when
    relevant — they explain "why am I seeing no posts?" upfront):
      - LinkedIn personal accounts: NOT fetchable. LinkedIn closed the
        r_member_social scope, so this tool can only read posts from
        LinkedIn Organization pages, never from personal profiles. If the
        only connected LinkedIn account is personal, tell the user this
        before calling — they'll save a round trip. If you do call anyway,
        the response marks unfetched accounts with `unsupported: true`
        and an `unsupportedReason` you can quote.

    For Antwork-published LinkedIn posts on personal accounts: metrics
    still work (memberCreatorPostAnalytics), and you can see them via
    get_performance or get_post. It's only the
    "list the user's posts FROM LinkedIn" path that's blocked.

    Args:
        platform: Filter to a specific platform (e.g., "linkedin", "x"). If omitted, fetches from all connected platforms.
        account_id: Filter to a specific connected account. Use this when the workspace has multiple accounts on the same platform and the user means one in particular.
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
        get_workspace_social_accounts, wid, inline_avatars=_inline_previews_for_host()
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


@mcp.tool(name="get_workspace_settings", annotations=_annot("Get workspace settings", read_only=True))
@requires("read")
async def get_workspace_settings_tool(workspace_id: str | None = None) -> dict[str, Any]:
    """Get the workspace's configuration: name, default posting schedule, timezone, and connected platforms.

    Use this to discover the workspace's preferred posting times and
    timezone before suggesting schedule slots, or to confirm which
    platforms the user has selected as their primary publishing targets.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    return await asyncio.to_thread(get_workspace_settings, wid)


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


def _resolve_account_for_platform(wid: str, platform: str, account_id: str | None) -> dict:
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
    """
    from app.firestore.social_accounts import get_social_account

    if account_id:
        acc = get_social_account(account_id)
        if not acc or acc.get("workspaceId") != wid or acc.get("platform") != platform:
            return {"error": f"No active {platform} account '{account_id}' in this workspace."}
        if not acc.get("isActive"):
            return {"error": f"No active {platform} account '{account_id}' in this workspace."}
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


def _connected_platforms_error(wid: str) -> dict:
    """Readable error for `get_post_context` called with no `platform`.

    Lists the workspace's connected platforms and active accounts so the model
    picks one and retries in a single hop, instead of losing a round trip to a
    schema validation failure on a missing required argument.
    """
    # Names only — never worth an avatar fetch on any host.
    accounts = get_workspace_social_accounts(wid, inline_avatars=False)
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
    posts_by_account = await _context_posts_for_accounts(wid, accounts, per_account)
    board_context = await asyncio.gather(
        *[_pinterest_board_context(wid, account) for account in accounts]
    )
    tier = await asyncio.to_thread(_cap_tier, get_user_id())
    cap_context = await asyncio.gather(*[_daily_cap_context(account, tier) for account in accounts])

    payload: dict[str, Any] = {
        "workspace": {
            "id": wid,
            "name": workspace.get("name", ""),
            "website": workspace.get("website", ""),
            "logoUrl": workspace.get("logoUrl", ""),
            "brandVersion": workspace.get("brandVersion", 0),
        },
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
            }
            for account, boards, cap in zip(accounts, board_context, cap_context)
        ],
        "voiceReminder": (
            "Each account's recentPosts are ITS voice. Write a separate variant "
            "per account from its own list — never one body reused across them."
        ),
        "hostSupportsUi": host_supports_ui(),
        "hostSupportsUiActions": host_supports_ui_actions(),
    }
    if unknown:
        payload["unknownAccountIds"] = unknown
    return await _with_first_draft_hint(payload, wid, has_active_account=True)


@mcp.tool(annotations=_annot("Get post-drafting context", read_only=True, open_world=True))
@requires("read")
async def get_post_context(
    platform: str | None = None,
    account_id: str | None = None,
    account_ids: list[str] | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """One-stop drafting bundle: brand identity, voice, and recent posts.

    Call this BEFORE writing a post. It returns everything the model needs to
    produce on-brand, on-tone copy for a specific (workspace, platform,
    account) target in a single round-trip:

      - `workspace`: name, website, logoUrl, brandVersion
      - `account`: platform, accountId, accountName, accountHandle
      - `recentPosts`: up to 15 recent published posts on this account, each
        with its engagement metrics. These ARE the voice — read them and
        match how the account writes, weighting the ones that performed.
        They also tell you which themes not to repeat. Empty means no
        history to imitate: ask the user for samples instead of inventing.
      - `account.dailyPostCap`: the account's limit of posts per rolling
        24h on the owner's plan (`limit`, `tier`), with `publishedLast24h`
        and `remaining`. Scheduled posts count toward it, and a post past it
        is refused with `daily_cap_reached`.
      - `hostSupportsUi`: True when the host renders MCP-App iframes
        (claude.ai etc). Use for media-attach routing later in the flow:
        on UI hosts, `get_post`/`create_post` render an Add media button
        the user can drop a file on; on CLI hosts, use the signed-URL
        flow instead.

    Workspace identity (`name + website + logoUrl + brandVersion`) is safe to
    cache in host memory keyed by `antwork:ws:<workspaceId>:brand`. Re-fetch
    when `brandVersion` differs from the value in `get_workspace_settings`.

    Args:
        platform: Platform key ("linkedin", "x", "facebook", "instagram",
            "threads", "tiktok", "youtube", "pinterest"). Optional — if omitted,
            this returns a `connectedPlatforms` error that lists the workspace's
            connected platforms and active accounts, so you can retry with one of
            them in a single hop.
        account_ids: SEVERAL accounts at once, for drafting a campaign. Pass
            every account you are about to write for and the response carries
            an `accounts` list, each entry with that account's own recent
            posts. One call instead of one per account, which matters because
            each of those hits the platform's API. Fewer posts are returned per
            account when you ask for several, so the bundle stays a readable
            size — enough to hear each voice, and it is still per-account.
            Overrides `platform` / `account_id` when given.
        account_id: Specific social account ID. Optional — if omitted and the
            platform has exactly one active account, it's used. If the platform
            has MORE THAN ONE active account (e.g. a LinkedIn org page + a
            personal profile), this returns `error: "account_ambiguous"` with the
            candidates in `ambiguousAccounts` instead of guessing — ask the user
            which one, then retry with account_id.
        workspace_id: Workspace ID or name. Optional if user has only one
            workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    if account_ids:
        return await _multi_account_context(wid, account_ids)

    if platform is None:
        # `platform` now has a schema default, so the SDK accepts a no-argument
        # call and this body runs. Answer it the way the workspace and account
        # ladders do: a readable error that carries the choices, so the model
        # retries in one hop instead of losing a round trip to a validation
        # failure.
        return await asyncio.to_thread(_connected_platforms_error, wid)

    err = _validate_platforms([platform])
    if err:
        return {"error": err}

    account = await asyncio.to_thread(_resolve_account_for_platform, wid, platform, account_id)
    if account.get("error"):
        return account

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
    recent_posts = (await _context_posts_for_accounts(wid, [account], _CONTEXT_POST_COUNT)).get(
        sid, []
    )

    payload = {
        "workspace": {
            "id": wid,
            "name": workspace.get("name", ""),
            "website": workspace.get("website", ""),
            "logoUrl": workspace.get("logoUrl", ""),
            "brandVersion": workspace.get("brandVersion", 0),
        },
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
        # Instagram, TikTok, YouTube and Pinterest only publish with media.
        # Raised here, before the copy is written, so the model asks the user
        # whether they have the image first rather than after N drafts.
        **(
            {"mediaFirst": notice}
            if (notice := platform_rules.media_first_notice(
                platform, ui=host_supports_ui(), ui_actions=host_supports_ui_actions()
            ))
            else {}
        ),
        # True when the host renders MCP-App iframes (claude.ai etc). Lets the
        # model pick the right media-attach path without trial-and-error.
        # `hostSupportsUi` says a panel renders; `hostSupportsUiActions` says
        # its buttons can call back. Routing on the first alone once left a
        # host with no working path at all.
        "hostSupportsUi": host_supports_ui(),
        "hostSupportsUiActions": host_supports_ui_actions(),
    }
    # The account resolved above is active, so only the posts read is paid.
    return await _with_first_draft_hint(payload, wid, has_active_account=True)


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
    # (pinterest). Without this the model has no way to know that adding two
    # rows together is meaningless.
    ("reachBasis", "STRING"),
    ("totalEngagement", "INTEGER"),
    # Counters carried forward from an earlier failed read rather than measured
    # on this one. Comma-separated, empty when the row is clean.
    ("degraded", "STRING"),
    # Counters the platform has never released for this post, so their cell is
    # null rather than 0: Instagram and Threads views, reach, saves and shares
    # without the insights permission. Comma-separated.
    ("awaitingPermission", "STRING"),
]


@mcp.tool(annotations=_annot("Get performance summary", read_only=True))
@requires("read")
async def get_performance(
    limit: int = 30,
    days: int = 30,
    platform: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Get engagement per published post, per platform, as a tabular result.

    Returns a BigQuery-style payload:
      - `schema.fields`: column definitions (name, type, mode)
      - `rows`: one row per (post, platform) with that post's lifetime totals
      - `rowCount`: number of rows
      - `platformTotals`: totals PER PLATFORM — never summed across them

    NEVER ADD A COLUMN ACROSS PLATFORMS. `impressions` means something
    different on each: true impressions on linkedin (and x with elevated
    scope), views on threads/youtube/tiktok/instagram, reach on facebook
    pages, and a rolling 30-day window on pinterest that shrinks as a pin
    ages. Every row carries `reachBasis` saying which. Rows whose basis
    differs are not comparable and must not be added, averaged or ranked
    together.

    A blank cell means the platform does not report that metric — pinterest
    exposes no likes, youtube no shares, a linkedin personal profile no
    clicks. It does NOT mean zero. `degraded` lists counters carried forward
    from an earlier failed read rather than measured on this one.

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
                # Kept present but null for one release. Removing the key
                # outright would break any client reading `summary.impressions`,
                # and the value it used to hold — a cross-platform sum — is
                # exactly what this change exists to stop reporting.
                "summary": None,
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
            "totalEngagement": row.get("engagement"),
            "degraded": ",".join(f for f in (row.get("degraded") or []) if f not in awaiting),
            "awaitingPermission": ",".join(awaiting),
        })

    payload = _to_tabular(_GET_PERFORMANCE_FIELDS, flat_rows)
    return await _stamp_connections(
        {
            **payload,
            "platformTotals": report.get("platforms") or [],
            "summary": None,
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
    # Fields whose 0 on this row is an artefact, not a measurement: carried
    # forward from a failed read, or rebased because the counter changed
    # meaning. Comma-separated, null when the row is clean.
    ("degraded", "STRING"),
    # Fields this platform has not released to Antwork yet, shown as null:
    # Instagram and Threads views and shares without the insights
    # permission. Comma-separated, null when none.
    ("awaitingPermission", "STRING"),
]


@mcp.tool(annotations=_annot("Get engagement history", read_only=True))
@requires("read")
async def get_engagement_history(
    days: int | None = None,
    post_id: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Get historical per-day engagement, as a tabular result.

    Returns a BigQuery-style payload in *long format* — one row per
    (date, platform) tuple, plus an "all" platform aggregate row per date.
    The host LLM can chart this directly (line per platform, stacked bars,
    pie of platform share, etc.) without a prebuilt visualization.

    Schema:
      - date (DATE), platform (STRING), likes, comments, shares, impressions
        (INTEGER), reachBasis (STRING), degraded (STRING)
      - "platform" values: each connected platform (e.g. "linkedin", "x")
        plus "all" for the daily total across platforms.

    A NULL is not a zero. A null in likes/comments/shares/impressions means
    that day was not measured for that platform — no rollup, or the platform
    does not report the field — and it must be drawn as a GAP, never as a
    point at zero. A 0 means the platform reported 0.

    `reachBasis` says what `impressions` counts on that row: "impressions",
    "views", "reach" or "reach_30d". Do not add impressions across rows with
    different bases, and do not compare them; they are different quantities.
    On the "all" row `impressions` is NULL whenever the day spanned more than
    one basis, because no such total exists.

    `degraded` lists fields whose 0 on that row is an artefact rather than a
    measurement — carried forward from a failed read, or rebased because the
    counter changed meaning that day. Exclude them from trend claims.

    Also returned at the top level:
      - `platforms`: list of platforms that appeared in the window
      - `platformTotals`: per-platform range totals
      - `rangeTotals`: workspace-wide range totals
      - `startDate` / `endDate`: window bounds

    This is the *real* day-by-day engagement earned during the window, not
    lifetime totals on posts published in the window. Numbers come from
    diffing cumulative metrics_history snapshots.

    Use this for: "how am I doing this week", "compare last week vs this
    week", "show me engagement over the last 30 days", "which day peaked".
    For per-post lifetime totals, use get_performance.

    Pass `post_id` for ONE post's history instead. The rows then carry
    cumulativeLikes / Comments / Shares / Impressions (totals as of that day)
    and dailyLikes / Comments / Shares / Impressions (earned since the previous
    row; NULL when unknowable), plus `spanDays` (how many days a daily value
    covers; older posts are read every few days, so do not chart a multi-day
    value as one day's spike) and `unreadableFields`. With `post_id` and no
    `days`, the post's full history comes back.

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

    try:
        data = await asyncio.to_thread(get_workspace_daily_metrics, wid, days=days)
    except Exception as e:
        logger.error("[MCP get_engagement_history] Error: %s", e, exc_info=True)
        return {"error": f"Failed to fetch engagement history (days={days})."}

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
            },
            wid,
        )

    basis_by_platform = data.get("basisByPlatform") or {}

    rows: list[dict[str, Any]] = []
    for day in series:
        date_key = day.get("date")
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
                    if f in ("likes", "comments", "shares", "impressions")
                    and (_metric_or_none(m, f) or 0) == 0
                )
                if platform_name in UNMEASURED_RETRY_PLATFORMS
                else []
            )
            artefacts = [f for f in artefacts if f not in withheld]
            rows.append({
                "date": date_key,
                "platform": platform_name,
                "likes": None if "likes" in withheld else _metric_or_none(m, "likes"),
                "comments": None if "comments" in withheld else _metric_or_none(m, "comments"),
                "shares": None if "shares" in withheld else _metric_or_none(m, "shares"),
                "impressions": None if "impressions" in withheld else _metric_or_none(m, "impressions"),
                "reachBasis": basis_by_platform.get(platform_name),
                "degraded": ", ".join(artefacts) if artefacts else None,
                "awaitingPermission": ", ".join(withheld) if withheld else None,
            })
        # The workspace-wide row keeps likes/comments/shares — those mean the
        # same thing on every platform, so they add. `impressions` does NOT:
        # daily-rollup writes null for it whenever the day spanned more than
        # one reach basis, and that null is carried here rather than repaired.
        # Summing LinkedIn impressions with TikTok views produces a number that
        # is not a quantity, which is the sum `get_performance` exists to refuse.
        totals = day.get("totals")
        rows.append({
            "date": date_key,
            "platform": "all",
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
        },
        wid,
    )


@mcp.tool(annotations=_annot("Get post by ID", read_only=True), meta=_POST_UI_META)
@requires("read")
async def get_post(post_id: str, workspace_id: str | None = None) -> dict[str, Any]:
    """Get a single post by ID, including aggregated and per-platform metrics.

    Returns the post content, target platforms, status, and the latest
    LIFETIME engagement metrics:
      - `metrics`: aggregated totals across all platforms
        ({likes, comments, shares, impressions})
      - `platformMetrics`: per-platform breakdown
        ({linkedin: {likes, comments, shares, impressions, ...}, x: {...}})
      - `metricsUpdatedAt`: when these numbers were last refreshed
      - `hostSupportsUi`: True when the host renders MCP-App iframes —
        i.e. the response also renders an editable post-card.
      - `hostSupportsUiActions`: True when that card's buttons can call
        back into the server. ROUTE ON THIS ONE, not the flag above.
        Rendering a card and being able to press its Add media button are
        different capabilities: where this is false the button paints and
        does nothing at all, so "click Add media" is a dead end there.
        See the media-attach routing in the server instructions for the
        per-host paths.

    For per-day historical engagement on this specific post (e.g.
    "what did this post earn each day for the last 14 days"),
    use get_engagement_history(post_id=...) instead.

    Args:
        post_id: The post ID.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id, host_supports_ui())
    if not post:
        return {"error": "Post not found."}
    # Verify user has access to the post's workspace
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    # Surface host UI capability so callers attaching media can pick the right
    # path without a wasted `request_upload_url` round-trip. Two flags, because
    # rendering the card and being able to press its Add media button are
    # different capabilities, and a host can have only the first.
    post["hostSupportsUi"] = host_supports_ui()
    post["hostSupportsUiActions"] = host_supports_ui_actions()
    options_block = platform_settings.describe(post)
    if options_block:
        post["platformOptions"] = options_block
    # Interpreted engagement, for a post that has any. `platformMetrics` above
    # is the raw Firestore row, where a 0 can mean "measured zero" or "this
    # platform has no such field" — the fetchers write both. Next.js owns the
    # table that tells them apart, so the card is handed cells rather than
    # counters and renders only the ones already marked `measured`.
    if post.get("status") == "published":
        try:
            result = await asyncio.to_thread(nextjs_client.post_metrics, user_wid, post_id)
            if isinstance(result, dict) and result.get("metrics"):
                post["metricCells"] = result["metrics"]
                post["metricsFetchedAt"] = result.get("fetchedAt")
        except Exception:
            # error-reporting: log-only — best-effort enrichment. The post
            # itself is the answer; missing metrics render as no metrics.
            logger.warning("[MCP get_post] metric enrichment failed", exc_info=True)
    return await _stamp_connections(post, user_wid, with_avatars=True)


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
    post = await asyncio.to_thread(get_post_by_id, post_id, False)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid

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
    card_shown: bool = True,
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
            "id": post_id,
            "workspaceId": wid,
            "text": text,
            "accountId": account_id,
            "platform": platform,
            "accountName": account.get("accountName", ""),
            "accountHandle": account.get("accountHandle", ""),
            "hashtags": hashtags or [],
            "status": "draft",
            "scheduled": False,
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
                    "published post. Mention them; the user can change them on "
                    "the card."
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
            # The user-facing step that unblocks it, for this host. Nested in
            # the notice so create_campaign's rows carry it unchanged, and so
            # it never collides with the top-level `nextStep` a dated draft
            # gets. `card_shown` because create_campaign renders the posts
            # table, not a post card with an Add media button.
            media_notice["nextStep"] = platform_rules.media_next_step(
                platform,
                ui=host_supports_ui(),
                ui_actions=host_supports_ui_actions(),
                card_shown=card_shown,
            )
            result["mediaRequired"] = media_notice
        settings_notice = platform_rules.draft_settings_notice(
            platform, {"accountId": account_id, "platformMetadata": platform_metadata}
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
        rules = platform_rules.media_rules_for(platform)
        if rules:
            result["platformMediaRules"] = rules
        title_notice = platform_rules.derived_title_notice(
            platform, text, has_explicit_title=bool(chosen.get("title"))
        )
        if title_notice:
            result["derivedTitle"] = title_notice

        if needs_reconnect:
            result["accountHealthWarnings"] = needs_reconnect
            result["accountHealthMessage"] = (
                "The target account needs to be reconnected before this draft "
                "can be published. Share the reauthUrl from the warning with "
                "the user, then wait for confirmation before calling "
                "publish_post / schedule_post — both will refuse until the "
                "account is healthy."
            )

        return result
    except Exception as e:
        logger.error("[MCP draft] Error: %s", e, exc_info=True)
        return {"error": "Failed to create post."}


@mcp.tool(annotations=_annot("Create draft post"), meta=_POST_UI_META)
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
    """Create ONE draft for ONE social account. Drafts only: schedule_post or publish_post sends it.

    - Saves the draft to the user's workspace and renders it as a post card,
      where the user can edit it, add media, and schedule or publish.
    - `account_id` is a social_account id from `workspaceAccounts` or
      list_social_accounts, never a platform name. With several accounts on a
      platform and no clear choice, ask the user first.
    - Voice comes from get_post_context(platform, account_id) for this account.
      Per account: a company page and a personal profile differ.
    - One idea on several accounts is create_campaign, not a loop of this tool.
    - Several versions for this account is ONE call: `text` is version A and
      `variants` holds up to 3 more, each a genuinely different angle. They
      render as one card with a version switcher. Looping paints one card per call.

    Platform rules the response enforces (details in the server instructions):
      - TikTok and YouTube need a video; Instagram and Pinterest need an image
        or video. Such a draft returns `mediaRequired`, and publish/schedule
        refuse it until attach_media runs, so ask for media in the same turn.
      - YouTube uses the first 100 characters as the title unless
        `platform_options.title` is set; `derivedTitle` says when that applies.
      - TikTok's audience is the account owner's choice, set on the card; it
        cannot be preselected, and publishing refuses with
        `tiktok_privacy_required` until it is.
      - Pinterest needs `pinterest_board_id` (from `boards` in get_post_context);
        without one the response carries a `pinterestBoard` message to follow.

    Args:
        text: Post copy. @mentions in text auto-link on X, Threads, TikTok and Facebook; LinkedIn rich mentions and Instagram photo tags go in `user_tags`.
        account_id: Social-account id the post publishes to. Required.
        hashtags: Without the # prefix. A list, or a comma/space-separated string.
        goal: e.g. "Educate", "Engage", "Promote", "Entertain".
        scheduled_for: ISO 8601. Pre-fills the date only; schedule_post schedules.
        campaign_id: Add this draft to an existing campaign.
        user_tags: [{username, platform, platformId (LinkedIn URN), type ("mention" | "photo_tag"), x, y (0-1, Instagram photo tags)}].
        pinterest_board_id: Pinterest only. Omitted = the account's first board.
        platform_options: Only what the user asked for. Instagram: publishType ("timeline" | "story"), postToGrid. Facebook: publishType ("timeline" | "story"; a story is one photo or one video, its text is not shown). Pinterest: pinTitle (≤100). YouTube: privacyStatus ("public" | "unlisted" | "private"), title (≤100), categoryId (e.g. "22", "28"), madeForKids. TikTok settings are set on the card, not here.
        variants: Up to 3 alternative versions for the same account (see above).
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

    result = await _draft_one_post(
        wid,
        text=text,
        account_id=account_id,
        hashtags=hashtags,
        goal=goal,
        parsed_schedule=parsed_schedule,
        scheduled_for=scheduled_for,
        campaign_id=campaign_id,
        user_tags=user_tags,
        pinterest_board_id=pinterest_board_id,
        platform_options=platform_options,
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
        "The voice for THIS account is the account's own recent posts, "
        "returned by get_post_context. If you drafted without loading them "
        "first, load them now and compare: if the copy doesn't sound like "
        "that account, delete it (delete_post) and redraft. Voice is "
        "per-account — never reuse one account's voice for another."
    )
    if alt_texts:
        result["variants"] = await _draft_variants(
            wid,
            primary=result,
            alt_texts=alt_texts,
            account_id=account_id,
            hashtags=hashtags,
            goal=goal,
            parsed_schedule=parsed_schedule,
            scheduled_for=scheduled_for,
            campaign_id=campaign_id,
            user_tags=user_tags,
            pinterest_board_id=pinterest_board_id,
            platform_options=platform_options,
        )
    return await _stamp_connections(result, wid, with_avatars=True)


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


async def _draft_variants(
    wid: str,
    *,
    primary: dict[str, Any],
    alt_texts: list[str],
    **draft_kwargs: Any,
) -> list[dict[str, Any]]:
    """Draft the alternative versions of a post, and list every version.

    Each alternative is its own draft through `_draft_one_post`, the same path
    as version A. One failing does not unwind the others: A already exists, and
    a version that could not be saved is reported in its own slot.
    """
    entries: list[dict[str, Any]] = [{**_variant_entry(primary), "label": "A"}]
    for i, alt in enumerate(alt_texts, start=1):
        label = _VARIANT_LABELS[i]
        drafted = await _draft_one_post(wid, text=alt, **draft_kwargs)
        if drafted.get("error"):
            entries.append({"label": label, "text": alt, "error": drafted["error"]})
            continue
        entries.append({**_variant_entry(drafted), "label": label})
    return entries


def _variant_entry(draft: dict[str, Any]) -> dict[str, Any]:
    """The fields the post card needs to show one version, nothing account-wide."""
    keep = (
        "postId", "id", "workspaceId", "text", "accountId", "platform",
        "accountName", "accountHandle", "hashtags", "status", "campaignId",
        "goal", "scheduledFor", "userTags", "characterCount", "characterLimit",
        "charactersRemaining",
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



@mcp.tool(name="update_post", annotations=_annot("Update post", destructive=True, open_world=True), meta=_POST_UI_META)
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
    """Update an existing post.

    Posts are single-account. To switch the target account, pass `account_id`
    and we re-bind the post (the platform is re-derived from the new account).
    There is no per-platform text variant — if the user wants the same idea
    on a different account with different copy, call `create_post` for a new
    draft (optionally sharing `campaign_id` to link them).

    The post's card is already on screen from create_post / get_post, so this
    call renders a one-line "updated" note instead of a second card, and the
    card above refreshes to the new version where the client allows it. Batch
    your changes into one call rather than several small ones.

    Args:
        post_id: The post ID to update.
        text: New post text.
        account_id: Optional — switch the post's target social account (also
            re-derives `platform`). Must be a social_account doc ID in this
            workspace, from list_social_accounts.
        hashtags: Updated hashtags without # prefix. A list; a comma- or space-separated string is also accepted.
        goal: Updated goal.
        status: "draft" or "scheduled".
        scheduled_for: ISO 8601 datetime for scheduling.
        campaign_id: Optional grouping ID; reuse across related drafts.
        pinterest_board_id: Pinterest posts only. Set the board the pin publishes to, an id from `boards` in get_post_context.
        platform_options: Per-platform settings to change, merged into the post's existing ones (see create_post for the keys). Pass a setting as null to clear it back to the platform default. Pinterest also takes newBoardName: a board with that name is created on the account and set as the pin's board. TikTok settings are not accepted — the user sets them on the card.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    from app.firestore.social_accounts import get_social_account

    # Resolve workspace from the post itself
    post = await asyncio.to_thread(get_post_by_id, post_id, False)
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

    # The board belongs to the account the post will be bound to after this
    # call, so validate against that one. Written as a field-level merge so the
    # composer's other Pinterest settings for the account survive.
    target_account = account_id or post.get("accountId") or ""
    target_platform = new_platform or post.get("platform") or ""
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
        return {**settings, "postId": post_id}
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

    # Rescheduling goes straight to the Next.js schedule endpoint, so it has to
    # pass the same gate schedule_post runs first: a post card's date picker
    # used to commit a post over the character limit, or with no video for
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
        refusal = await _campaign_dispatch_guards(candidate, wid, verb="schedule")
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
        # Return the freshly persisted post so the post-card UI doesn't have
        # to do a second get_post round-trip after every save — one read on
        # the server is much cheaper than a full iframe-to-server hop.
        fresh = await asyncio.to_thread(get_post_by_id, post_id, host_supports_ui()) or {}
        response = {
            "success": True,
            "postId": post_id,
            "updatedFields": updated_fields,
            **fresh,
            **_char_limit_info(fresh.get("platform", ""), fresh.get("text", "")),
            # Every update_post call the model makes paints a new post-preview
            # iframe (the UI is attached at registration, not per response), so
            # three edits in a row used to stack three full cards of the same
            # post. The card that matters is already above: the iframe reads
            # this flag, renders a one-line revision stub instead, and hands the
            # fresh post to that earlier card. The card's own Save goes through
            # callServerTool, which paints nothing and ignores the flag.
            "display": "revision",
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
        # Only when this edit moved the post onto a Pinterest account: ordinary
        # edits from the post card should not cost a Pinterest round trip each.
        if account_id is not None and new_platform == "pinterest":
            board_notice = await pinterest_boards.draft_board_notice(
                wid, account_id, pinterest_boards.chosen_board_id(fresh)
            )
            if board_notice:
                response["pinterestBoard"] = board_notice
        return await _stamp_connections(response, wid, with_avatars=True)
    except Exception as e:
        logger.error("[MCP update_post] Error: %s", e, exc_info=True)
        return {"error": "Failed to update post."}


async def _card_owned_post(post_id: str, workspace_id: str | None) -> tuple[dict, str] | dict:
    """The post and its workspace when the caller may edit it, else an error."""
    post = await asyncio.to_thread(get_post_by_id, post_id, False)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    return post, user_wid


@mcp.tool(
    name="get_post_settings",
    annotations=_annot("Load post settings (iframe-internal)", read_only=True),
    meta=_APP_ONLY_META,
)
@requires("read")
async def get_post_settings(
    post_id: str,
    workspace_id: str | None = None,
    from_ui_bridge: bool = False,
) -> dict[str, Any]:
    """IFRAME-INTERNAL. DO NOT CALL FROM CHAT.

    Loads what the post card's settings panel needs that the post itself does
    not carry: a Pinterest account's boards, or a TikTok creator's current
    audience options. Both are live lookups against the platform, so they run
    when the user opens the panel rather than on every card render.

    Args:
        post_id: The post whose settings panel is open.
        workspace_id: Workspace ID or name.
        from_ui_bridge: Set ONLY by the iframe bridge. Never by the LLM.
    """
    if not from_ui_bridge:
        return {"error": "get_post_settings is iframe-internal and cannot be called from chat."}
    found = await _card_owned_post(post_id, workspace_id)
    if isinstance(found, dict):
        return found
    post, wid = found
    platform = (post.get("platform") or "").lower()
    account_id = post.get("accountId") or ""
    response: dict[str, Any] = {
        "postId": post_id,
        "platformOptions": platform_settings.describe(post),
    }
    if platform == "pinterest":
        info = await pinterest_boards.fetch_boards(wid, account_id)
        response["boards"] = info.get("boards")
        response["boardId"] = pinterest_boards.chosen_board_id(post)
        if info.get("boardsError"):
            response["boardsError"] = info["boardsError"]
    elif platform == "tiktok":
        try:
            response["creatorInfo"] = await asyncio.to_thread(
                nextjs_client.tiktok_creator_info, wid, account_id
            )
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — TikTok refusing (rate limit, expired
            # token, unaudited app) is shown on the card, not a defect.
            response["creatorInfoError"] = refusal.payload.get("message") or refusal.payload.get("error")
        except Exception:
            logger.exception("[MCP get_post_settings] TikTok creator info failed")
            response["creatorInfoError"] = "TikTok's posting options could not be loaded."
    return response


@mcp.tool(
    name="set_tiktok_post_options",
    annotations=_annot("Save TikTok settings (iframe-internal)"),
    meta=_APP_ONLY_META,
)
@requires("write")
async def set_tiktok_post_options(
    post_id: str,
    privacy_level: str,
    allow_comments: bool | None = None,
    allow_duet: bool | None = None,
    allow_stitch: bool | None = None,
    branded_content: bool = False,
    brand_organic: bool = False,
    ai_generated: bool = False,
    workspace_id: str | None = None,
    from_ui_bridge: bool = False,
) -> dict[str, Any]:
    """IFRAME-INTERNAL. DO NOT CALL FROM CHAT.

    Saves the TikTok settings a person chose on the post card. TikTok requires
    the creator to choose the audience themselves, per post, from the options
    it returns for their account, so this is the one write path for them and
    it refuses any call that did not come from the card.

    Args:
        post_id: The TikTok post.
        privacy_level: One of the creator's `privacyLevelOptions`.
        allow_comments: Whether viewers may comment.
        allow_duet: Whether viewers may Duet the video.
        allow_stitch: Whether viewers may Stitch the video.
        branded_content: The video promotes a third party.
        brand_organic: The video promotes the creator's own business.
        ai_generated: The video is AI-generated content.
        workspace_id: Workspace ID or name.
        from_ui_bridge: Set ONLY by the iframe bridge. Never by the LLM.
    """
    if not from_ui_bridge:
        return {
            "error": "tiktok_settings_need_the_creator",
            "message": (
                "TikTok settings can only be chosen by the account owner. Ask the "
                "user to pick them under TikTok settings on the post card."
            ),
        }
    found = await _card_owned_post(post_id, workspace_id)
    if isinstance(found, dict):
        return found
    post, wid = found
    if (post.get("platform") or "").lower() != "tiktok":
        return {"error": "This is not a TikTok post.", "postId": post_id}
    if post.get("status") not in ("draft", "scheduled"):
        return {"error": "Only drafts and scheduled posts can be changed.", "postId": post_id}

    # Validated against what TikTok offers right now, not what the card was
    # shown: a creator who went private in between is no longer offered
    # "Everyone", and TikTok rejects the post if we send it.
    try:
        creator_info = await asyncio.to_thread(
            nextjs_client.tiktok_creator_info, wid, post.get("accountId") or ""
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — TikTok's refusal is the answer.
        return {**refusal.payload, "postId": post_id}

    checked = platform_settings.normalize_tiktok(
        creator_info,
        {
            "privacyLevel": privacy_level,
            "allowComments": allow_comments,
            "allowDuet": allow_duet,
            "allowStitch": allow_stitch,
            "brandedContent": branded_content,
            "brandOrganic": brand_organic,
            "aiGenerated": ai_generated,
        },
    )
    if checked.get("error"):
        return {**checked, "postId": post_id}

    await asyncio.to_thread(
        update_post,
        post_id=post_id,
        updated_by=get_user_id(),
        platform_metadata_patch={post.get("accountId") or "": checked["patch"]},
    )
    fresh = await asyncio.to_thread(get_post_by_id, post_id, host_supports_ui()) or {}
    return {
        "success": True,
        "postId": post_id,
        **fresh,
        "platformOptions": platform_settings.describe(fresh),
        "publishBlocker": _publish_blockers(fresh),
    }


@mcp.tool(name="delete_post", annotations=_annot("Delete post", destructive=True, open_world=True))
@requires("write")
async def delete_post_tool(
    post_id: str,
    delete_from_platforms: bool | list[str] | None = None,
    preserve_analytics: bool | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Delete a post from the workspace.

    Drafts and scheduled posts are hard-deleted. Published posts are soft-deleted
    by default (the post is hidden from lists but metrics history is preserved);
    pass preserve_analytics=False to hard-delete a published post instead.

    Args:
        post_id: The post ID to delete.
        delete_from_platforms: If True, also delete the post from every social
            platform it was successfully published to. Pass a list of platform
            names (e.g. ["linkedin", "x"]) to delete from a subset only.
            TikTok does not expose a delete API and is never included.
            Omit or pass None to leave platform posts live.
        preserve_analytics: For published posts, keep metrics history and
            soft-delete the post. Defaults to True for published posts and
            False for drafts/scheduled. Pass False to force hard-delete.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id, False)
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
        return response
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


@mcp.tool(annotations=_annot("Publish post now", destructive=True, open_world=True))
@requires("publish")
async def publish_post(post_id: str, workspace_id: str | None = None) -> dict[str, Any]:
    """Publish a draft post immediately to its target account. Call this after create_post to publish right away instead of scheduling for later.

    Waits for the publish to complete on the target platform (up to about
    half a minute) and returns the live post URL in `url`.

    Publishing several posts? Call publish_campaign instead. Each publish_post
    waits out its own polling window, so running them back to back multiplies
    that wait; publish_campaign dispatches them together and waits once.

    Args:
        post_id: The post ID returned by create_post.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id, False)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid

    target_account_id = _post_account_id(post)
    target_platform = post.get("platform") or ""

    # Refuse to dispatch text that exceeds the platform's hard character limit —
    # the platform API would reject it (or it'd publish truncated). Surface the
    # count so the model trims instead of retrying blindly.
    char_info = _char_limit_info(target_platform, post.get("text"))
    if char_info.get("overLimit"):
        return {
            "error": "over_character_limit",
            "message": char_info["characterLimitWarning"],
            "postId": post_id,
            **char_info,
        }

    # Refuse to dispatch a post the platform is guaranteed to reject: no copy,
    # missing required media, or an attachment it can't render. The web app
    # blocks all three before it will publish (compose validation bar +
    # posts/create); the internal publish-post route this tool calls does not,
    # so without this the post queues, fails inside a Cloud Task, and the model
    # reports success it never got.
    blocker = _publish_blockers(post)
    if blocker:
        return {**blocker, "postId": post_id}

    # Refuse to dispatch when the target account is missing or unhealthy.
    # Without this guard the Next.js dispatcher silently drops unhealthy
    # accounts (publish/[platform]/route.ts) and the user thinks the post
    # went out when it didn't.
    health_issues = await _check_account_health(wid, target_account_id)
    if pending_refusal := _pending_payment_refusal(health_issues, "publish"):
        return await _stamp_connections({**pending_refusal, "postId": post_id}, wid)
    if health_issues:
        return await _stamp_connections({
            "error": "account_needs_reconnect",
            "message": (
                "Cannot publish: the target account is missing or needs to be "
                "reconnected. Tell the user which account is affected and share "
                "the reauthUrl so they can fix it."
            ),
            "postId": post_id,
            "issues": health_issues,
        }, wid)

    try:
        queue_result = await asyncio.to_thread(nextjs_client.publish_post, wid, post_id)
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A plan limit declining a
        # request is a product outcome, not a defect; the payload is the answer.
        # Re-emit it so the model reports the real reason instead of retrying.
        return {**refusal.payload, "postId": post_id}
    except Exception as e:
        logger.error("[MCP publish_post] Error: %s", e, exc_info=True)
        return {"error": f"Failed to publish post {post_id}."}

    # _wait_for_publish_completion + _format_publish_results still operate over
    # a list (so the polling loop stays compatible with the per-platform
    # platformStatus shape Firestore writes). With single-account that list
    # always has length 1.
    poll_platforms = [target_platform] if target_platform else []
    if not poll_platforms:
        return await _stamp_connections({"postId": post_id, **queue_result}, wid)

    completion = await _wait_for_publish_completion(post_id, poll_platforms)
    per_platform, all_urls = _format_publish_results(
        completion["platformStatus"], poll_platforms
    )

    response: dict[str, Any] = {
        "postId": post_id,
        "platforms": per_platform,
    }
    if all_urls:
        response["url"] = all_urls[0]
        if len(all_urls) > 1:
            response["urls"] = all_urls
    if not completion["complete"]:
        response["pending"] = True
        response["message"] = (
            "Publish is still in progress on at least one platform. "
            "Call get_post in a few seconds to retrieve the final URL."
        )

    return await _stamp_connections(response, wid)


@mcp.tool(annotations=_annot("Schedule post", destructive=True, open_world=True))
@requires("publish")
async def schedule_post(
    post_id: str,
    scheduled_for: str,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Schedule a draft post for automatic publishing at a specific time. Call this after create_post to actually schedule the post. The post must exist and be bound to a social account.

    Args:
        post_id: The post ID returned by create_post.
        scheduled_for: ISO 8601 datetime (e.g. "2026-04-01T10:00:00Z"). Must be in the future and at most 30 days ahead.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id, False)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid

    # Refuse to schedule text over the platform's hard character limit — it would
    # just fail at publish time. Same guard as publish_post.
    char_info = _char_limit_info(post.get("platform") or "", post.get("text"))
    if char_info.get("overLimit"):
        return {
            "error": "over_character_limit",
            "message": char_info["characterLimitWarning"],
            "postId": post_id,
            **char_info,
        }

    # Same platform-rule gate as publish_post. Scheduling a post that can't
    # publish just moves the failure to a time when nobody is watching — which
    # is exactly how these die today.
    blocker = _publish_blockers(post)
    if blocker:
        return {**blocker, "postId": post_id}

    # Block scheduling against unhealthy/missing accounts. Same rationale as
    # publish_post — we only check current state (the token could expire again
    # before the scheduled time), but this catches the common "reconnected the
    # wrong account, scheduling to the broken one" footgun.
    target_account_id = _post_account_id(post)
    health_issues = await _check_account_health(wid, target_account_id)
    if pending_refusal := _pending_payment_refusal(health_issues, "schedule"):
        return await _stamp_connections({**pending_refusal, "postId": post_id}, wid)
    if health_issues:
        return await _stamp_connections({
            "error": "account_needs_reconnect",
            "message": (
                "Cannot schedule: the target account is missing or needs to be "
                "reconnected. Tell the user which account is affected and share "
                "the reauthUrl so they can fix it before scheduling."
            ),
            "postId": post_id,
            "issues": health_issues,
        }, wid)

    try:
        result = await asyncio.to_thread(nextjs_client.schedule_post, wid, post_id, scheduled_for)
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A plan limit declining a
        # request is a product outcome, not a defect; the payload is the answer.
        # Re-emit it so the model reports the real reason instead of retrying.
        return {**refusal.payload, "postId": post_id}
    except Exception as e:
        logger.error("[MCP schedule_post] Error: %s", e, exc_info=True)
        return {"error": f"Failed to schedule post {post_id} for {scheduled_for}."}
    return await _stamp_connections(result if isinstance(result, dict) else {"result": result}, wid)


# ---------------------------------------------------------------------------
# Campaigns — one action, N accounts
# ---------------------------------------------------------------------------
#
# A campaign is N independent post documents sharing a `campaignId`. Nothing
# about the documents is special: each still binds to exactly one account, gets
# its own Cloud Task and fails on its own. What these tools add is that one
# tool call can create or dispatch the whole set.
#
# Two reasons that matters, and only one of them is convenience:
#
#   Round trips. `publish_post` waits for the platform to answer — it polls one
#   document for up to _PUBLISH_POLL_TIMEOUT seconds. Four sequential calls is
#   four times that, past most hosts' tool timeout. `publish_campaign` fires
#   all N at once and runs ONE polling loop that reads every document per tick,
#   so a four-account publish costs what a one-account publish costs.
#
#   Media. Attaching one image to four posts was an upload plus four
#   `attach_media` calls. `create_campaign` takes `media_urls` once and hands
#   it to every draft.
#
# What they deliberately do NOT do is take one body and a list of accounts.
# `variants` carries the copy per account, because the voice is per account —
# a LinkedIn company page and a personal profile do not sound alike, and a
# shape that made the shared body the easy path would quietly undo that.

#: Above this a "campaign" is a bulk operation with different failure
#: characteristics, and the poll loop stops being cheap.
_MAX_CAMPAIGN_POSTS = 10


async def _campaign_dispatch_guards(post: dict, wid: str, *, verb: str) -> dict | None:
    """The checks `publish_post` and `schedule_post` each run before dispatch.

    Character limit, then platform rules, then account health — in that order,
    because the cheapest and most likely failure should be the one reported.
    Returns a ready-to-return refusal, or None when the post can go.
    """
    char_info = _char_limit_info(post.get("platform") or "", post.get("text"))
    if char_info.get("overLimit"):
        return {
            "error": "over_character_limit",
            "message": char_info["characterLimitWarning"],
            **char_info,
        }

    blocker = _publish_blockers(post)
    if blocker:
        return blocker

    health_issues = await _check_account_health(wid, _post_account_id(post))
    if pending_refusal := _pending_payment_refusal(health_issues, verb):
        return pending_refusal
    if health_issues:
        return {
            "error": "account_needs_reconnect",
            "message": (
                f"Cannot {verb}: this account is missing or needs to be reconnected. "
                "Share the reauthUrl with the user."
            ),
            "issues": health_issues,
        }
    return None


async def _resolve_campaign_targets(
    wid: str,
    post_ids: list[str] | None,
    campaign_id: str | None,
) -> tuple[list[dict], list[dict]] | dict:
    """The posts a campaign action applies to.

    Accepts either explicit `post_ids` or a `campaign_id` to look them up. A
    post that cannot be found is reported as its own failed entry rather than
    aborting the batch — the same rule the rest of this file follows, because
    one bad ID should not cancel three healthy posts.

    Returns `(posts, failures)` or an error dict when there is nothing to act on.
    """
    ids = [pid for pid in (post_ids or []) if isinstance(pid, str) and pid]
    if campaign_id and not ids:
        listed = await asyncio.to_thread(
            get_workspace_posts, wid, limit=_MAX_CAMPAIGN_POSTS, campaign_id=campaign_id
        )
        ids = [p["id"] for p in listed]
        if not ids:
            return {"error": f"No posts found for campaign {campaign_id!r} in this workspace."}

    if not ids:
        return {"error": "Pass post_ids, or a campaign_id whose posts you want to act on."}
    if len(ids) > _MAX_CAMPAIGN_POSTS:
        return {
            "error": "too_many_posts",
            "message": (
                f"A campaign action covers at most {_MAX_CAMPAIGN_POSTS} posts. "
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
    timeout_seconds: float = 25.0,
    poll_interval: float = 1.5,
) -> dict[str, dict[str, Any]]:
    """Poll every post in one loop, reading them all per tick.

    The single-post helper reads one document every 1.5s. Running it N times
    over would be N times the reads AND N times the wall clock, since each call
    waits out its own timeout before the next begins. `get_all` fetches the
    whole set in one round trip, so N posts cost one publish's worth of both.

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


@mcp.tool(annotations=_annot("Create a campaign (one idea, several accounts)"), meta=_POSTS_TABLE_UI_META)
@requires("write")
async def create_campaign(
    variants: list[dict],
    campaign_id: str | None = None,
    media_urls: list[str] | None = None,
    scheduled_for: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Draft the same idea across several accounts in one call. Each variant carries its OWN copy, written for that account. Creates DRAFTS only — follow with schedule_campaign or publish_campaign.

    Use this instead of calling create_post once per account when the user
    wants one idea on several accounts. It writes one independent post per
    account, all sharing a campaign so the user sees them as a set, and
    attaches shared media to every one of them in the same call.

    WRITE EACH VARIANT SEPARATELY. `variants` takes per-account copy on
    purpose: there is no "one body, many accounts" parameter, because the same
    text on LinkedIn and X is worse on both. Before drafting, call
    `get_post_context(account_ids=[...])` once for every target account and
    match each account's own recent posts.

    The response renders the posts table, not a post card — the set is the
    thing the user is looking at. To open or edit one of them, the user clicks
    its row; you can also call `get_post` for a single editable card.

    Media, character limits and account health work exactly as in create_post,
    per variant. A variant that fails validation is reported in `posts` with
    its reason and the others still get created.

    Args:
        variants: One entry per target account: `{"account_id": str, "text": str}`
            plus optional `hashtags`, `goal`, `user_tags`, `pinterest_board_id`,
            `platform_options` —
            the same fields create_post takes. Account IDs come from
            list_social_accounts.
        campaign_id: Reuse an existing campaign to add accounts to it. Omit to
            mint a new one.
        media_urls: Attached to EVERY post in the campaign. Use it for the one
            image or video the whole set shares.
        scheduled_for: ISO 8601. Pre-fills the date on every draft. Does NOT
            schedule anything — call schedule_campaign.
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

    effective_campaign = campaign_id or f"camp-{uuid.uuid4().hex[:12]}"

    created: list[dict[str, Any]] = []
    results: list[dict[str, Any]] = []

    # Sequential, not gathered. Each draft is one small Firestore write, and
    # running them in order keeps the campaign's createdAt ordering equal to
    # the order the model asked for — which is what the list uses to pick the
    # entry that stands for the set.
    for variant in variants:
        if not isinstance(variant, dict):
            results.append({"status": "rejected", "error": "Each variant must be an object."})
            continue
        account_id = variant.get("account_id") or variant.get("accountId")
        text = variant.get("text") or ""
        if not account_id or not isinstance(account_id, str):
            results.append({"status": "rejected", "error": "variant.account_id is required."})
            continue

        drafted = await _draft_one_post(
            wid,
            card_shown=False,
            text=text,
            account_id=account_id,
            hashtags=_normalize_hashtags(variant.get("hashtags")),
            goal=variant.get("goal"),
            parsed_schedule=parsed_schedule,
            scheduled_for=scheduled_for,
            campaign_id=effective_campaign,
            user_tags=variant.get("user_tags") or variant.get("userTags"),
            media_urls=media_urls,
            pinterest_board_id=variant.get("pinterest_board_id") or variant.get("pinterestBoardId"),
            platform_options=variant.get("platform_options") or variant.get("platformOptions"),
        )
        if drafted.get("error"):
            rejected = {"accountId": account_id, "status": "rejected", "error": drafted["error"]}
            if drafted.get("boards") is not None:
                rejected["boards"] = drafted["boards"]
            results.append(rejected)
            continue

        created.append(drafted)
        results.append({
            "postId": drafted["postId"],
            "accountId": account_id,
            "platform": drafted.get("platform"),
            "accountName": drafted.get("accountName"),
            "status": "draft",
            **{
                k: drafted[k]
                for k in ("mediaRequired", "settingsRequired", "derivedTitle", "pinterestBoard", "prefilledSettings")
                if k in drafted
            },
            **{k: drafted[k] for k in ("characterCount", "characterLimit", "overLimit") if k in drafted},
        })

    if not created:
        return {
            "error": "No posts were created.",
            "posts": results,
        }

    # `posts` is what the posts-table iframe renders, so it carries the row
    # shape that app already reads.
    payload: dict[str, Any] = {
        "success": True,
        "campaignId": effective_campaign,
        "posts": [
            {
                "id": post["postId"],
                "text": post.get("text", ""),
                "accountId": post.get("accountId"),
                "platform": post.get("platform"),
                "campaignId": effective_campaign,
                "status": "draft",
                "scheduled": False,
                "scheduledFor": scheduled_for,
                "mediaUrls": media_urls or [],
            }
            for post in created
        ],
        "totalCount": len(created),
        "results": results,
        # The id is spelled out because an account created
        # campaigns and never called either follow-up — every post was
        # scheduled one by one, which is right only when the times differ.
        "nextStep": (
            f"These are DRAFTS. Same time for every post: "
            f"schedule_campaign(campaign_id=\"{effective_campaign}\", scheduled_for=...). "
            f"Right now: publish_campaign(campaign_id=\"{effective_campaign}\"). "
            "Different times per account: schedule_post for each post id."
        ),
        "voiceReminder": (
            "Each post must sound like ITS OWN account. If you wrote these from "
            "memory rather than from get_post_context, read each account's recent "
            "posts now and redraft any that do not match."
        ),
    }
    # Stamped ONCE, for the whole set, and without avatars: a per-post stamp
    # would repeat the workspace's entire account list N times, and inlined
    # avatars on top of that is what overruns a host's tool-result cap.
    return await _stamp_connections(payload, wid)


@mcp.tool(annotations=_annot("Schedule a whole campaign", destructive=True, open_world=True))
@requires("publish")
async def schedule_campaign(
    scheduled_for: str,
    campaign_id: str | None = None,
    post_ids: list[str] | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Schedule every post in a campaign for the same time, in one call.

    Renders nothing, like schedule_post. A post that cannot be scheduled —
    over the character limit, missing required media, disconnected account —
    is reported on its own and the rest still go.

    Args:
        scheduled_for: ISO 8601 datetime, at most 30 days ahead. Applied to every post in the set.
        campaign_id: The campaign to schedule. Returned by create_campaign.
        post_ids: Explicit posts instead of a whole campaign.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    resolved = await _resolve_campaign_targets(wid, post_ids, campaign_id)
    if isinstance(resolved, dict):
        return resolved
    posts, results = resolved

    dispatchable: list[dict] = []
    for post in posts:
        refusal = await _campaign_dispatch_guards(post, wid, verb="schedule")
        if refusal:
            results.append({"postId": post["id"], "status": "refused", **refusal})
            continue
        dispatchable.append(post)

    async def _one(post: dict) -> dict[str, Any]:
        try:
            await asyncio.to_thread(nextjs_client.schedule_post, wid, post["id"], scheduled_for)
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — refusal tier. A plan limit declining
            # a request is a product outcome, not a defect.
            return {"postId": post["id"], "status": "refused", **refusal.payload}
        except Exception as e:
            logger.error("[MCP schedule_campaign] Error: %s", e, exc_info=True)
            return {"postId": post["id"], "status": "failed", "error": "Failed to schedule."}
        return {
            "postId": post["id"],
            "platform": post.get("platform"),
            "status": "scheduled",
            "scheduledFor": scheduled_for,
        }

    results.extend(await asyncio.gather(*[_one(p) for p in dispatchable]))
    scheduled = [r for r in results if r.get("status") == "scheduled"]
    return await _stamp_connections(
        {
            "success": bool(scheduled),
            "campaignId": campaign_id,
            "scheduledCount": len(scheduled),
            "posts": results,
        },
        wid,
    )


@mcp.tool(annotations=_annot("Publish a whole campaign now", destructive=True, open_world=True))
@requires("publish")
async def publish_campaign(
    campaign_id: str | None = None,
    post_ids: list[str] | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Publish every post in a campaign right now, in one call, and wait for the platforms to answer.

    Prefer this over calling publish_post once per post. Each publish_post
    waits out its own polling window, so four of them in a row can take four
    times as long as one and exceed the host's tool timeout. This dispatches
    all of them at once and polls the whole set together, so the wait is the
    same as for a single post.

    A post that cannot publish is reported on its own and the rest still go.
    Live URLs come back per post in `posts[].url`.

    Args:
        campaign_id: The campaign to publish. Returned by create_campaign.
        post_ids: Explicit posts instead of a whole campaign.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    resolved = await _resolve_campaign_targets(wid, post_ids, campaign_id)
    if isinstance(resolved, dict):
        return resolved
    posts, results = resolved

    dispatchable: list[dict] = []
    for post in posts:
        refusal = await _campaign_dispatch_guards(post, wid, verb="publish")
        if refusal:
            results.append({"postId": post["id"], "status": "refused", **refusal})
            continue
        dispatchable.append(post)

    async def _queue(post: dict) -> dict[str, Any]:
        try:
            await asyncio.to_thread(nextjs_client.publish_post, wid, post["id"])
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — refusal tier, same as publish_post.
            return {"postId": post["id"], "status": "refused", **refusal.payload}
        except Exception as e:
            logger.error("[MCP publish_campaign] Error: %s", e, exc_info=True)
            return {"postId": post["id"], "status": "failed", "error": "Failed to publish."}
        return {"postId": post["id"], "status": "queued"}

    queued = await asyncio.gather(*[_queue(p) for p in dispatchable])
    by_id = {p["id"]: p for p in dispatchable}
    live = {r["postId"]: by_id[r["postId"]].get("platform") or "" for r in queued if r["status"] == "queued"}
    live = {pid: platform for pid, platform in live.items() if platform}

    statuses = await _wait_for_campaign_completion(live) if live else {}

    urls: list[str] = []
    pending = False
    for entry in queued:
        post_id = entry["postId"]
        platform = live.get(post_id)
        if entry["status"] != "queued" or not platform:
            results.append(entry)
            continue
        formatted, post_urls = _format_publish_results(statuses.get(post_id, {}), [platform])
        detail = formatted.get(platform, {})
        if detail.get("status") == "pending":
            pending = True
        urls.extend(u for u in post_urls if u not in urls)
        results.append({
            "postId": post_id,
            "platform": platform,
            "accountName": by_id[post_id].get("accountName"),
            **detail,
        })

    published = [r for r in results if r.get("status") == "success"]
    payload: dict[str, Any] = {
        "success": bool(published),
        "campaignId": campaign_id,
        "publishedCount": len(published),
        "posts": results,
    }
    if urls:
        payload["urls"] = urls
    if pending:
        payload["pending"] = True
        payload["message"] = (
            "At least one post is still publishing. Call list_posts with the "
            "campaign_id in a few seconds for the final URLs."
        )
    return await _stamp_connections(payload, wid)


@mcp.tool(annotations=_annot("Retry failed publish", destructive=True, open_world=True))
@requires("publish")
async def retry_failed_post(post_id: str, workspace_id: str | None = None) -> dict[str, Any]:
    """Retry a post that failed to publish.

    Args:
        post_id: The failed post ID to retry.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id, False)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid

    # A retry that changes nothing fails identically. This is the loop the
    # rules exist to break: seven TikTok drafts, no video, retried blind.
    blocker = _publish_blockers(post)
    if blocker:
        return {**blocker, "postId": post_id}

    try:
        return await asyncio.to_thread(nextjs_client.retry_post, wid, post_id)
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A plan limit declining a
        # request is a product outcome, not a defect; the payload is the answer.
        # Re-emit it so the model reports the real reason instead of retrying.
        return {**refusal.payload, "postId": post_id}
    except Exception as e:
        logger.error("[MCP retry_failed_post] Error: %s", e, exc_info=True)
        return {"error": f"Failed to retry post {post_id}."}


@mcp.tool(annotations=_annot("List media library", read_only=True), meta=_MEDIA_UI_META)
@requires("read")
async def list_media(
    media_type: str | None = None,
    limit: int = 30,
    workspace_id: str | None = None,
    cursor: str | None = None,
) -> dict[str, Any]:
    """List media files in the workspace media library.

    Returns uploaded images, videos, and PDF documents with URLs that can be
    attached to posts. Use this to find existing media before creating posts
    for visual platforms like Instagram, TikTok, or Pinterest, or for
    LinkedIn document posts.

    For libraries larger than `limit`, the response includes `nextCursor` —
    pass it back as `cursor` to fetch the next page. `nextCursor` is null
    when there are no more items.

    Args:
        media_type: Filter by type: "image", "video", "document" (PDFs), or None for all.
        limit: Max items per page (default 30, max 100).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        cursor: Pagination cursor from a previous call's `nextCursor`. Omit for the first page.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped = min(max(1, limit), 100)
    # Normalize aliases: PDFs are stored as "document" in the DB
    normalized_type = "document" if media_type and media_type.lower() in ("pdf", "document") else media_type
    items, next_cursor = await asyncio.to_thread(
        get_workspace_media,
        wid,
        media_type=normalized_type,
        limit=clamped,
        cursor_id=cursor or None,
        inline_previews=_inline_previews_for_host(),
    )
    return {
        "media": items,
        "totalCount": len(items),
        "workspaceId": wid,
        "nextCursor": next_cursor,
    }


@mcp.tool(annotations=_annot("Attach media to post", destructive=True))
@requires("write")
async def attach_media(
    post_id: str,
    media_urls: list[str],
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Set the media (images, videos, or PDFs) on an existing post.

    Sets the media URLs on the post. Use URLs from list_media or any
    Firebase Storage URL from the workspace. This REPLACES any existing
    media on the post, so pass the full list you want the post to end up
    with — and pass an EMPTY list to remove all media from it. There is no
    separate detach tool; this is the only writer of a post's media.

    Required for publishing to visual platforms like Instagram, TikTok,
    and Pinterest which require at least one media file. PDFs are only
    rendered natively by LinkedIn (as document posts); other platforms
    will skip PDF attachments at publish time. Clearing the media on a post
    for a platform that requires it returns a `publishBlocker` saying so —
    the write still happens, because a draft is allowed to be incomplete.

    Args:
        post_id: The post ID to set media on.
        media_urls: List of media URLs (from list_media or Firebase Storage).
            Empty list clears the post's media.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id, False)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    refusal = _published_post_refusal(post, post_id)
    if refusal:
        return refusal
    # An empty list is "remove everything", not a mistake.
    #
    # This used to refuse it. `attach_media` is the only writer of
    # `content.mediaUrls` — `update_post` has no media argument and there is no
    # detach tool — so refusing the empty list made removing a post's last
    # attachment impossible over MCP. The post-card iframe computes removal as
    # "attach the shorter list" (`post-card.ts` detachMedia / togglePickerItem),
    # so unchecking the final image sent `media_urls: []`, got this refusal, and
    # filed a UiError. Nothing downstream needs a non-empty list: the Firestore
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
        return result
    except Exception as e:
        logger.error("[MCP attach_media] Error: %s", e, exc_info=True)
        return {"error": f"Failed to attach media to post {post_id}."}


# Hosts ChatGPT serves conversation attachments from. `download_url` arrives as
# a tool argument, so without an allowlist this tool would be a general-purpose
# "fetch any URL from our Cloud Run egress" gadget driven by whatever the model
# was told to pass. `upload_media` is deliberately open (its whole purpose is a
# user-supplied public URL); this one has exactly one legitimate source.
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


@mcp.tool(
    name="attach_chatgpt_file",
    annotations=_annot("Attach a file from the chat", open_world=True),
    meta={"openai/fileParams": ["file"]},
)
@requires("media")
async def attach_chatgpt_file(
    file: ChatGptFile,
    attach_to_post_id: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Put a file the user attached in ChatGPT into the workspace library.

    THE local-file path on ChatGPT, and the only one that works there. The
    signed-URL flow cannot: ChatGPT's tool runtime cannot reach or resolve
    `storage.googleapis.com`, so the PUT never completes no matter how the
    model holds it. `upload_media_inline` works but carries the bytes through
    the transcript, which is fine for a screenshot and hopeless for video.

    Antwork downloads the file server-side from `download_url`, so the bytes
    never enter the conversation and a 100 MB video costs the same context as
    a 10 KB one.

    Pass `attach_to_post_id` to land it on a draft in the same step. The file
    is added to the media the draft already has; nothing attached is removed.

    Size caps are the store's own: 10 MB for images, 100 MB for video and PDF.

    KNOWN LIMITATION — the ChatGPT mobile apps do not send a real file object
    here. They send a placeholder string with no URL, which is an OpenAI bug
    (openai/openai-apps-sdk-examples#185), not something this server can work
    around. On mobile, tell the user to add the file from the Media page in the
    antwork.io web app and then use `list_media` + `attach_media`.

    Args:
        file: The attachment, supplied by ChatGPT. Do not synthesize this —
            it only arrives when the user actually attached a file.
        attach_to_post_id: Draft to add the file to, if there is one.
        workspace_id: Workspace ID or name. Optional if the user has only one.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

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
            "[MCP attach_chatgpt_file] unusable download_url "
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
                "no bytes to download. Ask the user to click Add media on the "
                "post card and pick the file from their device, or to add it "
                "on the Media page of the antwork.io web app, then call "
                "`list_media` and `attach_media` to put it on the post. If the image is "
                "already hosted somewhere public, `upload_media(image_url=...)` "
                "works instead."
            ),
            "recoverable": True,
        }

    try:
        logger.info(
            "[MCP attach_chatgpt_file] workspace=%s file_id=%s mime=%s",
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
            logger.error("[MCP attach_chatgpt_file] download timed out after 120s")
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
                    "`attach_media`."
                )
            }

        duration_seconds = await _measure_video_duration(url, file.mime_type)
        media_id, media_type = await asyncio.to_thread(
            register_media_record,
            wid,
            url,
            mime_type=file.mime_type or "application/octet-stream",
            url_hint=file.file_name or None,
            duration_seconds=duration_seconds,
        )

        response: dict[str, Any] = {
            "success": True,
            "url": url,
            "mediaId": media_id,
            "type": media_type,
            "fileName": file.file_name,
        }

        if attach_to_post_id:
            post = await asyncio.to_thread(get_post_by_id, attach_to_post_id, False)
            if not post or post.get("workspaceId") != wid:
                response["attached"] = False
                response["attachError"] = (
                    f"Post {attach_to_post_id} not found in workspace {wid}. The "
                    "file is in the library; call `attach_media` with the right "
                    "post_id to finish."
                )
                return response
            try:
                await asyncio.to_thread(
                    append_media_to_post, attach_to_post_id, url, get_user_id()
                )
                response["attached"] = True
                response["postId"] = attach_to_post_id
            except Exception as e:
                logger.error("[MCP attach_chatgpt_file] attach failed: %s", e, exc_info=True)
                response["attached"] = False
                response["attachError"] = (
                    "File stored but attaching it to the post failed. Call "
                    "`attach_media` to retry."
                )

        return response
    except Exception as e:
        logger.error("[MCP attach_chatgpt_file] Error: %s", e, exc_info=True)
        return {"error": "Failed to attach the file from ChatGPT."}


_LOCAL_FILE_HINT = (
    "If the user has the file locally, use `request_upload_url` + `register_uploaded_media` instead."
)


def _mb(n: int) -> str:
    if n >= 1024 * 1024 * 1024:
        return f"{round(n / (1024 * 1024 * 1024))} GB"
    return f"{round(n / (1024 * 1024))} MB"


# Where a file past the link-fetch cap can still go. A link is fetched whole
# into the agent's memory, so that path stops at `urlFetchBytes`; the
# signed-URL upload and the web app's Media page stream straight to storage and
# take video and PDF up to `videoPdfBytes`, the same ceiling the web has.
_BIG_FILE_HINT = (
    f"Video and PDF up to {_mb(upload_size_cap_for_mime('video/mp4') or 0)} can still be "
    "added: with a shell, use `request_upload_url` + `register_uploaded_media`; "
    "otherwise ask the user to upload it on the Media page of the antwork.io web "
    "app, then attach it with `list_media` + `attach_media`."
)


def _url_upload_failure_response(failure: UrlUploadFailure) -> dict[str, Any]:
    """The `upload_media` error for a URL that did not become a file.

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


@mcp.tool(annotations=_annot("Upload media from URL", open_world=True))
@requires("media")
async def upload_media(
    image_url: str,
    mime_type: str = "image/png",
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Add a file to the workspace media library from a public HTTPS URL.

    Antwork downloads the URL server-side and stores it. Use this for
    AI-generated content or anything else already reachable over HTTP.

    For LOCAL files (the user attached a screenshot, photo, video, etc.):
    NEVER read the file and pass it through here as base64 — that bloats
    the chat transcript and is extremely slow. Use the signed-URL flow
    instead:

        1. `request_upload_url(mime_type, byte_size)` → returns `signedUrl`
           and `gcsPath`.
        2. `curl -X PUT --upload-file <local_path> -H 'Content-Type: <mime_type>' '<signedUrl>'`
        3. `register_uploaded_media(gcs_path, mime_type, byte_size)` —
           optionally with `attach_to_post_id` to attach to a draft in one
           step.

    Bytes go LLM→GCS direct via the signed URL — they never ride the
    transcript.

    Supported types:
      - Images: image/png, image/jpeg, image/gif, image/webp, image/avif
      - Videos: video/mp4, video/quicktime, video/webm
      - Documents: application/pdf (LinkedIn document posts only)

    Args:
        image_url: Public HTTPS URL of the file. Despite the name, accepts images, videos, and PDFs.
        mime_type: MIME type (e.g. "image/png", "application/pdf", "video/mp4").
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    if not image_url:
        return {"error": "image_url is required."}
    wait = url_fetch_limiter.retry_after(get_user_id())
    if wait:
        logger.warning("[MCP upload_media] rate limited user=%s", get_user_id())
        return {
            "error": (
                f"Too many URL uploads in a short time. Try again in {max(1, round(wait / 60))} "
                "minute(s), or use request_upload_url for local files."
            )
        }
    try:
        logger.info("[MCP upload_media] workspace=%s, url=%s, mime=%s", wid, image_url, mime_type)
        try:
            url = await asyncio.wait_for(
                asyncio.to_thread(fetch_and_upload_from_url, wid, image_url, prefix="upload"),
                timeout=60,
            )
            if isinstance(url, UrlUploadFailure):
                return _url_upload_failure_response(url)
        except asyncio.TimeoutError:
            # error-reporting: log-only — deliberately. No `exc_info`, so the
            # bridge in `analytics/errors.py` leaves it alone: a 60s timeout
            # fetching a user-supplied URL is a slow remote host, not a line of
            # our code anyone would change.
            logger.error("[MCP upload_media] upload timed out after 60s")
            return {"error": "Upload timed out after 60 seconds."}
        logger.info("[MCP upload_media] Uploaded to: %s", url)

        duration_seconds = await _measure_video_duration(url, mime_type)
        media_id, media_type = await asyncio.to_thread(
            register_media_record,
            wid,
            url,
            mime_type=mime_type,
            url_hint=image_url,
            duration_seconds=duration_seconds,
        )
        logger.info("[MCP upload_media] Media doc created: %s (type=%s)", media_id, media_type)
        return {"success": True, "url": url, "mediaId": media_id, "type": media_type}
    except Exception as e:
        logger.error("[MCP upload_media] Error: %s", e, exc_info=True)
        return {"error": "Failed to upload media."}


@mcp.tool(name="upload_media_inline", annotations=_annot("Upload media (iframe-internal)"))
@requires("media")
async def upload_media_inline(
    image_base64: str,
    mime_type: str = "image/png",
    workspace_id: str | None = None,
    thumbnail_base64: str | None = None,
    from_ui_bridge: bool = False,
) -> dict[str, Any]:
    """Upload file bytes directly. Prefer any other path that works.

    Primarily used by the post-card "Add media" picker, which sends bytes
    over the MCP RPC channel (postMessage → tools/call) without touching
    the LLM's transcript.

    Do NOT call this from chat when the host has a cheaper path, because a
    large base64 tool argument balloons the conversation context and is
    orders of magnitude slower:
      - `hostSupportsUiActions: true` → the post-card picker already does
        this for you; just tell the user to click Add media.
      - `hostSupportsUi: false` → you have a shell; use
        `request_upload_url` + `curl PUT` + `register_uploaded_media`,
        which streams bytes LLM→GCS direct.
      - ChatGPT (`hostSupportsUi: true`, `hostSupportsUiActions: false`)
        → for anything the user attached to the conversation, call
        `attach_chatgpt_file(file=..., attach_to_post_id=<id>)`. ChatGPT
        fills `file` in and Antwork downloads the bytes server-side, so
        they never enter the transcript and a 100 MB video costs the same
        context as a 10 KB one.

    That leaves one case for this tool from chat: bytes you already hold
    and cannot get any other way — a small image, on a host with no picker
    callback and no shell. Base64 in a tool argument is opaque to the host,
    so ChatGPT shows the user a "suspicious content: opaque payload"
    consent prompt before every call. That warning is correct: it cannot
    see what is in the string. Reaching for `attach_chatgpt_file` first is
    what keeps the user from having to answer it.

    For anything large, send the user to the web app's Media page and
    finish with `list_media` + `attach_media`.

    Args:
        image_base64: Base64-encoded file payload (no `data:` prefix).
        mime_type: MIME type (e.g. "image/png", "video/mp4").
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        thumbnail_base64: Optional first-frame preview for video uploads (raw base64). Ignored for non-video uploads.
        from_ui_bridge: Set ONLY by the post-card iframe's Add media picker
            over the postMessage RPC bridge — never by the LLM. Marks the call
            as iframe-originated so it's accepted regardless of host name.
    """
    # Two callers: the post-card Add media picker over the postMessage bridge
    # (bytes never touch the LLM transcript), and the LLM from chat.
    #
    # We can't tell those apart from the JSON-RPC alone — the host forwards
    # iframe `tools/call`s indistinguishably from LLM ones — so the iframe tags
    # its calls with `from_ui_bridge=True`. We accept on that marker (works on
    # EVERY iframe-rendering host: Claude.ai, Claude Desktop, the
    # desktop-embedded Claude Code, future hosts — no client-name allowlist to
    # drift).
    #
    # `host_supports_ui()` is the second allow, and it now carries weight
    # beyond back-compat for pre-marker iframe bundles: on a host that renders
    # panels whose buttons cannot call back (ChatGPT — see
    # `host_supports_ui_actions`), a direct call from chat is the ONLY way a
    # chat-attached file reaches the workspace. Refusing it there is what left
    # that host with no upload path at all.
    #
    # Bare LLM-from-chat calls on a no-UI host keep the refusal: those hosts
    # have a shell, so the signed-URL flow is strictly better.
    if not from_ui_bridge and not host_supports_ui():
        logger.warning(
            "[MCP upload_media_inline] refused on non-UI host (client=%r, base64_len=%d)",
            get_client_name(), len(image_base64) if image_base64 else 0,
        )
        return {
            "error": (
                "upload_media_inline is iframe-internal and cannot be called from "
                "chat. To attach a local file: call `request_upload_url(mime_type, "
                "byte_size)`, then `curl -X PUT --upload-file <path> -H 'Content-"
                "Type: <mime>' '<signedUrl>'`, then `register_uploaded_media(...)` "
                "(pass `attach_to_post_id` to attach in the same step). If there's "
                "no local file path (e.g. the user attached the image in the chat "
                "UI), call `get_post(post_id)` to render the post-card and tell the "
                "user to use its Add media button — that picker uploads + attaches "
                "in one step."
            )
        }
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    if not image_base64:
        return {"error": "image_base64 is required."}
    try:
        logger.info(
            "[MCP upload_media_inline] workspace=%s, base64_len=%d, mime=%s",
            wid, len(image_base64), mime_type,
        )
        try:
            url = await asyncio.wait_for(
                asyncio.to_thread(upload_image_to_storage, wid, image_base64, mime_type),
                timeout=60,
            )
        except asyncio.TimeoutError:
            # error-reporting: log-only — see `upload_media` above.
            logger.error("[MCP upload_media_inline] upload timed out after 60s")
            return {"error": "Upload timed out after 60 seconds."}
        except InvalidMediaPayload as e:
            # error-reporting: log-only — the caller's payload was cut off or
            # malformed ("Incorrect padding" on 2026-09-26). No line of ours
            # to change; the model needs a next step, not an $exception.
            logger.warning(
                "[MCP upload_media_inline] invalid payload (base64_len=%d, ui_bridge=%s): %s",
                len(image_base64), from_ui_bridge, e,
            )
            return {
                "error": (
                    f"{e} Nothing was uploaded. Do not retry by re-typing the "
                    "base64 — a model cannot reproduce a chat-attached file byte "
                    "for byte. Call `get_post(post_id)` to render the post card "
                    "and ask the user to use its Add media button, which uploads "
                    "and attaches the file directly."
                ),
                "code": "invalid_media_payload",
            }
        logger.info("[MCP upload_media_inline] Uploaded to: %s", url)

        duration_seconds = await _measure_video_duration(url, mime_type)
        media_id, media_type = await asyncio.to_thread(
            register_media_record,
            wid,
            url,
            mime_type=mime_type,
            thumbnail_base64=thumbnail_base64,
            duration_seconds=duration_seconds,
        )
        logger.info("[MCP upload_media_inline] Media doc created: %s (type=%s)", media_id, media_type)
        return {"success": True, "url": url, "mediaId": media_id, "type": media_type}
    except Exception as e:
        logger.error("[MCP upload_media_inline] Error: %s", e, exc_info=True)
        return {"error": "Failed to upload media."}


@mcp.tool(
    name="report_ui_error",
    annotations=_annot("Report UI error (iframe-internal)", read_only=True),
    meta=_APP_ONLY_META,
)
@requires("read")
async def report_ui_error(
    message: str,
    scope: str,
    app: str,
    stack: str | None = None,
    suppressed_since_last: int = 0,
    from_ui_bridge: bool = False,
) -> dict[str, Any]:
    """IFRAME-INTERNAL. DO NOT CALL FROM CHAT.

    Used by the MCP-App iframes to report their own failures. The iframes run
    under the host's `connect-src 'self'` CSP from an opaque origin, so they
    cannot reach PostHog, an error endpoint, or anything else directly — the
    postMessage bridge is their only egress, which is why this is a tool.

    The LLM must NEVER call this tool. It reports nothing when `from_ui_bridge`
    is unset, so a stray call cannot fabricate an issue.

    Args:
        message: The error message as the browser reported it.
        scope: Dotted call-site identifier, e.g. `post_card.attach_media`.
            This is the grouping key and the actionable field — the bundles are
            minified with no usable source maps.
        app: Which iframe reported, e.g. `post-card`.
        stack: Browser stack trace, if any. Carried as a property only.
        from_ui_bridge: Set ONLY by the iframe bridge. Never by the LLM.
    """
    # Same guard as `upload_media_inline`, for the same reason: the host
    # forwards an iframe `tools/call` indistinguishably from an LLM one, so the
    # marker is what tells them apart. Refusing without it keeps a model that
    # ignores the docstring from filing invented issues — the failure mode that
    # would make this tool worse than no tool at all.
    if not from_ui_bridge:
        return {
            "error": (
                "report_ui_error is iframe-internal and cannot be called from chat."
            )
        }

    ui_errors.report_ui_error(
        message=message,
        scope=scope,
        app=app,
        stack=stack,
        user_id=get_user_id(),
        suppressed_since_last=suppressed_since_last,
    )
    # Deliberately minimal. The iframe ignores this, and an iframe-issued tool
    # result never reaches the transcript, so there is nothing to say.
    return {"ok": True}


@mcp.tool(annotations=_annot("Request signed upload URL"))
@requires("media")
async def request_upload_url(
    mime_type: str,
    byte_size: int,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Mint a short-lived signed PUT URL for a direct upload to GCS.

    Shell hosts only: the URL is useless without a `curl` to PUT the file
    with. In the Claude apps (claude.ai, desktop, mobile) and ChatGPT this
    tool always refuses with `signed_upload_unavailable_on_this_host` and
    creates nothing, so calling it there, once or in parallel per file,
    only costs round-trips. A tool response showing `hostSupportsUi: false`
    (from `get_post(post_id)` or `get_post_context`) confirms a shell host.

    On `hostSupportsUi: true` hosts, check `hostSupportsUiActions` to see
    what to do instead:
      - `true` (the Claude apps, web and desktop): use the post-card's
        Add media button —
        `get_post(post_id)` renders the card and its picker uploads +
        auto-attaches via `update_post` in one step.
      - `false` (ChatGPT): the card's buttons cannot call back either, so
        there is no picker AND no shell. Use `upload_media_inline` for a
        chat-attached file, `upload_media` for a public URL, or send the
        user to the web app's Media page and finish with `list_media` +
        `attach_media`.

    Skipping that check and firing this tool first is a common mistake
    that wastes a round-trip and confuses the user.

    LLM-on-CLI path (hostSupportsUi=false, shell available):
    call this, then run

        curl -X PUT --upload-file <local_path> \\
             -H 'Content-Type: <mime_type>' '<signedUrl>'

    On HTTP 200, call `register_uploaded_media(gcs_path, mime_type,
    byte_size, attach_to_post_id=…)` to finalize the upload, attach it
    to a post in the same step, and surface the media in the workspace
    library. Bytes go LLM→GCS direct, never entering the chat
    transcript.

    Supported mime types:
      - Images: image/png, image/jpeg, image/gif, image/webp, image/avif (≤ 10 MB)
      - Videos: video/mp4, video/quicktime, video/webm (≤ 1 GB)
      - Documents: application/pdf (≤ 1 GB)

    Args:
        mime_type: One of the supported mime types above.
        byte_size: Exact file size in bytes. Must match the actual file —
            `register_uploaded_media` verifies the uploaded blob is this size.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    cap = upload_size_cap_for_mime(mime_type)
    if cap is None:
        return {
            "error": (
                f"Unsupported mime_type {mime_type!r}. Allowed: image/png, "
                "image/jpeg, image/gif, image/webp, image/avif, video/mp4, "
                "video/quicktime, video/webm, application/pdf."
            )
        }
    if byte_size <= 0 or byte_size > cap:
        kind = "image" if cap == 10 * 1024 * 1024 else "video/PDF"
        return {
            "error": (
                f"byte_size {byte_size} out of range for {kind} "
                f"(max {cap // (1024 * 1024)} MB)."
            )
        }

    ui = host_supports_ui()
    ui_actions = host_supports_ui_actions()

    # Refuse on any host that renders a panel, rather than hand over a URL with
    # "discard this". A host that renders panels has no shell to PUT with, and
    # the model ignored that instruction: on 2026-10-06 a Claude user's model
    # asked four times in 17 seconds for one sale's images, got four URLs, and
    # nothing ever reached the bucket. The drafts sat with no media and nothing
    # told the user. An error is harder to skip than advice beside a success.
    if ui:
        return {
            "error": "signed_upload_unavailable_on_this_host",
            "message": (
                "This host cannot upload to a signed URL (no shell), so none was "
                "created. Files attached to this chat cannot be sent to Antwork "
                "from here."
            ),
            "howToFix": (
                (
                    "Tell the user to press Add media on the post card and pick "
                    "the files from their device: call `get_post(post_id)` to show "
                    "the card if it is not on screen. It uploads and attaches in "
                    "one step. Do not call this tool again."
                )
                if ui_actions
                else (
                    "Use `attach_chatgpt_file(file=…, attach_to_post_id=…)` for a "
                    "file attached to this conversation, `upload_media(image_url=…)` "
                    "for one already on the web, or `upload_media_inline` for a "
                    "small image you hold. Failing those, the user uploads on the "
                    "Media page at antwork.io and you finish with `list_media` + "
                    "`attach_media`. Do not call this tool again."
                )
            ),
            "hostSupportsUi": ui,
            "hostSupportsUiActions": ui_actions,
        }

    result = await asyncio.to_thread(mint_signed_upload_url, wid, mime_type, byte_size)
    if result is None:
        return {
            "error": (
                "Failed to mint signed upload URL. The agent service may lack "
                "signing capability (needs roles/iam.serviceAccountTokenCreator "
                "on the Cloud Run SA). Fall back to `get_post(post_id)` + the "
                "post-card's Add media button when `hostSupportsUiActions` is "
                "true, or to `upload_media_inline` / `upload_media` when it is "
                "false but `hostSupportsUi` is true."
            ),
            "hostSupportsUi": ui,
            "hostSupportsUiActions": ui_actions,
        }
    signed_url, gcs_path, ttl_seconds = result
    logger.info("[MCP request_upload_url] workspace=%s gcs_path=%s mime=%s size=%d", wid, gcs_path, mime_type, byte_size)
    return {
        "signedUrl": signed_url,
        "gcsPath": gcs_path,
        "expiresInSeconds": ttl_seconds,
        # Only reached on a host with no panel, so the shell is the way in.
        "hostSupportsUi": ui,
        "hostSupportsUiActions": ui_actions,
        "instruction": (
            f"Run: curl -X PUT --upload-file <local_path> "
            f"-H 'Content-Type: {mime_type}' '{signed_url}'. "
            f"On HTTP 200, call register_uploaded_media(gcs_path='{gcs_path}', "
            f"mime_type='{mime_type}', byte_size={byte_size}, "
            f"attach_to_post_id=<id>) to finalize and attach in one step."
        ),
        # The PUT goes to storage.googleapis.com. A sandbox with a network
        # allowlist (Claude's code execution) refuses it until the user allows
        # that domain. Seen 2026-10-15: blocked, the model base64-encoded the
        # file into `upload_media_inline`, an iframe-only tool, which failed.
        # Saying what blocks it, and the fix, stops that improvisation.
        "ifUploadBlocked": (
            "The PUT goes to storage.googleapis.com. If it cannot connect "
            "(a sandbox network allowlist), the user can allow that domain: on "
            "claude.ai under Settings > Capabilities, then retry the same PUT "
            f"within {ttl_seconds // 60} minutes. Otherwise the user uploads the "
            "file with Add media on the post card, or on the Media page at "
            "antwork.io. Sending the file as base64 to `upload_media_inline` "
            "does not work from here."
        ),
    }


@mcp.tool(annotations=_annot("Finalize signed upload"))
@requires("media")
async def register_uploaded_media(
    gcs_path: str,
    mime_type: str,
    byte_size: int,
    workspace_id: str | None = None,
    attach_to_post_id: str | None = None,
) -> dict[str, Any]:
    """Validate a signed-PUT upload and register it in the workspace media library.

    Second half of the LLM-on-CLI upload flow. Call this AFTER a successful
    curl PUT against the URL from `request_upload_url`. Verifies the GCS
    object exists, matches the declared mime + size, attaches a download
    token, and writes the workspace media record.

    When `attach_to_post_id` is set, also adds the uploaded media to that
    post, after whatever it already has. Nothing attached is removed (unlike
    `attach_media`, which sets the whole list).
    The attachment is best-effort: if it fails (e.g. wrong workspace), the
    response returns `attached: false` with `attachError`, but the media
    record still lands so you can retry `attach_media` cleanly.

    Args:
        gcs_path: The path returned by request_upload_url (under
            workspaces/{wid}/media/). Refused if it points outside this
            workspace's prefix.
        mime_type: Same value passed to request_upload_url. Checked
            against the object's stored Content-Type.
        byte_size: Same value passed to request_upload_url. Checked
            against the object's actual byte length.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        attach_to_post_id: If set, add the new media URL to this post's
            existing media after registering.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    result = await asyncio.to_thread(
        finalize_signed_upload, wid, gcs_path, mime_type, byte_size
    )
    if result is None:
        return {
            "error": (
                "Failed to finalize upload. The object may not exist at gcs_path, "
                "its Content-Type or size may not match what you declared, or the "
                "path may be outside your workspace prefix. Re-check the curl PUT "
                "succeeded with HTTP 200 and the matching Content-Type header."
            )
        }
    download_url, actual_size = result

    duration_seconds = await _measure_video_duration(download_url, mime_type)
    media_id, media_type = await asyncio.to_thread(
        register_media_record,
        wid,
        download_url,
        mime_type=mime_type,
        url_hint=None,
        duration_seconds=duration_seconds,
    )
    logger.info(
        "[MCP register_uploaded_media] workspace=%s media_id=%s type=%s size=%d",
        wid, media_id, media_type, actual_size,
    )

    response: dict[str, Any] = {
        "success": True,
        "url": download_url,
        "mediaId": media_id,
        "type": media_type,
        "byteSize": actual_size,
    }

    if attach_to_post_id:
        post = await asyncio.to_thread(get_post_by_id, attach_to_post_id, False)
        if not post or post.get("workspaceId") != wid:
            response["attached"] = False
            response["attachError"] = (
                f"Post {attach_to_post_id} not found in workspace {wid}. "
                "Media record was created successfully; call attach_media "
                "with the correct post_id to retry."
            )
            return response
        try:
            await asyncio.to_thread(
                append_media_to_post,
                attach_to_post_id,
                download_url,
                get_user_id(),
            )
            response["attached"] = True
            response["postId"] = attach_to_post_id
        except Exception as e:
            logger.error("[MCP register_uploaded_media] attach failed: %s", e, exc_info=True)
            response["attached"] = False
            response["attachError"] = (
                f"Media uploaded but attach to post {attach_to_post_id} failed. "
                "Call attach_media to retry."
            )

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
    item = await asyncio.to_thread(
        get_media_by_id, media_id, inline_previews=_inline_previews_for_host()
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
        return {"success": True, "deletedMediaId": media_id}
    except Exception as e:
        logger.error("[MCP delete_media] Error: %s", e, exc_info=True)
        return {"error": f"Failed to delete media {media_id}."}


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
# Search & calendar tools
# ---------------------------------------------------------------------------


@mcp.tool(
    annotations=_annot("View content calendar", read_only=True),
    meta={"ui": {"resourceUri": "ui://antwork/calendar.html"}},
)
@requires("read")
async def get_calendar(
    date_from: str | None = None,
    date_to: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Lay the workspace's posts out on a week / month calendar grid.

    The grid is the answer when the user asks to see their calendar or
    their schedule laid out by day. A question about what is scheduled or
    coming up is a list question: `list_posts` with `status="scheduled"`
    and `date_from` / `date_to` returns the same posts in order.

    Returns posts grouped by date (YYYY-MM-DD), each with id, text,
    platform, status and time. On MCP Apps clients this renders the
    interactive calendar.

    Args:
        date_from: Start date (ISO 8601, e.g., "2026-03-24"). Defaults to the
            Monday of the current week, so the week shown is complete.
        date_to: End date (ISO 8601, e.g., "2026-03-31"). Defaults to 30 days
            after today when `date_from` is defaulted, else 30 days after it.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    # Fetch scheduled + published posts
    posts = await asyncio.to_thread(get_workspace_posts, wid, limit=200)

    # Determine date range. The grid opens on the current week, so a default
    # that started today left the days already gone this week reading
    # "No posts" even when something went out on them.
    if not date_from:
        today = datetime.now(timezone.utc)
        date_from = (today - timedelta(days=today.weekday())).strftime("%Y-%m-%d")
        if not date_to:
            date_to = (today + timedelta(days=30)).strftime("%Y-%m-%d")
    if not date_to:
        from_dt = datetime.fromisoformat(date_from)
        if not from_dt.tzinfo:
            from_dt = from_dt.replace(tzinfo=timezone.utc)
        date_to = (from_dt + timedelta(days=30)).strftime("%Y-%m-%d")

    # Group by date
    calendar: dict[str, list] = {}
    for post in posts:
        scheduled = post.get("scheduledFor")
        if not scheduled:
            continue
        post_date = scheduled[:10]  # YYYY-MM-DD
        if post_date < date_from or post_date > date_to:
            continue
        if post_date not in calendar:
            calendar[post_date] = []
        plat = post.get("platform") or ""
        calendar[post_date].append({
            "id": post["id"],
            "text": (post.get("text") or "")[:100],
            "platform": plat,
            "status": post.get("status", ""),
            "time": scheduled[11:16] if len(scheduled) > 11 else "",
        })

    # Sort each day's posts by time
    for day in calendar:
        calendar[day].sort(key=lambda p: p.get("time", ""))

    return await _stamp_connections(
        {
            "calendar": calendar,
            "dateRange": {"from": date_from, "to": date_to},
            "totalPosts": sum(len(v) for v in calendar.values()),
            "workspaceId": wid,
        },
        wid,
        with_avatars=True,
    )


# ---------------------------------------------------------------------------
# Workspace identity tools
# ---------------------------------------------------------------------------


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

    Only the fields passed change; everything else is left as it is.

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
        return {"success": True, "workspaceId": wid, "updatedFields": updated_fields}
    except Exception:
        logger.exception("[MCP update_workspace] failed for workspace %s", wid)
        return {"error": "Failed to update the workspace."}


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
            return await fn(*args, **kwargs)
        except Exception as exc:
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

    return wrapped


_INSTRUMENTED_TOOL_COUNT = _instrument_registered_tools(mcp)


def _inline_schema_refs(server) -> int:
    """Rewrite every advertised input schema without `$ref` / `$defs`.

    A Pydantic model parameter (`ChatGptFile` on `attach_chatgpt_file`) is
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
