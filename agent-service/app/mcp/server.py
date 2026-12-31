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
import json
import logging
import re
import shlex
import time
import uuid
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any
from urllib.parse import quote, unquote, urlparse

import httpx
from mcp import MCPError
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError, UnexpectedToolError
from mcp.types import Icon, ToolAnnotations
from pydantic import BaseModel, BeforeValidator, ValidationError, WithJsonSchema

from app import analytics
from app.analytics import errors, events, mcp_results, mcp_sdk
from app.analytics.client_surface import client_surface
from app.config import AGENT_PUBLIC_URL
from app.firestore.posts import (
    get_media_by_id,
    get_media_types_by_url,
    get_post_by_id,
    get_posts_replacing,
    get_recent_failed_posts,
    get_workspace_posts,
    only_published,
    workspace_has_posts,
    workspace_has_routine,
)
from app.firestore.social_accounts import (
    get_workspace_social_accounts,
    workspace_has_active_social_account,
)
from app.firestore.users import get_user_identity
from app.firestore.workspace import (
    get_connections_modified_at,
)
from app.mcp import (
    billing_notice,
    confirm,
    help_links,
    nextjs_client,
    platform_rules,
    publish_timing,
    recent_calls,
    skills,
    tasks,
    text_repair,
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
from app.mcp.rate_limit import url_fetch_limiter
from app.storage.firebase_storage import (
    UrlUploadFailure,
    delete_stored_media,
    ensure_firebase_token,
    is_download_url,
    probe_video_duration_seconds,
    stream_url_to_storage,
    upload_size_cap_for_mime,
)
from app.uploads.tickets import MAX_TICKET_POSTS, UPLOAD_REQUEST_TIMEOUT, UPLOAD_TICKET_TTL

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
    ordered = sorted(
        ((p, limit) for p, limit in PLATFORM_CHAR_LIMITS.items() if p in platform_rules.PUBLIC_PLATFORMS),
        key=lambda kv: (kv[1], kv[0]),
    )
    captions = platform_rules.PLATFORM_CAPTION_LIMITS
    subscribers = platform_rules.PLATFORM_SUBSCRIBER_LIMITS
    return ", ".join(
        f"{names.get(p, p)} {limit}"
        + (f" ({captions[p]} with media)" if p in captions else "")
        + (f" ({subscribers[p]} with X Premium)" if p in subscribers else "")
        for p, limit in ordered
    )

#: The statuses update_post may SET. `pending_approval` is deliberately not
#: one: only the send path writes it (`commitPost` in Next, when the workspace
#: requires approval) and only a person approving in the app moves it on.
#: list_posts filters on any status, `pending_approval` included, and does not
#: read this set.
VALID_STATUSES = {"draft", "scheduled"}

def _normalize_hashtags(hashtags: list[str] | str | None) -> list[str] | None:
    """Accept the two shapes models actually send, return the one we store.

    The schema asks for a list. On 2026-08-31 a prd `create_post` arrived with
    `hashtags='alpha,beta,gamma,delta'` and pydantic
    refused the whole call — the draft was lost over punctuation, and the tool
    had every hashtag it needed sitting in the string.

    A flattened list is split on its commas when it has any, so a YouTube
    tag like "home battery, solar power" stays two tags, not four words;
    without a comma, on whitespace.
    Leading `#` is stripped because the field is documented without it and
    both shapes turn up.

    Deliberately NOT extended to the other near-miss shapes. A `create_post`
    that sends `accountId` for `account_id` is also refused by pydantic, and
    that one stays refused: making a required field optional so a misspelling
    can reach the body would cost every correct call the schema's own
    instruction, to save a call the model reliably retries.
    """
    if hashtags is None:
        return None
    if isinstance(hashtags, str):
        raw = hashtags.split(",") if "," in hashtags else hashtags.split()
    else:
        raw = hashtags
    tags = (" ".join(tag.split()).lstrip("#").strip() for tag in raw if isinstance(tag, str))
    return [tag for tag in tags if tag]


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


WORKSPACE_NOT_FOUND_MSG = "Workspace not found or access denied."


def _workspace_not_found(workspace_id: str, workspaces: list[dict[str, Any]]) -> dict[str, Any]:
    """The refusal for a `workspace_id` that names none of the user's workspaces.

    Carries the value it could not match and the user's `workspaces`, so the
    model retries from the list instead of stopping or guessing again: ChatGPT
    read names off a screenshot and sent three tools the same wrong one (prd,
    2026-10-31). Also the answer when the app refuses a workspace the resolver
    had found, i.e. the user left it in between (#3009).
    """
    return {
        "error": WORKSPACE_NOT_FOUND_MSG,
        "hint": (
            f"No workspace of this user matches {workspace_id[:80]!r}. Retry with an id or name "
            "from `workspaces`, or leave `workspace_id` out to use the default workspace."
        ),
        "workspaces": [{"id": w["id"], "name": w["name"]} for w in workspaces],
    }


async def _resolve_wid(workspace_id: str | None) -> str | dict:
    """Resolve workspace ID. Returns the ID string or an error dict."""
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        workspaces = await get_user_workspaces()
        if not workspaces:
            return {"error": NO_WORKSPACE_YET_MSG}
        if workspace_id:
            return _workspace_not_found(workspace_id, workspaces)
        # Embed the workspace list directly in the error so the model can
        # retry without an extra list_workspaces round trip.
        return {
            "error": NO_WORKSPACE_MSG,
            "workspaces": [{"id": w["id"], "name": w["name"]} for w in workspaces],
        }
    return wid


async def _recent_failures(wid: str) -> list[dict[str, Any]]:
    """`get_recent_failed_posts`, never raising: the list is a courtesy."""
    try:
        return await asyncio.to_thread(get_recent_failed_posts, wid)
    except Exception as e:
        # error-reporting: log-only — without it the result just omits the
        # failures; list_posts(status='failed') still shows them.
        logger.warning("[MCP _recent_failures] read failed: %s", e)
        return []


async def _no_failures() -> list[dict[str, Any]]:
    return []


async def _stamp_connections(
    payload: dict,
    wid: str,
    *,
    full: bool = False,
    has_active_account: bool | None = None,
    failures: bool = True,
) -> dict[str, Any]:
    """Annotate a workspace-scoped result with the workspace's freshness stamps.

    The rule, in one place (the server instructions state it in one line):

      - EVERY workspace-scoped result carries the compact stamp:
        `connectionsModifiedAt` (bumped on connect / disconnect) and
        `activeWorkspace: {id, name, switchedAt}` (`switchedAt` bumps whenever
        the account-wide default workspace changes, from any client). Plus,
        only when they apply, `recentWorkspaceSwitch` (a switch in the last
        two minutes), `workspaceSetup` (nothing connected, so nothing can
        publish), the accounts waiting on payment, `recentFailures`
        (posts that failed to publish in the last three days), and
        `billingNotice` (the owner's renewal payment failed and the plan is
        in its grace, `billing_notice.py`).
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

    `failures=False` skips the `recentFailures` read, for a result that lists
    them itself (list_posts(attention=true)'s `failed`).
    """
    try:
        connections_ts, switch_ts, pending_payment, recent_failures, billing = await asyncio.gather(
            asyncio.to_thread(get_connections_modified_at, wid),
            get_default_workspace_switched_at(),
            # Concurrent with the stamps so it adds no latency. Never raises.
            _pending_payment_accounts(wid),
            _recent_failures(wid) if failures else _no_failures(),
            # The owner's failed renewal (billing_notice.py). Never raises.
            billing_notice.billing_notice(wid),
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

    # Posts that failed while the owner was elsewhere. The model says so once;
    # `publish_post` on one retries it. Not on a result that is itself about
    # failed posts (list_posts(status='failed') already lists them).
    if recent_failures and "recentFailures" not in payload:
        payload["recentFailures"] = recent_failures

    # The owner's card payment failed and the plan is in its grace: the model
    # says so once, with the link that fixes it without a web sign-in.
    if billing and "billingNotice" not in payload:
        payload["billingNotice"] = billing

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


# Rides on the read-only tools a new user's model calls first: a workspace with an account
# and no post has nothing else saying a first draft is the next step. Worded as facts about the workspace, not as orders to the model:
# ChatGPT flags imperative tool output as a "Suspicious Instruction".
#
# Since 2026-11-11 (#2721, decided: "right after the first connect, the AI
# drafts a first post for approval") it is the offer itself. Two rules held a first draft
# back: empty `recentPosts` sent the model to ask for samples, and video networks asked for the file before
# any caption. The hint says where a first draft starts without either, and
# `firstDraft` names the account it is for.
FIRST_DRAFT_NEXT_STEP = (
    "This workspace has no posts yet, and its connected account is ready for a "
    "first post: the usual next step is one draft for it, shown to the user to "
    "approve or change. get_post_context returns the account's recent posts as "
    "its voice; with no history, the workspace's name and website are enough to "
    "start from. create_post saves it as a draft: nothing goes out until the "
    "user approves it with schedule_post or publish_post."
)

#: Added to the first-post offer for a network that publishes only with media.
FIRST_DRAFT_MEDIA_NOTE = (
    " This network publishes only with an image or video, and the caption can "
    "come first: the file goes on afterwards with add_media, or at the draft's "
    "`mediaUrl` in the Antwork composer."
)


def _first_draft_target(payload: dict[str, Any], wid: str) -> dict[str, Any] | None:
    """The account the first-post offer is for: the one the tool answered about,
    else the first active account on the payload or in the cache."""
    account = payload.get("account")
    if isinstance(account, dict) and account.get("accountId"):
        return {
            "accountId": account["accountId"],
            "platform": account.get("platform") or "",
            "accountName": account.get("accountName") or "",
        }
    for key in ("accounts", "workspaceAccounts"):
        listed = payload.get(key)
        if isinstance(listed, list) and listed:
            break
    else:
        listed = peek_social_accounts(wid) or []
    for a in listed:
        if isinstance(a, dict) and a.get("id") and a.get("isActive", True):
            return {
                "accountId": a["id"],
                "platform": a.get("platform") or "",
                "accountName": a.get("accountName") or a.get("name") or "",
            }
    return None

# The step before the first draft. A sign-up without a social account can connect an AI client
# and never ask it anything: the model
# saw an empty account list and nothing said what comes next. Since
# 2026-11-10 (decided: "the AI walks them through it in the chat") it lays out
# the walkthrough one step at a time, ending at a first draft. Facts only, for
# the same ChatGPT reason as above.
NO_ACCOUNTS_NEXT_STEP = (
    "This workspace has no connected social account yet, so there is nothing to "
    "draft for or publish to. Connecting one goes step by step with the user: "
    "the network they post on first; that network's link from "
    "get_connection_urls, where they sign in to the platform and allow Antwork "
    "(and pick the Page or channel when it lists several); their word that it "
    "is done, after which list_social_accounts shows the account; then a first "
    "draft for it with get_post_context and create_post."
)

# The same step with the links already on the result (#3220). With
# NO_ACCOUNTS_NEXT_STEP alone the walkthrough opens on a question ("which
# network?") that costs a round trip before get_connection_urls. With the links
# on the first answer, the AI's first reply can carry them.
NO_ACCOUNTS_LINKS_NEXT_STEP = (
    "This workspace has no connected social account yet, so there is nothing to "
    "draft for or publish to. `connectionUrls` has a connect link per network, "
    "signed for this user and valid until `expiresAt`: the link for the network "
    "the user posts on (or the list, when that is not known yet) is the one step "
    "between them and a first post. On that page they sign in to the platform "
    "and allow Antwork (and pick the Page or channel when it lists several). Once "
    "they say it is done, list_social_accounts shows the account, and a first "
    "draft for it follows with get_post_context and create_post. Links past "
    "`expiresAt` come fresh from get_connection_urls."
)


async def _with_no_accounts_step(payload: dict[str, Any], wid: str) -> dict[str, Any]:
    """Set the no-accounts `nextStep`, with the connect links on the payload when they can be built.

    One call to the app's connect-link builder, paid only by a workspace with
    nothing connected. Best-effort: without the links the step names
    get_connection_urls instead. A full plan (`accountLimit`) keeps that
    tool's own answer, which puts the upgrade before any link.
    """
    payload["nextStep"] = NO_ACCOUNTS_NEXT_STEP
    try:
        answer = await asyncio.to_thread(
            nextjs_client.connect_urls, wid, actor_id=get_user_id(), client_name=get_client_name()
        )
    except Exception as e:
        # error-reporting: log-only — an advisory addition; get_connection_urls
        # builds the same links and reports its own failures.
        logger.warning("[MCP no-accounts links] build failed: %s", e)
        return payload
    urls = answer.get("urls") if isinstance(answer, dict) else None
    if not urls or isinstance(answer.get("accountLimit"), dict):
        return payload
    payload["connectionUrls"] = urls
    for key in ("copyUrls", "requirements", "expiresAt"):
        if answer.get(key):
            payload[key] = answer[key]
    payload["nextStep"] = NO_ACCOUNTS_LINKS_NEXT_STEP
    if answer.get("copyUrls"):
        payload["nextStep"] = f"{NO_ACCOUNTS_LINKS_NEXT_STEP} {CONNECT_COPY_NEXT_STEP}"
    return payload


#: Decided 2026-11-10 (#2640): Autopilot is first offered right after the
#: user's first published post.
AUTOPILOT_OFFER_NEXT_STEP = (
    "This is the workspace's first published post. After confirming it is live, offer "
    "Autopilot once, as a choice: a routine that drafts posts like this on a rhythm "
    "(e.g. \"2 posts every Monday\"), saved as drafts for the user's approval unless "
    "they say otherwise. If they want it, set it up with manage_routine(action=\"create\"); "
    "`autopilotUrl` opens it on the web. If not, drop it."
)


#: #3626: after the first published post, the same
#: post on a second network, offered before Autopilot. Behind the
#: `second-network-offer` flag, decided by Next.js (`second-network-offer.ts`).
SECOND_NETWORK_DRAFT_NEXT_STEP = (
    "This is the workspace's first published post. After confirming it is live, offer once, "
    "as a choice, to put the same post on {account} ({platform}) too: that account is connected "
    "and has not had it. If they want it, read that account's voice with "
    "get_post_context(account_id=\"{account_id}\") and save copy adapted for {platform} with "
    "create_post(account_id=\"{account_id}\"): a draft, sent only once they approve it. "
    "If not, drop it."
)
SECOND_NETWORK_CONNECT_NEXT_STEP = (
    "This is the workspace's first published post, and every connected account is on "
    "{platform}. After confirming it is live, offer once, as a choice, to put the same post "
    "on a second network they use. If they want it, get_connection_urls has the connect link "
    "for the network they name; once it is connected, draft copy adapted for that network with "
    "get_post_context and create_post: a draft, sent only once they approve it. If not, drop it."
)
AUTOPILOT_AFTER_SECOND_NETWORK_STEP = (
    "In the same message, after that offer, also offer Autopilot once, as a choice: a routine "
    "that drafts posts like this on a rhythm (e.g. \"2 posts every Monday\"), saved as drafts "
    "for the user's approval unless they say otherwise. If they want it, set it up with "
    "manage_routine(action=\"create\"); `autopilotUrl` opens it on the web. If not, drop it."
)

#: The second-network offers this pod made, by (user, workspace), so the AI
#: acting on one is counted: `second_network_offer_accepted`, surface mcp. Per
#: pod and in memory (the agent can run on several Cloud Run instances), so the
#: count is a floor; the web's clicks and the 7-day second-connect rate
#: are the measures that do not depend on it.
_SECOND_NETWORK_PENDING: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}
_SECOND_NETWORK_TTL_S = 24 * 3600
_SECOND_NETWORK_MAX = 2000


def second_network_event_props(offer: dict[str, Any], platform: str | None = None) -> dict[str, Any]:
    """`secondNetworkEventProps` (src/lib/posts/second-network-offer-shared.ts), for the agent."""
    variant = offer.get("variant")
    return {
        "offer": offer.get("kind"),
        "platform": platform if platform is not None else (offer.get("platform") if offer.get("kind") == "draft" else None),
        "published_platform": offer.get("publishedPlatform"),
        "variant": variant,
        "$feature/second-network-offer": variant,
    }


def _remember_second_network_offer(user_id: str | None, wid: str, offer: dict[str, Any]) -> None:
    if not user_id:
        return
    now = time.monotonic()
    if len(_SECOND_NETWORK_PENDING) >= _SECOND_NETWORK_MAX:
        for key, (at, _) in list(_SECOND_NETWORK_PENDING.items()):
            if now - at > _SECOND_NETWORK_TTL_S:
                _SECOND_NETWORK_PENDING.pop(key, None)
        if len(_SECOND_NETWORK_PENDING) >= _SECOND_NETWORK_MAX:
            _SECOND_NETWORK_PENDING.pop(next(iter(_SECOND_NETWORK_PENDING)), None)
    _SECOND_NETWORK_PENDING[(user_id, wid)] = (now, offer)


async def _second_network_accepted(
    wid: str, *, connect: bool = False, account_ids: list[Any] | None = None
) -> None:
    """Count the AI acting on this pod's open offer: a connect read, or a draft for its account.

    A connect offer is taken by get_connection_urls; a draft offer by
    create_post for the offered account. Once per offer. Never raises.
    """
    user_id = get_user_id()
    if not user_id or (user_id, wid) not in _SECOND_NETWORK_PENDING:
        return
    at, offer = _SECOND_NETWORK_PENDING[(user_id, wid)]
    if time.monotonic() - at > _SECOND_NETWORK_TTL_S:
        _SECOND_NETWORK_PENDING.pop((user_id, wid), None)
        return
    if offer.get("kind") == "connect":
        if not connect:
            return
        platform = None
    else:
        if offer.get("accountId") not in (account_ids or []):
            return
        platform = offer.get("platform")
    _SECOND_NETWORK_PENDING.pop((user_id, wid), None)
    try:
        await analytics.capture_async(
            user_id,
            events.SECOND_NETWORK_OFFER_ACCEPTED,
            {**second_network_event_props(offer, platform), "workspace_id": wid},
        )
    except Exception as e:
        # error-reporting: log-only — analytics for an offer; the tool's answer stands.
        logger.warning("[MCP second network offer] accepted capture failed: %s", e)


async def _second_network_step(wid: str, published_ids: list[str]) -> tuple[str, dict[str, Any]] | None:
    """The second-network `nextStep` and offer, or None (flag off, nothing to offer, a failed read)."""
    user_id = get_user_id()
    if not user_id:
        return None
    try:
        answer = await asyncio.to_thread(
            nextjs_client.second_network_offer, wid, actor_id=user_id, post_ids=published_ids
        )
    except Exception as e:
        # error-reporting: log-only — an advisory hint; the publish result is complete without it.
        logger.warning("[MCP second network offer] read failed: %s", e)
        return None
    offer = answer.get("offer") if isinstance(answer, dict) else None
    if not isinstance(offer, dict) or offer.get("kind") not in ("connect", "draft"):
        return None
    published_platform = offer.get("publishedPlatform") or "one network"
    if offer["kind"] == "draft":
        platform = offer.get("platform") or "another network"
        step = SECOND_NETWORK_DRAFT_NEXT_STEP.format(
            account=offer.get("accountName") or platform,
            platform=platform,
            account_id=offer.get("accountId") or "",
        )
        shown = {
            "kind": "draft",
            "accountId": offer.get("accountId"),
            "platform": platform,
            "accountName": offer.get("accountName") or None,
        }
    else:
        step = SECOND_NETWORK_CONNECT_NEXT_STEP.format(platform=published_platform)
        shown = {"kind": "connect", "publishedPlatform": offer.get("publishedPlatform")}
    _remember_second_network_offer(user_id, wid, offer)
    return step, shown


async def _with_first_publish_offers(
    payload: dict[str, Any], wid: str, published_ids: list[str]
) -> dict[str, Any]:
    """Add the first-publish offers to a publish result: a second network, then Autopilot.

    Only when `published_ids` are the workspace's first published posts. The
    second network (#3626) is Next.js's call, behind its flag; Autopilot
    (#2640) needs no routine yet. Both in one `nextStep`, second network
    first. Skips routine runs, errors, and a payload that already carries a
    `nextStep`. Best-effort: a failed read ships the payload without them.
    """
    if (
        not published_ids
        or not isinstance(payload, dict)
        or payload.get("error")
        or "nextStep" in payload
        or nextjs_client.routine_scope.get() is not None
    ):
        return payload
    try:
        if not await asyncio.to_thread(only_published, wid, published_ids):
            return payload
        autopilot = not await asyncio.to_thread(workspace_has_routine, wid)
    except Exception as e:
        # error-reporting: log-only — an advisory hint; the publish result is complete without it.
        logger.warning("[MCP first-publish offers] read failed: %s", e)
        return payload
    second = await _second_network_step(wid, published_ids)
    if not second and not autopilot:
        return payload
    from app.config import NEXTJS_PUBLIC_URL

    steps: list[str] = []
    if second:
        steps.append(second[0])
        payload["secondNetworkOffer"] = second[1]
    if autopilot:
        steps.append(AUTOPILOT_AFTER_SECOND_NETWORK_STEP if second else AUTOPILOT_OFFER_NEXT_STEP)
        payload["autopilotUrl"] = f"{NEXTJS_PUBLIC_URL.rstrip('/')}/workspace/{wid}/routines"
    payload["nextStep"] = " ".join(steps)
    return payload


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
        return await _with_no_accounts_step(payload, wid)

    try:
        if await asyncio.to_thread(workspace_has_posts, wid):
            return payload
        if has_active_account is None and not await asyncio.to_thread(
            workspace_has_active_social_account, wid
        ):
            return await _with_no_accounts_step(payload, wid)
    except Exception as e:
        # error-reporting: log-only — an advisory hint. The tool's own answer
        # is complete without it.
        logger.warning("[MCP first-draft hint] read failed: %s", e)
        return payload

    target = _first_draft_target(payload, wid)
    payload["nextStep"] = FIRST_DRAFT_NEXT_STEP
    if target:
        payload["firstDraft"] = target
        if platform_rules.media_first_notice(target["platform"]):
            payload["nextStep"] = FIRST_DRAFT_NEXT_STEP + FIRST_DRAFT_MEDIA_NOTE
    return payload


#: Names agents use for a platform that is not its key, each naming exactly one.
#: "twitter" is X's old name, which agents still send (prd, 2026-11-04).
_PLATFORM_ALIASES = {
    "twitter": "x",
    "x_twitter": "x",
    "twitter_x": "x",
    "ig": "instagram",
    "insta": "instagram",
    "fb": "facebook",
    "yt": "youtube",
    "tik_tok": "tiktok",
    "linked_in": "linkedin",
    "google_business_profile": "google_business",
    "googlebusiness": "google_business",
    "gbp": "google_business",
    "gmb": "google_business",
    "google_my_business": "google_business",
}


def _norm_platform(platform: str | None) -> str | None:
    """Platform keys are lowercase; agents sometimes send the display name ("TikTok").

    Spaces and hyphens read as underscores ("Google Business" is
    google_business), and the unambiguous aliases above map to their key. An
    unknown name passes through, for the caller's refusal to name it.
    """
    if not isinstance(platform, str):
        return platform
    key = re.sub(r"[\s\-/()]+", "_", platform.strip().lower()).strip("_")
    return _PLATFORM_ALIASES.get(key, key)


def _validate_platforms(platforms: list[str] | None) -> str | None:
    if not platforms:
        return None
    invalid = set(platforms) - VALID_PLATFORMS
    if invalid:
        return f"Invalid platforms: {invalid}. Valid: {sorted(platform_rules.PUBLIC_PLATFORMS)}"
    return None


def _billing_url(
    ref: str = "mcp_quota",
    wid: str | None = None,
    plan: str | None = None,
    reason: str | None = None,
) -> str:
    """Where to send a user whose plan has run out: the Plan & billing settings.

    With the workspace the call acted on, its Settings open on the billing
    section (`/workspace/<wid>/settings?section=billing`), with `plan` (a
    public id: `pro`, `business`, ...) highlighted there and `reason` (an
    `UpgradeReason` in billing-link.ts) saying why. Without one it is
    `/billing`, which redirects to the user's current workspace. The same
    link Next.js's `billingUrl` builds (lib/billing/limit-reply.ts). Built
    from NEXTJS_PUBLIC_URL rather than hardcoded, so dev refusals point at dev.
    """
    from urllib.parse import quote, urlencode

    from app.config import NEXTJS_PUBLIC_URL

    base = NEXTJS_PUBLIC_URL.rstrip("/")
    query: dict[str, str] = {}
    if wid:
        query["section"] = "billing"
        path = f"/workspace/{quote(wid, safe='')}/settings"
    else:
        path = "/billing"
    if plan:
        query["plan"] = plan
    if reason:
        query["reason"] = reason
    query["ref"] = ref
    return f"{base}{path}?{urlencode(query)}"


def _analytics_refusal_payload(payload: dict[str, Any], wid: str | None = None) -> dict[str, Any]:
    """A refusal from the analytics routes, with the upgrade link when it is the plan.

    Free on the plans has no analytics. Next.js owns the plans and answers
    `analytics_requires_upgrade` (`ownerHasAnalytics`, the workspace owner's
    plan); the link is added here because it is built from this service's
    public URL. Any other refusal passes through as it is.
    """
    if payload.get("error") == "analytics_requires_upgrade":
        # Next.js sends `upgradeUrl` and `userMessage` itself; this covers an
        # older deploy that did not.
        return {"upgradeUrl": _billing_url("mcp_analytics", wid, "pro", "analytics"), **payload}
    return payload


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
    return _build_connections_url(wid)


def _build_connections_url(wid: str) -> str:
    """The workspace's Connections page, behind the user's normal sign-in."""
    from app.config import NEXTJS_PUBLIC_URL

    return f"{NEXTJS_PUBLIC_URL.rstrip('/')}/workspace/{wid}/connections"


def _build_choose_active_url(wid: str) -> str:
    """Connections with the picker open (`?choose=active`), where the workspace owner chooses which accounts stay active."""
    from app.config import NEXTJS_PUBLIC_URL

    return f"{NEXTJS_PUBLIC_URL.rstrip('/')}/workspace/{wid}/connections?choose=active"


PAUSED_ACCOUNTS_ADVICE = (
    "These accounts are paused because the owner's plan includes fewer accounts "
    "than are connected. They stay connected but cannot publish. The workspace "
    "owner chooses which accounts stay active at chooseActiveUrl (no disconnect "
    "needed), or upgrades. There is no tool for it."
)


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


# ---------------------------------------------------------------------------
# MCP Server instance
# ---------------------------------------------------------------------------

# Mirrors `version` in server.json (the MCP registry entry).
_SERVER_VERSION = "1.0.4"

_skill_extensions = skills.extensions()
# A publish still going out after the wait answers a task (app/mcp/tasks.py).
# Late-bound: the helpers are defined further down this module.
_task_extensions = tasks.extensions(
    settle=lambda answer, pending: _settle_publish_task(answer, pending),
    convert=lambda tool, answer: _tool_result_json(tool, answer),
    user_id=lambda: get_user_id(),
)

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
    # repeat them at ~4.3k tokens. Stated as facts, never as orders to call a
    # tool: ChatGPT flags imperative tool text as a "Suspicious Instruction",
    # and a description says what its tool does, not which calls to make
    # ("call this first").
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
        "yet; get_connection_urls returns the connect links.\n"
        "- `recentFailures` (posts that failed to publish in the last three "
        "days, each with its `advice`) and `billingNotice` (the owner's card "
        "payment failed) reach the user once. "
        "publish_post retries one unless it is `autoRetrying`. "
        "list_posts(attention=true) answers what needs the user in one call.\n\n"
        "Drafting:\n"
        "- get_post_context returns the target account's voice (`account_ids` "
        "for several): its `recentPosts` show sentence length, hooks, emoji "
        "and hashtag habits, and its `performance.topPosts` rank what Antwork "
        "measured performing best on that platform. "
        "Voice is per account, never reused across accounts. Empty "
        "`recentPosts` means no history, and sample posts or a tone come from "
        "the user. `account_id` is always an account id, never a platform "
        "name; with several accounts on a platform the user picks.\n"
        "- create_post saves one draft for one account (`variants` for "
        "alternatives on the same account, only when the user asks for "
        "options); `posts` saves one idea on several accounts, each entry "
        "with that account's own copy. Drafts only: a draft result "
        "says `scheduled: false`, and only a successful schedule_post "
        "schedules it (`scheduled_for` on a draft only proposes a time). "
        "Several posts start from angles the user agreed.\n"
        "- schedule_post and publish_post send a post, and are for a post the "
        "user has approved. Both take one `post_id` or `post_ids` (every "
        "version of a post goes in one call, which waits once). publish_post "
        "on a failed post retries it. What happens to a new draft is the user's "
        "choice: publish now, schedule (e.g. at a time "
        "the account's `topPosts` went out), or keep as a draft; their pick is "
        "the approval for that call. Where the workspace requires approval, a "
        "send answers `status: \"pending_approval\"`: it is not sent until a "
        "person approves it in Antwork, and no tool approves it.\n"
        "- update_post changes a post later, several fields in one call.\n\n"

        "Platform rules (refused at publish, flagged at draft):\n"
        f"- Character limits are hard: {_char_limit_sentence()}. "
        "`overLimit: true` means the text cannot publish until trimmed.\n"
        "- YouTube needs a video; Instagram, Pinterest and TikTok an image or "
        "video. A draft without it carries `mediaRequired`, and dispatch "
        "refuses with `media_required` until media is attached, so these "
        "posts start from the user's file (add_media takes it from the chat, "
        "a URL or an upload), and a series of them with nothing "
        "attached cannot go out. With no file in reach, one draft still "
        "saves, and its `mediaUrl` is where the user adds the file later.\n"
        "- X: a link only when the user gave one. X link posts are limited "
        "by plan; `x_link_requires_paid`, `x_link_credits_needed` and "
        "`x_fair_use_reached` name the limit a post met, and `xUsage` "
        "(get_post_context) holds the counts.\n"
        "- TikTok settings are the user's, per post, never the assistant's: they answer "
        "each choice in `settingsRequired.tiktokChoices` (no defaults), with "
        "its declaration, while reviewing the draft with the post and creator "
        "in view; `tiktok_settings` with `userConsented: true` carries their "
        "answers. With `lastUsed`, one question covers it: their usual "
        "settings? A yes is `{\"useLast\": true, \"userConsented\": true}`.\n"
        "- A pin goes to a board (`pinterest_board_id`), a Slack post to a "
        "channel (`slack_channel`, else the last one used), from `boards` / "
        "`slackChannels` in get_post_context.\n\n"
        "Links: every post result carries `editUrl` (the draft in the "
        "web composer), `mediaUrl` (same, media picker open) and "
        "`settingsUrl` (platform settings open); a new draft also carries "
        "`publishUrl` and `scheduleUrl` (the composer with that choice made, "
        "awaiting the user's click). The copy plus the link that fits "
        "the user's choice is all they need to see.\n\n"
        "Media: add_media stores one file and attaches it to every post in "
        "`attach_to_post_ids`. attach_media sets a post's exact media list.\n\n"
        "Comments: get_post(include_comments=True) reads a published post's "
        "latest comments live from the network. reply_to_comment posts in "
        "public at once, as that account, so it is for a reply whose exact "
        "text the user approved, written in the account's voice (its "
        "`recentPosts` in get_post_context).\n\n"
        "Analytics: get_performance returns per-post rows, per-day and follower "
        "series to chart, and `findings` already computed from them. "
        "With `refresh=true` the numbers are re-read from the networks.\n\n"
        "Autopilot: a recurring rhythm the user sets up is a routine "
        "(manage_routine), whose `schedule` and `publish` modes send posts "
        "with no per-post approval; update_post's repeat / evergreen re-send "
        "an existing post.\n\n"
        "Plan limits: a `userMessage` means the plan does not allow "
        "the call; not an error, and a retry gives the "
        "same answer. An `offer` there or in `account.billing.activeOffer` is "
        "a yearly discount with its `checkoutUrl`, relevant at a limit or "
        "when the user asks about plans."
    ),
    # Antwork's workflow skills (app/mcp/skills.py), only for 2026-07-28
    # clients that speak the skills extension; nothing changes for the rest.
    extensions=[*_skill_extensions, *_task_extensions],
    # The confirmation form's round-trip (app/mcp/confirm.py) may come back to
    # another instance, so every instance seals `requestState` with one key.
    request_state_security=confirm.request_state_security(),
)
skills.install(mcp, _skill_extensions)
mcp.middleware.append(confirm.round_middleware)
if _task_extensions:
    mcp.middleware.append(tasks.call_middleware)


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


# ---------------------------------------------------------------------------
# Workspace discovery
# ---------------------------------------------------------------------------


async def _workspace_list_reads(user_id: str) -> tuple[list[dict], str | None, dict[str, Any]]:
    """`list_workspaces`' three reads (workspaces, default, account), through Next.js in one call."""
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

    `account.billing.billingUrl` is the page where the plan is changed or
    cancelled. `foundingOffer` (or a time-limited `blackFridayOffer` / `holidayOffer` / `launchOffer`) is a
    discount (`percentOff` off the first year of a yearly plan) that ends at
    `endsAt`; `activeOffer` is that same discount for the Pro plan, with the
    first-year price and a yearly `checkoutUrl`; `unlimitedPostsUntil` is the
    date after which Free allows `postsPerMonthAfter` posts a month. A
    `comped` account is free and has nothing to change. `account.trialNotice`
    appears in a trial's last days and the week after: `state` (`ending` or
    `ended`), the `plan` tried, `endsAt`, and `free`, what the Free plan
    keeps; its `offers` are the trial-end offers the user can still take
    (`firstMonthOff` with a monthly `checkoutUrl`, `firstYearOff` with a
    yearly one, `reviewBonus` with the
    testimonial page the user writes in), and `offers.advice` is the sentence
    that offers them.
    """
    user_id = get_user_id()
    try:
        workspaces, default_wid, account = await _workspace_list_reads(user_id)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP list_workspaces] route failed: %s", e)
        return {"error": "Failed to list workspaces."}
    except Exception:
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

    # Written by the app (`setDefaultWorkspace`), the one writer of the field.
    if workspace_id is None or (isinstance(workspace_id, str) and not workspace_id.strip()):
        try:
            await asyncio.to_thread(nextjs_client.set_default_workspace, user_id, None)
        except nextjs_client.InternalServerError as e:
            # error-reporting: log-only — the route reported its own failure.
            logger.error("[MCP set_default_workspace clear] route failed: %s", e)
            return {"error": "Couldn't clear default workspace. Please try again."}
        except Exception:
            logger.exception("[MCP set_default_workspace clear] write failed")
            return {"error": "Couldn't clear default workspace. Please try again."}
        return {"success": True, "cleared": True}

    # `_resolve_wid`'s refusal carries the user's `workspaces`, so a wrong
    # name is retried from the list, not guessed again.
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    try:
        answer = await asyncio.to_thread(nextjs_client.set_default_workspace, user_id, wid)
    except nextjs_client.InternalRefusal:
        # error-reporting: log-only — the user left the workspace since it was resolved.
        return _workspace_not_found(workspace_id, await get_user_workspaces())
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP set_default_workspace] route failed: %s", e)
        return {"error": "Couldn't save default workspace. Please try again."}
    except Exception:
        logger.exception("[MCP set_default_workspace] write failed")
        return {"error": "Couldn't save default workspace. Please try again."}

    # The full stamp: a switch is when the model needs the new workspace's
    # accounts and the workspace list. Its `switchedAt` is the stamp the route
    # just bumped.
    return await _stamp_connections(
        {"success": True, "workspaceId": wid, "name": answer.get("name", "")}, wid, full=True
    )


@mcp.tool(annotations=_annot("Create workspace"))
@requires("write")
async def create_workspace(
    name: str,
) -> dict[str, Any]:
    """Create a new workspace owned by the authenticated user.

    For a separate brand, client or project space:
    each workspace has its own connected social accounts,
    posts, and media library. Subsequent tool calls can target the new
    workspace by passing `workspace_id` (its returned ID or its name).

    Args:
        name: Workspace name (required, 1–60 characters).
    """
    user_id = get_user_id()

    # Checked and created by the app: `createWorkspaceForUser`, the function
    # behind the web's "Create workspace" and `POST /api/v1/workspaces`, owns
    # the write and the signup gate, and its route the name rules. No plan caps
    # workspaces (`PLAN_LIMITS`), so the allowance pre-check that stood here,
    # and could never refuse, is gone. Refusals come back coded and are worded
    # here for the model.
    try:
        result = await asyncio.to_thread(
            lambda: nextjs_client.create_workspace(user_id, name=name if isinstance(name, str) else "")
        )
        workspace_id = result["workspaceId"]
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a product refusal, worded for the model.
        return _create_workspace_refusal(refusal.payload)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP create_workspace] route failed: %s", e)
        return {"error": "Failed to create workspace. Please try again."}
    except Exception:
        logger.exception("[MCP create_workspace] failed")
        return {"error": "Failed to create workspace. Please try again."}

    # Invalidate the per-request workspace cache so subsequent tool calls
    # in this same MCP session see the new workspace immediately.
    from app.mcp.context import _workspaces_cache
    _workspaces_cache.set(None)

    return {
        "success": True,
        "workspaceId": workspace_id,
        "name": result.get("name", ""),
    }


def _create_workspace_refusal(payload: dict[str, Any]) -> dict[str, Any]:
    """The internal workspace route's coded refusal, as create_workspace words it."""
    code = payload.get("error")
    if code == "name_required":
        return {"error": "Workspace name is required."}
    if code == "workspace_name_too_long":
        return {"error": "Workspace name must be 60 characters or fewer."}
    if code == "workspace_limit":
        # The plan's workspace limit: Next.js words it (`userMessage`,
        # `upgradeUrl`), and the model relays it rather than retrying.
        return payload
    if code == "account_under_review":
        return {
            "error": "account_under_review",
            "message": payload.get("message")
            or "This account is being reviewed and cannot create a workspace yet.",
        }
    return {"error": "Failed to create workspace. Please try again."}


# ---------------------------------------------------------------------------
# Read-only tools
# ---------------------------------------------------------------------------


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
        # error-reporting: log-only — refusal tier; the model retries with a date or without the cursor.
        if refusal.payload.get("error") == "invalid_cursor":
            return dict(refusal.payload)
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
    # A row still going out reads `publishing` with its check time, as get_post does (#3258).
    marked = [p for p in answer["posts"] if isinstance(p, dict) and publish_timing.mark_publishing(p, with_next_step=False)]
    if marked and "nextStep" not in answer:
        wait = max(p["checkAfterSeconds"] for p in marked)
        answer["nextStep"] = (
            "Posts with status `publishing` are going out and finish on their own. Do not call publish_post "
            f"again, and do not poll: check once with get_post after about {wait} seconds (checkAfterSeconds). "
            f"{publish_timing.NOT_STUCK}"
        )
    payload = await _stamp_connections(answer, wid)
    # An empty workspace's first list_posts gets the connect links too; the
    # stamp already paid for knowing it is empty, so others pay nothing.
    if "workspaceSetup" in payload and not payload.get("posts") and "nextStep" not in payload:
        return await _with_no_accounts_step(payload, wid)
    return payload


#: Rows per bucket in list_posts(attention=true); `attentionCounts` has the totals.
ATTENTION_PER_BUCKET = 5


async def _attention_via_next(wid: str) -> dict[str, Any]:
    """list_posts(attention=true): `agentAttention` behind the list-posts route.

    The heartbeat check agents ran as a list_posts per status and a get_post
    per row (2026-11). Rows are compact and carry no
    media, so nothing is signed; `failed` is `recentFailures` with account and
    text, so the stamp skips its own copy.
    """
    try:
        answer = await asyncio.to_thread(
            nextjs_client.list_posts, wid, actor_id=get_user_id(), limit=ATTENTION_PER_BUCKET, attention=True
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a refused read (not a member), relayed.
        return {"error": refusal.payload.get("message") or "Failed to list posts."}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP list_posts attention] route failed: %s", e)
        return {"error": "Failed to list posts."}
    except Exception:
        logger.exception("[MCP list_posts attention] failed for workspace %s", wid)
        return {"error": "Failed to list posts."}
    return await _stamp_connections(answer, wid, failures=False)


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
    recurring: bool = False,
    attention: bool = False,
    cursor: str | None = None,
) -> dict[str, Any]:
    """List the workspace's posts, optionally filtered, or laid out by day.

    Near-duplicates of a new draft are already in create_post's
    `similarRecent`. Recent published history on one network is
    `status="published", platform="x"`. The count against
    the daily cap and X's plan allowance are already in get_post_context
    (`account.dailyPostCap`, `xUsage`). Pages run newest scheduled time first; each is
    sorted scheduled (soonest first), then draft, published, failed. `hasMore`
    means more posts: `nextCursor` as `cursor` reads the next page.
    get_post returns one in full. A draft whose
    `approval.state` is `changes_requested` carries the reviewer's `note`. `group_by_day=true` is the
    calendar view: `calendar` maps each date (YYYY-MM-DD) to that day's posts
    by time (a draft only with a proposed time), `calendarUrl` is the calendar page, and the range defaults to the
    Monday of this week through 30 days ahead.

    Args:
        status: "draft", "scheduled", "published", "failed", "pending_approval" (waiting for a person to approve), "waiting_in_app" (a TikTok post in the user's TikTok app for them to post there; not published), or "idea" (saved ideas with no account yet, oldest first; create_post(idea_id=…) writes drafts from one).
        query: Keyword matched against post text, case-insensitive.
        platform: e.g. "linkedin", "x".
        campaign_id: Only the versions of one post (its `campaignId` from create_post with `posts`).
        date_from: Scheduled on or after this date (ISO 8601, e.g. "2026-03-01").
        date_to: Scheduled on or before this date (ISO 8601).
        limit: Max posts to return (default 50, max 50). Ignored by group_by_day.
        group_by_day: Group the posts by date instead of listing them.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        recurring: Instead, the repeating and evergreen posts (set with update_post's repeat / evergreen): rule, next time, posts made, last skip.
        attention: Instead, what needs the user, in one call: `failed` (last three days, with `advice`), `willFail` (scheduled on an account that needs reconnecting), `xTooLong` (scheduled X posts over 280 on an account X holds to 280, which fail unless trimmed or split), `firstCommentSkipped` (scheduled posts that go out without their first comment unless the account is reconnected first, with `reconnectUrl`), `pendingApproval`, `drafts` (`stale`, `mediaRequired`) and `upcoming`, five each, with `attentionCounts`.
        cursor: `nextCursor` from the previous page, with the same filters.
    """
    # `search_posts` (2026-10-03) and `get_calendar` (2026-10-16) folded in
    # here: each was this tool plus a filter or a grouping, and a second
    # description in every session's tool list.
    platform = _norm_platform(platform)
    paged_off = [n for n, v in (("group_by_day", group_by_day), ("recurring", recurring),
                                ("attention", attention), ("campaign_id", campaign_id)) if v]
    if cursor and paged_off:
        return {
            "error": "invalid_arguments",
            "message": f"cursor pages the plain list; {', '.join(paged_off)} answers in one page. Drop cursor.",
        }
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    if recurring:
        try:
            answer = await asyncio.to_thread(nextjs_client.recurrence, wid, actor_id=get_user_id(), op="list")
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — a refused read (not a member), relayed with its code.
            return dict(refusal.payload)
        return {"recurrences": answer.get("recurrences", [])}
    if attention:
        return await _attention_via_next(wid)
    if status == "idea":
        try:
            answer = await asyncio.to_thread(nextjs_client.ideas, wid, actor_id=get_user_id(), op="list")
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — a refused read (not a member), relayed with its code.
            return dict(refusal.payload)
        ideas = answer.get("ideas", [])
        return {"ideas": ideas[: min(max(1, limit), 50)], "totalCount": len(ideas), "ideasUrl": _ideas_url(wid)}
    clamped_limit = min(max(1, limit), 50)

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
        cursor=cursor or None,
    )


@mcp.tool(annotations=_annot("List connected social accounts", read_only=True))
@requires("read")
async def list_social_accounts(workspace_id: str | None = None) -> dict[str, Any]:
    """The workspace's connected social accounts: the ids `account_id` takes.

    One entry per active connection: id, platform, name, handle, token health
    and a `reauthUrl` that refreshes its OAuth token. `platformHold` (with
    `advice`) means the platform is holding a working connection, e.g. an
    Instagram checkpoint: its posts fail until the owner acts in the
    platform's app, and reconnecting does not help. Accounts waiting on
    payment are listed apart in `pendingPaymentAccounts`; accounts paused
    above the plan's account limit in `pausedAccounts`, with the
    `chooseActiveUrl` where the owner picks which stay active. Connecting a
    new account is get_connection_urls. No tool disconnects or replaces one:
    the user disconnects it at `connectionsUrl` (this workspace's accounts in
    the web app), and its scheduled posts go back to drafts (text, media and
    time kept). Replacing one (e.g. the wrong Facebook Page) is the user
    connecting the new one, then disconnecting the old one at
    `connectionsUrl`. No network lets an app change an
    account's profile (bio, name, photo, headline): the user edits it in the
    platform's own app.

    `followers` is the latest daily count (`count`, `asOf`) and its net
    `change` since `changeSince` over the last 30 days; a null `count` comes
    with a `state`/`reason` (e.g. awaiting_permission), never a 0.
    `connectAttempts`: the last day's latest connect per platform (`outcome`, `reason`, `nextStep`).

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    from app.mcp.connect_token import mint_connect_token

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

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
    # From the daily snapshots; no platform is called for them.
    followers: dict[str, Any] = answer.get("followers") or {}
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

    for acct in accounts:
        if acct.get("id") in followers:
            acct["followers"] = followers[acct["id"]]

    result: dict[str, Any] = {
        "accounts": accounts,
        "totalCount": len(accounts),
        "workspaceId": wid,
        # Where the owner disconnects or replaces an account; no tool does (#3218).
        "connectionsUrl": _build_connections_url(wid),
    }
    if answer.get("connectAttempts"):
        result["connectAttempts"] = answer["connectAttempts"]
    if answer.get("pausedAccounts"):
        # Paused above the owner's plan limit: connected, not publishing, so
        # absent from `accounts`. The owner swaps them on Connections.
        result["pausedAccounts"] = answer["pausedAccounts"]
        result["chooseActiveUrl"] = _build_choose_active_url(wid)
        result["pausedAdvice"] = PAUSED_ACCOUNTS_ADVICE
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
    "changes until they finish, and if they gave up there is nothing to find. "
    "The links expire 15 minutes after they are made (`expiresAt`): if the "
    "user comes back later, call get_connection_urls again for fresh ones. "
    "`connectAttempts` (here and in list_social_accounts) says how each "
    "platform's latest attempt ended and what fixes it."
)

#: Added when the answer carries `copyUrls`: in ChatGPT on a phone a tapped
#: link sometimes does nothing.
CONNECT_COPY_NEXT_STEP = (
    "If tapping a link does nothing, give the user that platform's `copyUrls` "
    "entry to copy into their phone's browser (Safari or Chrome)."
)


@mcp.tool(annotations=_annot("Get social-account connection URLs", read_only=True))
@requires("read")
async def get_connection_urls(workspace_id: str | None = None) -> dict[str, Any]:
    """Get the links the user opens to connect or reconnect social accounts.

    Returns one connect URL per platform. This call connects nothing: an
    account is connected when the user opens its link and signs in to that
    network in their browser, which gives Antwork access to post to it. For
    connecting a new account, reconnecting a stale one, or seeing the connect
    options; list_social_accounts reads what is already connected.
    Disconnecting is not a tool: the user does it at `connectionsUrl`, so
    replacing an account is connecting the new one here and disconnecting the
    old one there.

    `requirements` is what each platform's account has to be before its link
    works (Facebook: a Page the user administers; Instagram: a Professional
    account). The platform refuses an account without it on its own screen,
    and nothing comes back to Antwork.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    # Built by the app (`buildConnectLinks`), the builder the REST API's
    # connect-urls answers from: the links, signed for this user, the platforms
    # held from new connects, and the account requirements.
    try:
        answer = await asyncio.to_thread(
            nextjs_client.connect_urls, wid, actor_id=get_user_id(), client_name=get_client_name()
        )
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP get_connection_urls] route failed: %s", e)
        return {"error": "Failed to build connection URLs."}
    except Exception:
        logger.exception("[MCP get_connection_urls] failed for workspace %s", wid)
        return {"error": "Failed to build connection URLs."}

    # The active accounts ride along, so the stamp below reads none.
    accounts = await asyncio.to_thread(_signed_avatars, answer.get("accounts") or [])
    cache_social_accounts(wid, accounts)

    result: dict[str, Any] = {
        "connectionUrls": answer.get("urls") or {},
        "alreadyConnected": answer.get("alreadyConnected") or [],
        "notConnected": answer.get("notConnected") or [],
        "comingSoon": answer.get("comingSoon") or {},
        "requirements": answer.get("requirements") or {},
        "expiresAt": answer.get("expiresAt"),
        "workspaceId": wid,
        # Where the user disconnects the old account after connecting its
        # replacement; no tool disconnects (#3245).
        "connectionsUrl": _build_connections_url(wid),
        "nextStep": CONNECT_WAIT_NEXT_STEP,
    }
    if answer.get("copyUrls"):
        result["copyUrls"] = answer["copyUrls"]
        result["nextStep"] = f"{CONNECT_WAIT_NEXT_STEP} {CONNECT_COPY_NEXT_STEP}"
    # The owner's plan is full: a new account is refused before the platform's
    # sign-in, so the upgrade or the swap comes before any link (#2698).
    if isinstance(answer.get("accountLimit"), dict):
        result["accountLimit"] = answer["accountLimit"]
        result["nextStep"] = answer["accountLimit"].get("nextStep") or result["nextStep"]
    # How the last day's attempts ended, so a second link is not handed out blind.
    if answer.get("connectAttempts"):
        result["connectAttempts"] = answer["connectAttempts"]
    await _second_network_accepted(wid, connect=True)
    return await _stamp_connections(result, wid)


# `source` is advertised as its three values, so a model picks one instead of
# inventing "platform" or "connected". The argument stays a plain string: a
# value outside the list still reaches the tool, which reads it as an omitted
# one, rather than a pydantic `literal_error` dump. Omitted (None), it follows
# the call's `handle` or `query` (`_resolve_source`).
_SourceArg = Annotated[
    str | None,
    WithJsonSchema({"type": "string", "enum": ["own", "search", "account"]}),
]


@mcp.tool(annotations=_annot("Fetch recent posts from social platforms", read_only=True, open_world=True))
@requires("read")
async def fetch_platform_posts(
    platform: str | None = None,
    account_id: str | None = None,
    max_posts: int | None = None,
    workspace_id: str | None = None,
    source: _SourceArg = None,
    query: str | None = None,
    handle: str | None = None,
    since_days: int | None = None,
    limit: int | None = None,
    cursor: str | None = None,
) -> dict[str, Any]:
    """Posts read straight from a platform, with metrics and permalinks: the account's own, or other people's public posts.

    Three reads, each with its own arguments:
    - the connected accounts' own posts: no `source`, no `query`, no `handle`
      (`account_id` or `platform` picks the accounts; the user's own handle is
      never needed);
    - `source="search"` with `query`;
    - `source="account"` with `handle`, another creator's public posts.
    With `source` omitted, a `handle` alone reads as `source="account"` and a
    `query` alone as `source="search"` (the answer's `note` says so). Any
    other `source` value reads as an omitted one, also said in `note`. A
    `handle` and `query` together, either with `source="own"`, and a `cursor`
    other than an entry's `nextCursor` as given are refused with
    `invalid_arguments`.

    `source="own"` (default): the connected accounts' own posts, Antwork's or
    not, one entry per account in `accounts`, so two LinkedIn accounts come
    back side by side. It includes posts made on the platform directly, which
    get_performance (Antwork-published posts only) does not; near-duplicates
    of a new draft are in create_post's `similarRecent`. LinkedIn personal profiles cannot be read this way (LinkedIn
    closed that API): they come back `unsupported: true` with a reason.
    Antwork-published posts on them still have metrics in get_performance
    and get_post.
    An account that could not be read has `fetchError` (`reason`,
    `message`): its empty `posts` means the read failed, not that the
    account has no posts. X answers carrying `cachedAt`
    come from a read kept up to a week (X bills per post read). A post's
    `mediaUrls` (Instagram, Facebook, Threads, Pinterest, Mastodon, Bluesky
    images) are the files themselves, which add_media(url=...) takes to
    repost one; they expire.
    `previewUrl` is a small JPEG of the post (a video's cover, else its first
    image) on api.antwork.io, for 24 hours: it shows what was posted, e.g.
    when a photo or video is reused. Instagram, Facebook, Threads,
    YouTube, TikTok, Pinterest and Bluesky; never X, LinkedIn or Mastodon.
    `durationSeconds` is a video's length: YouTube, TikTok and Mastodon.
    Instagram and TikTok page back through older posts: an entry with
    `nextCursor` has more, and `cursor` set to it reads that account's next
    page. Other networks return their newest posts only, with no cursor.
    A YouTube video scheduled in Studio comes back `scheduled: true` with
    `scheduledFor` (when YouTube publishes it) and `publishedAt` null: it is
    not live yet, and scheduling the same video again would duplicate it.
    `postCount` counts published posts only;
    `scheduledCount` the scheduled ones.
    A post's `id` with its `accountId` is what get_post(post_id=id,
    account_id=...) reads comments by and reply_to_comment(account_id=...)
    answers them by, except on TikTok, Pinterest, Google Business Profile,
    Slack, Discord, Telegram and LinkedIn personal profiles, which never
    share comments.

    `source="search"` (`query`) or `"account"` (`handle`): public posts by
    anyone on `platform`, read with a connected account's sign-in and sorted
    by `outlierScore`, how many times its usual a post did (1 is typical;
    `scoreBasis` says against what: engagement per follower across the
    results, or a creator against their own median). Each post has `text`,
    `url`, `author`, `format`, `metrics` and `traits` (length bucket, first
    line, hashtag count, link, question). X, YouTube, Bluesky and Mastodon,
    plus Instagram creators only (`source="account"`, public Business or
    Creator accounts, read with a Unified Login account; an Instagram Login one
    answers `instagram_reconnect_for_discovery` with the reconnect link). Any
    other platform, or an Instagram search, answers `unsupported` with the way
    around it.
    Paid plans; X searches have a weekly limit. A read is reused for a day.

    For studying what went viral: the outliers show the 2 or 3 patterns
    they share (hook, format, length, angle), which matter more than their
    topics. These posts are other people's work: a variation on the user's
    own business borrows the structure, never the source's wording, and a
    quote names its creator.

    Args:
        platform: One platform, e.g. "linkedin". Omitted = every connected one (own only; required otherwise).
        account_id: One connected account; with search/account, whose sign-in makes the read.
        max_posts: Own posts per account (1-25, default 10); with search/account, the same as `limit`.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        source: "own" (the connected accounts' own posts; what an omitted source reads when there is no query or handle), "search" (with query) or "account" (with handle).
        query: Keywords or a #hashtag, at most 200 characters; goes with source="search", which an omitted source becomes (own posts take none).
        handle: A creator's handle (on Mastodon user@server); goes with source="account", which an omitted source becomes (own posts take none).
        since_days: How far back with search/account, 1-30 (default 7 for search, 30 for account; X search reaches 7). A value outside 1-30 is read as the nearer end, said in `note`.
        limit: Posts returned with search/account (1-25, default 10); with own, the same as `max_posts`.
        cursor: An entry's `nextCursor`, unchanged, for that account's next older page (own only; it names the account). None on a newest-posts read.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    platform = _norm_platform(platform)
    if platform:
        err = _validate_platforms([platform])
        if err:
            return {"error": err}

    # An omitted `source` follows the one term sent: models kept sending a
    # handle or a query alone and repeating the same call after the refusal
    # that named the missing `source` (#362).
    notes: list[str] = []
    # A network's name as `source` picks that network when nothing else does.
    named = _norm_platform(source)
    if platform is None and account_id is None and named in VALID_PLATFORMS:
        platform = named
    source, inferred = _resolve_source(source, query, handle)
    if inferred:
        notes.append(inferred)

    # `max_posts` and `limit` are one count under two names: each source takes
    # the other's (Cursor sent `max_posts` with a search, 2026-11).
    count = max_posts if source == "own" else limit
    if count is None:
        count = limit if source == "own" else max_posts
    count = 10 if count is None else count
    # Own posts come newest first and have no window: a `since_days` on them
    # is ignored, said in `note`, rather than refused (Cursor checking that
    # today's posts went live, 7 calls, 2026-11).
    if source == "own" and since_days is not None and query is None and handle is None:
        since_days = None
        notes.append("since_days applies to search/account; own posts come newest first, max_posts per account.")
    # A window outside 1-30 reads as its nearer end, said in `note` (#362).
    if source in ("search", "account") and since_days is not None and not 1 <= since_days <= 30:
        clamped = min(max(1, since_days), 30)
        notes.append(f"since_days is 1-30; read as {clamped}, not {since_days}.")
        since_days = clamped
    note = " ".join(notes) or None

    invalid = _discovery_args_error(source, platform, query, handle, since_days)
    if not invalid and cursor is not None and source != "own":
        invalid = 'cursor goes with source="own".'
    if invalid:
        return {"error": "invalid_arguments", "message": invalid}
    if source != "own":
        found = await _discover_platform_posts(
            wid,
            platform=platform or "",
            source=source,
            query=query,
            handle=handle,
            account_id=account_id,
            since_days=since_days,
            limit=min(max(1, count), 25),
        )
        return {**found, "note": note} if note else found

    max_posts = min(max(1, count), 25)

    # Selected, read and merged by the app (`fetchWorkspacePlatformPosts`):
    # one entry per account, each read by the `fetchPlatformPosts` the REST
    # API uses, LinkedIn personal profiles marked `unsupported`, accounts whose
    # token cannot publish left unasked.
    # A `cursor` names its account: the app reads that one account's next page.
    body = {"platform": platform, "accountId": account_id, "maxPosts": max_posts, "cursor": cursor or None}
    try:
        answer = await asyncio.to_thread(
            nextjs_client.platform_posts,
            wid,
            actor_id=get_user_id(),
            **{k: v for k, v in body.items() if v is not None},
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — nothing connected matches, or a cursor no read returned; the model is told which.
        if refusal.payload.get("error") == "invalid_cursor":
            return {"error": "invalid_arguments", "message": refusal.payload.get("message")}
        if refusal.payload.get("connectedPlatforms") is not None:
            # A platform with no account: get_post_context's `no_connected_account`,
            # what is connected and the connect link, so "not connected" never reads
            # as "not supported".
            return refusal.payload
        return {"error": refusal.payload.get("message") or "No social accounts connected."}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP fetch_platform_posts] route failed: %s", e)
        return {"error": "Failed to fetch platform posts."}
    except Exception:
        logger.exception("[MCP fetch_platform_posts] failed for workspace %s", wid)
        return {"error": "Failed to fetch platform posts."}

    # The active accounts ride along, so the stamp below reads none.
    cache_social_accounts(wid, await asyncio.to_thread(_signed_avatars, answer.get("activeAccounts") or []))
    payload = await _stamp_connections(
        {
            "accounts": answer.get("accounts") or [],
            "totalPosts": answer.get("totalPosts", 0),
            "workspaceId": wid,
            **({"note": note} if note else {}),
        },
        wid,
    )
    return await _with_first_draft_hint(payload, wid)


_DISCOVERY_SOURCES = ("own", "search", "account")
_DISCOVERY_TERM_MAX = 200


def _resolve_source(source: str | None, query: str | None, handle: str | None) -> tuple[str, str | None]:
    """The `source` a call reads, and the note when it was inferred.

    One of the three values is kept, whatever its case or quoting. Omitted, it
    is "account" with a handle alone, "search" with a query alone and "own"
    otherwise; a handle and a query together stay "own", whose refusal names
    the two reads. Any other value reads as omitted: refused, models repeated
    the same call (#424). Its note names the value and the other reads, so own
    posts are never taken for the "trending" ones asked for.
    """
    sent = (source or "").strip().strip("\"'`").strip()
    if sent.lower() in _DISCOVERY_SOURCES:
        return sent.lower(), None
    if handle is not None and query is None:
        read, why = "account", "a handle with no source"
    elif query is not None and handle is None:
        read, why = "search", "a query with no source"
    else:
        read, why = "own", ""
    if sent:
        note = f'source "{sent[:40]}" is not "own", "search" or "account"; read as source="{read}"'
        if read == "own":
            note += (
                ", the connected accounts' own posts. Other people's posts are"
                ' source="search" with query, or source="account" with handle'
            )
        return read, f"{note}."
    return read, f'read as source="{read}" ({why}).' if why else None


def _discovery_args_error(
    source: str,
    platform: str | None,
    query: str | None,
    handle: str | None,
    since_days: int | None,
) -> str | None:
    """Why a `fetch_platform_posts` call's discovery arguments cannot run, or None."""
    if source == "own":
        if query is None and handle is None:
            return 'since_days goes with source="search" or "account".' if since_days is not None else None
        return _own_source_retry(platform, query, handle, since_days)
    if not platform:
        return f'platform is required with source="{source}" (x, youtube, bluesky, mastodon or instagram).'
    term, name = (query, "query") if source == "search" else (handle, "handle")
    if not (term or "").strip():
        return f'{name} is required with source="{source}".'
    if len(term or "") > _DISCOVERY_TERM_MAX:
        return f"{name} is at most {_DISCOVERY_TERM_MAX} characters."
    return None


def _own_source_retry(platform: str | None, query: str | None, handle: str | None, since_days: int | None) -> str:
    """The one retry for a `handle` or `query` sent without `source`, named for what was sent.

    `source` defaults to "own", which takes neither: assistants sent a handle or
    a query alone, and one then switched `source` and dropped the handle
    (3 calls, 2026-11), so the refusal says which source and what to keep.
    """
    if query is not None and handle is not None:
        return (
            'query and handle are two reads: one call with source="search" and query, '
            'another with source="account" and handle. Own posts (the default source) take neither.'
        )
    name, source = ("handle", "account") if handle is not None else ("query", "search")
    keep = [name] + (["since_days"] if since_days is not None else [])
    retry = f'add source="{source}" and keep {" and ".join(keep)}'
    if not platform:
        retry += ", plus platform (x, youtube, bluesky, mastodon or instagram)"
    return f"{name} needs source=\"{source}\" in the same call: {retry}. Own posts (the default source) take no {name}."


async def _discover_platform_posts(wid: str, **selection: Any) -> dict[str, Any]:
    """Other people's posts, read and ranked by Next.js (`discoverPlatformPosts`)."""
    body = {
        "platform": selection["platform"],
        "source": selection["source"],
        "query": selection.get("query"),
        "handle": selection.get("handle"),
        "accountId": selection.get("account_id"),
        "sinceDays": selection.get("since_days"),
        "limit": selection["limit"],
    }
    try:
        answer = await asyncio.to_thread(
            nextjs_client.platform_discovery,
            wid,
            actor_id=get_user_id(),
            **{k: v for k, v in body.items() if v is not None},
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a plan, budget or network refusal; the model relays it.
        payload = {k: v for k, v in refusal.payload.items() if v is not None}
        if payload.get("error") == "discovery_requires_upgrade":
            return {"upgradeUrl": _billing_url("mcp_discovery", wid, "pro", "discovery"), **payload}
        return payload
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP fetch_platform_posts] discovery route failed: %s", e)
        return {"error": "Failed to search platform posts."}
    except Exception:
        logger.exception("[MCP fetch_platform_posts] discovery failed for workspace %s", wid)
        return {"error": "Failed to search platform posts."}
    return await _stamp_connections({**answer, "workspaceId": wid}, wid)


def _enter_routine(routine_id: str | None) -> None:
    """Set (or clear) the routine this tool call runs for; `nextjs_client` carries it to Next.js.

    Set at the entry of every tool that takes `routine_id`, to a value or to
    None, so a scope can never outlive the call that set it.
    """
    if isinstance(routine_id, str) and routine_id.strip():
        nextjs_client.routine_scope.set(
            {"routineId": routine_id.strip(), "client": client_surface(get_client_name())}
        )
    else:
        nextjs_client.routine_scope.set(None)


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
        # No platform named and nothing connected: the refusal comes with every
        # network's link, as a named platform's comes with its `connectUrl`.
        if result.get("code") == "no_connected_account" and not result.get("connectUrl"):
            return await _with_no_accounts_step(result, wid)
        return result
    # Free on the plans caps posts a month; Next.js sends `postQuota` only then.
    if isinstance(result.get("postQuota"), dict):
        result["postQuota"]["upgradeUrl"] = _billing_url("mcp_quota", wid, "pro", "post_limit")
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
    routine_id: str | None = None,
) -> dict[str, Any]:
    """The drafting bundle for one account, or several: workspace, account, and the account's recent posts.

    Also where the posting limits are, so there is no need to count posts: the daily cap
    and today's count are `account.dailyPostCap` (`limit`, `publishedLast24h`,
    `scheduledNext24h`, `remaining`; a rolling 24 hours, not the calendar day;
    on each `accounts` entry with several),
    and X's plan allowance this billing cycle is `xUsage`. The account's recent
    published history is list_posts(platform=..., status="published").

    - `workspace`: name, website, logoUrl (the brand logo, for visuals), brandVersion, timezone,
      preferredTimes, tagOutboundLinks.
    - `account`: id, name, handle, token health, `postsLeftToday` and
      `nextFreeAt` (room left and the earliest time a post fits: no need to
      count recent posts; they hold the owner's own per-account limit when
      lower, `limitSource: "owner"`), `dailyPostCap` (posts per
      rolling 24h on the owner's plan, scheduled ones included), with
      posting slots its `queue` (slots, taken, how many more posts fit in
      the next 7 days, `nextFree`), for Pinterest its `boards`, for Slack
      its `slackChannels` and `defaultSlackChannel`, for Instagram
      `recentTags` (handles it tagged) and, when reading other creators
      needs a reconnect first, `creatorReads` (`note`, `reauthUrl`).
    - `xUsage` (X accounts only): this billing cycle's X posts against the
      X posts the plan includes, link posts against those included, and the
      owner's prepaid `postCredits` and `linkCredits`. `warning` (with its
      `message`) is set from 80% of the included X posts; past them each X
      post uses one X post credit, a link post one X link credit. schedule_post
      and publish_post carry the same `xUsage` when it has a warning.
    - `recentPosts`: up to 15 of the account's published posts with their
      metrics. They are the account's voice. Empty means no history.
    - `performance`: what performed, from Antwork's measured metrics over 90
      days: `topPosts` (posts published through Antwork, best first by
      `rankedBy`, the signal that platform's ranking rewards, each with its
      `score`; `rankedByMeans` is the formula, e.g. shares per person
      reached on Instagram, weighted replies and reposts per impression on
      X, watch time on YouTube; a rate leaves out posts seen by under 30% of
      the account's median) and `followers` (count, change). What the top
      posts share (topic, hook, format) is what has worked for this account.
      Absent when nothing is measured yet, and never ranked on Telegram,
      Discord, Slack or Google Business Profile.

    Args:
        platform: "linkedin", "x", "facebook", "instagram", "threads",
            "tiktok", "youtube", "pinterest", "bluesky", "discord", "mastodon",
            "telegram", "google_business" or "slack". Implied by `account_id`.
            With neither, the error lists the connected platforms and accounts.
        account_ids: Several accounts at once (one post per account): an `accounts`
            list, each with its own recent posts (fewer per account).
            Overrides `platform` / `account_id`.
        account_id: One account. Needed when the platform has several:
            otherwise `error: "account_ambiguous"` lists them.
        workspace_id: Workspace ID or name. Optional if user has only one
            workspace.
        routine_id: Opens a run of an Autopilot routine the user saved in Antwork
            (a scheduled task's prompt names it). Adds `routine`: the user's
            brief, mode, post limit, what is already queued and the run's
            `instructions`. With no account named, reads the routine's accounts.
    """
    _enter_routine(routine_id)
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    if account_ids:
        return await _post_context_via_next(wid, single_platform=None, accountIds=list(account_ids))
    platform = _norm_platform(platform)
    if platform is not None:
        err = _validate_platforms([platform])
        if err:
            return {"error": err}
    return await _post_context_via_next(
        wid, single_platform=platform, platform=platform, accountId=account_id
    )


@mcp.tool(annotations=_annot("Get performance summary", read_only=True))
@requires("read")
async def get_performance(
    days: int | None = None,
    platform: str | None = None,
    account_id: str | None = None,
    post_id: str | None = None,
    limit: int = 30,
    workspace_id: str | None = None,
    format: str | None = None,
    campaign_id: str | None = None,
    refresh: bool = False,
) -> dict[str, Any]:
    """How published posts are doing: one table per post, the per-day and follower tables, and `findings`.

    `rows`: one per post Antwork published in the last `days` (posts made on
    the platform directly: fetch_platform_posts), with likes, comments,
    shares, impressions, reach, saves, clicks, bookmarks, linkClicks,
    profileVisits, follows, watchTimeSeconds, quotes (X quote posts, also in
    shares), avgWatchTimeSeconds and `totalEngagement`
    (likes+comments+shares), plus `platformTotals`.
    `impressions` counts a different thing per platform, named by
    `reachBasis`, so different bases never add or compare; `reach` never adds.
    A null is a metric not measured or not reported, never a zero.
    `coverage` says what the numbers count (only posts published through
    Antwork, the window, posts not measured yet per platform, and per account
    `notThroughAntwork` when a stored read shows posts made elsewhere): it
    is why these totals can differ from the platform's or from `daily`.
    `daily`: growth as columns for a chart: `dates` and
    `series[platform][metric]`, an array aligned with `dates`; `interval` is
    "day" up to 31 days and "week" past that (`dates` are then Mondays, the
    first and last weeks partial). `reachBasis` per platform, `notes` for
    days read degraded, and `changeTotals`, the window's growth summed (not
    lifetime). A total across platforms adds them, except impressions of
    different bases and reach. `followers`: the same `dates` and per account
    a `followers` array (weekly: the week's last count). In both a null is a
    period not measured (a gap in a chart), never a zero; a metric or platform with
    no measurement is left out. In post rows a missing field was not
    measured, and `text` is the first 100 characters (`textTruncated`;
    get_post has it all). `format="rows"` gives the long daily tables
    instead (one row per date and platform or account) and full rows.

    `findings`, computed from those numbers, in the workspace `timezone`:
    `comparison` (each platform against the previous window of equal length),
    `ranking` (top and bottom posts by engagement rate and the traits the top
    ones share, or `enoughData: false`), `bestWindows` (from the account's
    own posts, else labelled fallbacks), `followers` (change over the
    window), `postAgainToday` (the last and next 24 hours against the
    account's usual count and daily cap), `growth` (the posts that brought
    followers where the platform reports follows per post; `growth.days` on
    every platform: the stretches between follower counts that grew most, the
    posts in them, and growth with posts vs without, with its `basis`),
    `networkWins` (posts with a version per network: which network did best
    how often, and the median ratio over the runner-up) and
    `digest`: the window as a report, with `lines` ready to
    show. A weekly or monthly report is `days=7` or `days=30` and its
    `digest`.

    With `post_id`, that one post's per-day history instead (cumulative* and
    daily* columns); without `days`, its whole history. A post with versions
    on other networks adds `versions`: each version's numbers ranked, the
    `winner` and its `ratio` over the runner-up (`campaign_id` gives `versions` alone).

    `format="table"` answers only flat rows for a sheet or dashboard: per post
    (postId, account, platform, publishedAt, url, likes, comments, shares,
    impressions, reach, saves, clicks) and per account (followers, change).

    Args:
        days: The window, ending today (1-365, default 30).
        platform: Restrict to one platform.
        account_id: Restrict to one connected account.
        post_id: One post's history instead of the workspace's.
        campaign_id: One post's versions compared (the `campaignId` on its rows).
        limit: Max post rows (default 30, max 50).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        format: Omitted or "series": the answer above. "rows": the same with
            `daily`, `followers` and post rows as long tables. "table": the
            compact rows above, nothing else.
        refresh: True re-reads the accounts in view from their networks
            before answering, for someone who asks for the newest numbers.
            Each account then rests 15 minutes (LinkedIn an hour) and X is
            never re-read; `refresh` in the answer lists each account's
            `outcome` (refreshed, resting, not_refreshable, needs_reconnect,
            no_posts) and `availableAt`. Not with `post_id` or `campaign_id`.
    """
    if format is not None and format not in ("series", "rows", "table"):
        return {"error": "invalid_arguments", "message": 'format must be "series", "rows", "table" or omitted.'}
    if format and post_id:
        return {
            "error": "invalid_arguments",
            "message": f'format="{format}" is the workspace report; drop post_id, or drop format for one post\'s history.',
        }
    # `get_engagement_history` folded in here on 2026-10-30: agents called both,
    # plus fetch_platform_posts, to answer one question, and built the
    # comparisons themselves.
    if format and campaign_id:
        return {"error": "invalid_arguments", "message": "campaign_id compares one post's versions; drop format."}
    if post_id:
        return await _post_engagement_history(post_id, days, workspace_id)
    if campaign_id:
        return await _version_comparison(campaign_id, workspace_id)
    if days is None:
        days = 30
    platform = _norm_platform(platform)
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    try:
        table = await asyncio.to_thread(
            lambda: nextjs_client.performance_table(
                wid,
                actor_id=get_user_id(),
                days=min(max(1, days), 365),
                limit=min(max(1, limit), 50),
                platform=platform,
                account_id=account_id,
                **({"refresh": True} if refresh else {}),
                # Dashboards and sheets (2026-11): the compact rows, no report.
                # Otherwise the report, as columns unless the long tables are
                # asked for: they ran past one tool result (#2871, 2026-11-13).
                **({"sheet": True} if format == "table" else {"report": True, "series": format != "rows"}),
            )
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A machine-coded refusal from
        # the internal route is a product outcome, not a defect; the payload is
        # the answer. Re-emit it so the model reports the real reason.
        return _analytics_refusal_payload(refusal.payload, wid)
    if table.pop("empty", False):
        payload = await _stamp_connections(table, wid)
        return await _with_first_draft_hint(payload, wid)
    return await _stamp_connections(table, wid)


@mcp.tool(annotations=_annot("Get post by ID", read_only=True, open_world=True))
@requires("read")
async def get_post(
    post_id: str | None = None,
    workspace_id: str | None = None,
    include_comments: bool = False,
    post_ids: list[str] | None = None,
    account_id: str | None = None,
) -> dict[str, Any]:
    """One post in full: text, account, status, schedule, media, links, and for a published post its lifetime metrics.

    With `account_id`, `post_id` is instead one of that account's own posts
    on its network, published through Antwork or not: the `id`
    fetch_platform_posts gave it, or its permalink. The answer is its
    comments only, as include_comments gives them (`platformPostId`,
    `comments`, `commentReply`). It must be one of the account's 25 newest
    posts (100 on Instagram and TikTok); any other, another person's
    included, answers `not_own_post`. It reads one post per call: with
    `post_ids`, `account_id` is not used and the read is of Antwork posts.

    A published post (15 minutes or older) whose numbers are more than 15
    minutes old (LinkedIn: an hour) is read from its network before
    answering; an X post only when nothing has read it yet.
    `metricCells` holds each metric (likes, comments, shares, impressions,
    reach, saves, clicks, bookmarks, linkClicks, profileVisits, follows,
    watchTimeSeconds, quotes) with whether it was measured (a 0 the platform
    reported vs a field it does not report). The text is current
    even if the user edited it in the web composer (`editUrl`; `mediaUrl`
    and `settingsUrl` open its media picker and platform settings).
    `mediaUrls` are library files: create_post(media_urls=...) reuses them
    to repost on another account. A published post's `previewUrl` is a
    small JPEG of its first file (a frame of a video) on api.antwork.io, for
    24 hours, and `durationSeconds` that video's length. Per-day history is get_performance(post_id=...).
    `approval` (approval workspaces): state, `decidedBy`, `decidedAt`, and
    `requestedFor` while pending. A draft with state `changes_requested` was
    sent back: its `note` is the change the reviewer asked for, and
    schedule_post sends the changed draft for approval again.
    `post_ids` reads up to 25 posts in one call: `posts` has one entry per id,
    each this shape or that id's error; with include_comments, up to 5.
    Status `publishing`: on its way out, not stuck; its outcome is known after `checkAfterSeconds`.

    Args:
        post_id: The post ID.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        include_comments: Published posts only: add `comments`, the latest 20
            read live from the network (newest first, replies one level
            deep, each with the `id` reply_to_comment takes), and
            `commentReply` (whether this network takes replies). TikTok,
            Pinterest, Google Business Profile, Slack, Discord, Telegram and
            LinkedIn personal profiles never share comments: every post there
            answers `commentsUnavailable`, whichever post is asked for;
            `commentsNote` says the list misses older replies
            (X: 7 days).
        post_ids: Several Antwork posts to read at once, instead of post_id.
            Any account is fine: account_id plays no part here.
        account_id: Only for the comments on one of this connected account's
            own network posts, given as post_id; one post_id per call. It does
            not pick the account of Antwork posts. Without it the read is of
            Antwork posts, by post_id or post_ids.
    """
    if account_id and post_ids is None:
        if not post_id:
            return {"error": "invalid_arguments", "message": "account_id reads the comments on one of the account's own network posts: its post_id (the id fetch_platform_posts gave it, or its link) is required."}
        return await _account_post_comments(account_id, post_id, workspace_id)
    if post_ids is not None:
        # AIs reading Antwork posts by post_ids added account_id as if it chose
        # the account, and a refusal saying so did not stop the retries (#3447,
        # #371): the read goes ahead without it, and the answer says so.
        ignored = (
            {"note": "account_id was not used: post_ids reads Antwork posts. account_id is only for the comments on one of the account's own network posts, one post_id per call."}
            if account_id else {}
        )
        # Agents checked a queue or verified approved drafts one get_post per post: one call
        # reads them.
        ids = _dispatch_ids(post_ids, post_id)
        if not include_comments:
            return {**await _get_posts_via_next(ids, workspace_id), **ignored}
        # Daily "anything to answer?" routines opened recent posts one get_post
        # at a time. Each comment read is a
        # live network call, so the batch is small.
        if len(ids) > _COMMENTS_MAX_POSTS:
            return {**_too_many_posts(ids, _COMMENTS_MAX_POSTS, "post_ids", ids=True, note="That bound is for include_comments; without it, one call reads 25."), **ignored}
        batch = await _get_posts_via_next(ids, workspace_id)
        rows = [r for r in batch.get("posts") or [] if "error" not in r and r.get("status") == "published"]
        reads = await asyncio.gather(*(_post_comments(r.get("id"), workspace_id) for r in rows))
        for row, read in zip(rows, reads):
            row.update(read)
        return {**batch, **ignored}
    if not post_id:
        return {"error": "invalid_arguments", "message": "post_id or post_ids is required."}
    post = await _get_post_via_next(post_id, workspace_id)
    if include_comments and "error" not in post and post.get("status") == "published":
        post.update(await _post_comments(post.get("id") or post_id, workspace_id))
    return post


#: Comments `get_post(include_comments=True)` adds: the web panel's first page.
_COMMENTS_LIMIT = 20
#: Posts `get_post(post_ids=..., include_comments=True)` reads comments for: one live read each.
_COMMENTS_MAX_POSTS = 5


def _too_many_posts(
    items: list[Any], limit: int, field: str, *, ids: bool = False, note: str = ""
) -> dict[str, Any]:
    """The `too_many_posts` refusal, with the exact split the AI sends instead.

    `limit` and `sent` are the numbers; `split` is the sizes of the calls
    to make (40 at 25 → [25, 15]). With `ids`, `batches` holds the ids
    themselves, one list per call, so the retry needs no counting. The
    message spells out the ranges ("entries 1-25, then 26-40").
    """
    sent = len(items)
    chunks = [items[i:i + limit] for i in range(0, sent, limit)]
    ranges = [
        f"{i * limit + 1}" if len(c) == 1 else f"{i * limit + 1}-{i * limit + len(c)}"
        for i, c in enumerate(chunks)
    ]
    message = (
        f"{sent} sent in `{field}`; one call takes at most {limit}. "
        f"Send {len(chunks)} calls instead, {field} {', then '.join(ranges)}."
    )
    out: dict[str, Any] = {
        "error": "too_many_posts",
        "message": f"{message} {note}".strip(),
        "limit": limit,
        "sent": sent,
        "split": [len(c) for c in chunks],
    }
    if ids:
        out["batches"] = chunks
    return out


async def _account_post_comments(account_id: str, post_id: str, workspace_id: str | None) -> dict[str, Any]:
    """get_post(account_id=...): the comments on an account's own post on its network (#3367).

    No Antwork post to show, so the answer is the comments alone, and a
    refusal (`not_own_post`, `comments_unsupported`, ...) is the answer itself.
    """
    read = await _post_comments(post_id, workspace_id, account_id=account_id)
    if "commentsUnavailable" in read:
        return read["commentsUnavailable"]
    return {
        "accountId": read.pop("accountId", None) or account_id,
        "platformPostId": read.pop("platformPostId", None) or post_id,
        "platform": read.pop("platform", None),
        **read,
    }


async def _post_comments(post_id: str, workspace_id: str | None, *, account_id: str | None = None) -> dict[str, Any]:
    """`comments` and `commentReply` for get_post, or `commentsUnavailable` with the refusal.

    With `account_id`, `post_id` is that account's own post on its network,
    and the read's `accountId`, `platformPostId` and `platform` ride along.
    """
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        return {"commentsUnavailable": dict(_NOT_FOUND)}
    try:
        read = await asyncio.to_thread(
            nextjs_client.post_comments,
            wid,
            actor_id=get_user_id(),
            post_id=post_id,
            limit=_COMMENTS_LIMIT,
            **({"account_id": account_id} if account_id else {}),
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — the network or the account says no
        # (`comments_unsupported`, `reconnect_for_comments`, ...); the code is the answer.
        return {"commentsUnavailable": await _relayed_refusal(refusal.payload, post_id, wid)}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP get_post comments] route failed: %s", e)
        return {"commentsUnavailable": {"error": "comments_failed", "message": "Failed to read the comments."}}
    except Exception:
        logger.exception("[MCP get_post comments] failed for post %s", post_id)
        return {"commentsUnavailable": {"error": "comments_failed", "message": "Failed to read the comments."}}
    out: dict[str, Any] = {"comments": read.get("comments") or [], "commentReply": read.get("reply") or {}}
    if account_id:
        out.update({k: read[k] for k in ("accountId", "platformPostId", "platform") if read.get(k)})
    if (read.get("moderation") or {}).get("allowed"):
        # Hide / unhide through reply_to_comment(hide=...); each comment's `canHide` says which.
        out["commentModeration"] = {"allowed": True}
    if read.get("nextCursor"):
        out["moreComments"] = True
    if read.get("olderThanSearchWindow"):
        # X searches 7 days back: earlier replies are missing, not absent.
        out["commentsNote"] = read.get("note") or "Replies older than 7 days are not in this list."
    return out


# A post id the tools cannot find. `hint` says what a post id is, because the
# usual miss is a campaign id or the platform's own post id passed as one. A
# network's own id reads with account_id since #3367 (prd 2026-11-25: an AI
# passed a TikTok id from fetch_platform_posts without it, #3388).
#: The hint's last sentence: where an account's own post on its network is
#: read. get_performance names `_NETWORK_POST_NUMBERS` instead (#3667).
_NETWORK_POST_COMMENTS = (
    "For an account's own post on its network (an id from fetch_platform_posts, "
    "or its link), call get_post with account_id and that id: it returns the "
    "post's comments."
)

#: get_performance(post_id=) reads only posts made in Antwork; a network's own
#: id reaches it from fetch_platform_posts (prd 2026-11-30: an Instagram id
#: with account_id got a bare "Post not found.", #3667).
_NETWORK_POST_NUMBERS = (
    "For an account's own post on its network (an id from fetch_platform_posts, "
    "or its link), its numbers are on that post in fetch_platform_posts with "
    "account_id: get_performance(post_id=...) reads posts made in Antwork, by "
    "the id list_posts gives."
)

#: A miss is often a post that never was an Antwork post: one made or
#: scheduled in the network's own app (#384). The lead says so, and names
#: where such a post is read and how a new Antwork post is made.
_NOT_FOUND_LEAD = (
    "No post with this id is in this workspace. Deleted or never existed "
    "here: a deleted unpublished post leaves no record. A post id comes from "
    "create_post or list_posts, which lists the posts made in Antwork; a "
    "campaignId is not one. A post made or scheduled directly on a network "
    "(in its own app or site) is not an Antwork post, and Antwork does not "
    "edit, reschedule or delete it: fetch_platform_posts reads an account's "
    "own posts on its network, and create_post makes a new Antwork post."
)

_NOT_FOUND: dict[str, Any] = {
    "error": "Post not found.",
    "hint": f"{_NOT_FOUND_LEAD} {_NETWORK_POST_COMMENTS}",
}


#: An Antwork post id is a Firestore auto id: 20 letters and digits.
_POST_ID_LENGTH = 20

#: What a post id cut short looks like: letters and digits, at least one
#: letter (a network's own ids are mostly all digits), shorter than a post id.
_SHORTENED_POST_ID = re.compile(r"(?=[0-9]*[A-Za-z])[A-Za-z0-9]{7,%d}" % (_POST_ID_LENGTH - 1))


def _shortened_post_id(post_id: str, network_step: str | None = None) -> dict[str, Any] | None:
    """The not-found answer for an id that looks like the start of a post id.

    AI clients shorten ids they show the user to 8 characters and then pass
    the short form back (#3423), so "deleted or never existed" was wrong. The answer
    says nothing about whether such a post exists, only what the id looks like.
    """
    if not isinstance(post_id, str) or not _SHORTENED_POST_ID.fullmatch(post_id):
        return None
    return {
        "error": _NOT_FOUND["error"],
        "hint": (
            f"'{post_id}' is {len(post_id)} characters and an Antwork post id is "
            f"{_POST_ID_LENGTH}: it looks shortened, not deleted. Pass the full id, "
            "as create_post or list_posts returned it. "
            + (
                network_step
                or "For an account's own post on its network (an id from "
                "fetch_platform_posts), call get_post with account_id and that id."
            )
        ),
        "nextStep": "Call list_posts and use the post's full id.",
    }


async def _plain_not_found(post_id: str | None = None, network_step: str | None = None) -> dict[str, Any]:
    """`_NOT_FOUND`, naming the Antwork account this session is signed in as.

    An AI reconnected under a second account keeps the post ids it made under
    the first, and "deleted or never existed" sends it nowhere (prd
    2026-11-17: a user hit the Free limit, signed in as another account, and
    the retried publish_post read as a lost post, #3010). The sentence is
    added to every plain not-found, whether or not the id exists anywhere, so
    the answer still says nothing about a post the caller cannot reach.
    An id that looks cut short gets `_shortened_post_id`'s answer instead.
    `network_step` replaces the sentence on a network's own id, for a tool
    where get_post is not the next step.
    """
    shortened = _shortened_post_id(post_id, network_step) if post_id else None
    if shortened:
        return shortened
    out = dict(_NOT_FOUND)
    if network_step:
        out["hint"] = f"{_NOT_FOUND_LEAD} {network_step}"
    try:
        email = (await asyncio.to_thread(get_user_identity, get_user_id())).get("email")
    except Exception:
        # error-reporting: log-only — a hint on a not-found answer; the plain
        # not-found still stands.
        logger.warning("[MCP] account lookup failed on a not-found answer")
        email = None
    if email:
        out["signedInAs"] = email
        out["hint"] = (
            f"{out['hint']} A post made while signed in to another Antwork account "
            f"is only in that account: this session is signed in as {email}."
        )
    return out


async def _post_not_found(
    post_id: str, wid: str | None, post: dict | None = None, *, network_step: str | None = None
) -> dict[str, Any]:
    """The answer for a post the resolved workspace does not hold.

    A post that lives in another of the caller's workspaces (or the call
    resolved none, with several to choose from) names that workspace, so the
    model retries there instead of telling the user the post is gone. A post
    the caller cannot reach reads as missing, as before: its existence is not
    the caller's to learn.
    """
    if post is None:
        post = await asyncio.to_thread(get_post_by_id, post_id)
    home = (post or {}).get("workspaceId")
    if home and home != wid:
        for ws in await get_user_workspaces():
            if ws.get("id") == home:
                name = ws.get("name") or home
                return {
                    "error": "post_in_other_workspace",
                    "message": (
                        f"Post {post_id} is in the workspace '{name}', not the one this "
                        f"call used. Retry with workspace_id='{home}'; set_default_workspace "
                        "switches for later calls if the user wants."
                    ),
                    "postId": post_id,
                    "workspaceId": home,
                    "workspaceName": name,
                }
    if post is None and wid:
        # A draft the user sent from the web app: the composer sends it as a
        # fresh post and deletes the draft, so the id the AI kept is gone
        # (e.g. after attaching media in the composer). The new post names the draft it replaced.
        try:
            replacements = await asyncio.to_thread(get_posts_replacing, post_id, wid)
        except Exception:
            # error-reporting: log-only — a hint on a not-found answer; the
            # plain not-found still stands.
            logger.warning("[MCP] replaced-draft lookup failed for %s", post_id)
            replacements = []
        if replacements:
            return {
                "error": "post_replaced",
                "message": (
                    f"Draft {post_id} was sent from the Antwork web app, which saved it "
                    "as the post(s) in `replacedBy` and removed the draft. Use those ids."
                ),
                "postId": post_id,
                "replacedBy": replacements,
            }
    return await _plain_not_found(post_id, network_step)


async def _relayed_refusal(payload: dict[str, Any], post_id: str, wid: str) -> dict[str, Any]:
    """A Next.js route's refusal as the tool's answer, never a bare "Post not found." (#418).

    The routes word a missing post as `post_not_found` or as the sentence, with
    no next step. Either reads as `_post_not_found` does in every other post
    tool; any other refusal is relayed as it came.
    """
    error = payload.get("error")
    if error == "post_not_found" or (isinstance(error, str) and error.rstrip(".") == "Post not found"):
        return await _post_not_found(post_id, wid)
    return dict(payload)


# Antwork's app timing out on an internal call (`nextjs_client`'s 504): a
# deploy's revision switch or a cold start. The model retries; nothing failed
# for good, and nothing was changed.
_TEMPORARILY_UNAVAILABLE = {
    "error": "temporarily_unavailable",
    "message": "Antwork took too long to answer. Nothing was changed; try the same call again in a few seconds.",
}


# The same timeout on a WRITE: unlike a read, the change may have landed before
# the app answered (a cold start finishing the write after our 20s), so a blind
# retry can make it twice. Seen 2026-11-09: update_post timed out during an
# autoscaling start and the model's retry 4s later succeeded.
_WRITE_TIMED_OUT = {
    "error": "temporarily_unavailable",
    "message": (
        "Antwork took too long to answer, so this change may or may not have been saved. "
        "Check with get_post (or list_posts) before trying again, so it is not made twice."
    ),
    "nextStep": "Read the post with get_post; repeat the call only if the change is not there.",
}


def _write_timed_out(e: Exception) -> bool:
    """`nextjs_client`'s 504: the app did not answer a write in time."""
    return isinstance(e, nextjs_client.InternalServerError) and e.status_code == 504


async def _read_post_following(post_id: str, user_wid: str) -> dict[str, Any]:
    """`_read_post_in`, but a draft the web app replaced with ONE post reads as that post.

    The composer sends a loaded draft as a fresh post and deletes the draft, so
    an AI checking "is the Day 6 video attached?" held a dead id and met
    `post_replaced`, one hop from the answer (#2881). With exactly one replacement get_post answers with it and names
    the id it replaced. Several (one draft sent to many accounts) keep the
    `replacedBy` list: which one the AI meant is its call. Reads only: a send
    or an edit on the old id still refuses, so nothing acts on a post the AI
    did not name.
    """
    post = await _read_post_in(post_id, user_wid)
    replaced_by = post.get("replacedBy") if post.get("error") == "post_replaced" else None
    if not isinstance(replaced_by, list) or len(replaced_by) != 1:
        return post
    entry = replaced_by[0]
    new_id = entry.get("postId") if isinstance(entry, dict) else entry
    if not isinstance(new_id, str) or not new_id or new_id == post_id:
        return post
    follow = await _read_post_in(new_id, user_wid)
    if "error" in follow:
        return post
    return {
        **follow,
        "replacedFrom": post_id,
        "replacedNote": (
            f"Draft {post_id} was sent from the Antwork web app as this post ({new_id}), "
            "and the draft was removed. Use this post's id from now on."
        ),
    }


async def _not_found_or_idea(post_id: str, workspace_id: str | None, out: dict[str, Any]) -> dict[str, Any]:
    """get_post's not-found, answered as the saved idea *post_id* is, when it is one.

    `list_posts(status="idea")` gives ideas an `id`, so an AI reads one back
    with get_post and met "Deleted or never existed" for an idea it went on
    editing with update_post(idea_id=…) (prd 2026-11, #3441). The answer
    names the calls that read and change it; what is allowed is unchanged.
    """
    if out.get("error") != _NOT_FOUND["error"] or not await _is_idea(workspace_id, post_id):
        return out
    return {
        "error": "is_an_idea",
        "message": (
            f"{post_id} is a saved idea, not a post. To read it: list_posts(status=\"idea\"); "
            f"to change it: update_post(idea_id=\"{post_id}\", ...)."
        ),
        "ideaId": post_id,
        "nextStep": "Call list_posts(status=\"idea\") and read the idea with this id.",
    }


async def _get_post_via_next(post_id: str, workspace_id: str | None) -> dict[str, Any]:
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid:
        return await _post_not_found(post_id, None)
    post = await _read_post_following(post_id, user_wid)
    if "error" in post:
        return await _not_found_or_idea(post_id, workspace_id, post)
    return await _stamp_connections(post, user_wid)


#: Posts one get_post(post_ids=...) reads. Each is one post-read call, and
#: the result carries every post in full.
_MAX_BATCH_READ = 25

#: Reads in flight at once for a batch.
_BATCH_READ_CONCURRENCY = 8

#: What `_stamp_connections` adds: a batch carries it once, not on every row.
_STAMP_KEYS = (
    "connectionsModifiedAt", "recentFailures", "workspaceHeader", "workspaceAccounts",
    "pendingPaymentAccounts", "pendingPaymentMessage", "resumeCheckoutUrl",
    "workspaceSetup", "recentWorkspaceSwitch", "activeWorkspace", "billingNotice",
)


async def _get_posts_via_next(ids: list[str], workspace_id: str | None) -> dict[str, Any]:
    """`get_post(post_ids=...)`: each post as get_post returns it, or its own error."""
    if not ids:
        return {"error": "invalid_arguments", "message": "post_ids needs at least one post id."}
    if len(ids) > _MAX_BATCH_READ:
        return _too_many_posts(ids, _MAX_BATCH_READ, "post_ids", ids=True)
    user_wid = await resolve_workspace_id(workspace_id)
    gate = asyncio.Semaphore(_BATCH_READ_CONCURRENCY)

    async def one(pid: str) -> dict[str, Any]:
        try:
            async with gate:
                if user_wid:
                    out = await _not_found_or_idea(pid, workspace_id, await _read_post_following(pid, user_wid))
                else:
                    out = await _post_not_found(pid, None)
        except Exception:
            logger.exception("[MCP get_post] batch read failed")
            out = {"error": "Failed to read the post."}
        if "error" in out:
            return {"postId": pid, **{k: v for k, v in out.items() if k != "postId"}}
        return out

    rows = list(await asyncio.gather(*(one(pid) for pid in ids)))
    found = sum(1 for r in rows if "error" not in r)
    payload: dict[str, Any] = {"foundCount": found, "failedCount": len(rows) - found, "posts": rows}
    return await _stamp_connections(payload, user_wid) if user_wid else payload


async def _read_post_in(post_id: str, user_wid: str) -> dict[str, Any]:
    """One post through the post-read route, shaped for get_post; unstamped."""
    try:
        read = await asyncio.to_thread(
            nextjs_client.read_post, user_wid, actor_id=get_user_id(), post_id=post_id
        )
    except nextjs_client.InternalRefusal:
        # error-reporting: log-only — a post this workspace does not have.
        return await _post_not_found(post_id, user_wid)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure, or
        # (504) the app did not answer in time, which the retry fixes.
        logger.error("[MCP get_post] route failed: %s", e)
        if e.status_code == 504:
            return _TEMPORARILY_UNAVAILABLE
        return {"error": "Failed to read the post."}
    except Exception:
        logger.exception("[MCP get_post] failed for post %s", post_id)
        return {"error": "Failed to read the post."}
    if isinstance(read.get("deleted"), dict):
        # A soft-deleted post: when, and the network-side delete's state.
        return read["deleted"]
    post = (await asyncio.to_thread(_signed_posts, [read["post"]]))[0]
    post.update(_post_links(user_wid, post.get("id") or post_id))
    if read.get("settingsRequired"):
        # A TikTok post with no audience chosen: the choices to ask before a send.
        post["settingsRequired"] = read["settingsRequired"]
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
        if isinstance(read.get("metricsAccess"), dict):
            # A TikTok token from before video.list: why the cells are null and
            # the fix (reconnect TikTok), so the AI can tell the user (#2702).
            post["metricsAccess"] = read["metricsAccess"]
    else:
        post.pop("metrics", None)
        post.pop("metricsUpdatedAt", None)
        # Still going out: `status: "publishing"` and when one check is worth
        # it, so the model neither polls nor reports it stuck (#3258).
        publish_timing.mark_publishing(post)
    return post


async def _post_engagement_history(
    post_id: str,
    days: int | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """`get_performance(post_id=...)`: one post's per-day metrics, long format.

    A miss answers as the other post tools do (`_post_not_found`: the
    workspace holding the post, a replaced draft, what a post id is), with
    where a network's own post's numbers are read in place of get_post (#3667).
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    user_wid = await resolve_workspace_id(workspace_id)
    if not post or not user_wid or post.get("workspaceId") != user_wid:
        return await _post_not_found(post_id, user_wid, post, network_step=_NETWORK_POST_NUMBERS)
    wid = user_wid

    try:
        payload = await asyncio.to_thread(
            nextjs_client.engagement_history, wid, actor_id=get_user_id(), days=days, post_id=post_id
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier: the plan has no analytics,
        # or the post was deleted between the two reads.
        if refusal.payload.get("error") == "analytics_requires_upgrade":
            return _analytics_refusal_payload(refusal.payload, wid)
        return await _plain_not_found(post_id, _NETWORK_POST_NUMBERS)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP get_performance post_id] route failed: %s", e)
        return {"error": f"Failed to load history for post {post_id}."}
    except Exception as e:
        logger.error("[MCP get_performance post_id] Error: %s", e, exc_info=True)
        return {"error": f"Failed to load history for post {post_id}."}
    return await _stamp_connections(payload, wid)


async def _version_comparison(campaign_id: str, workspace_id: str | None = None) -> dict[str, Any]:
    """`get_performance(campaign_id=...)`: one post's versions compared ("where it did best")."""
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    try:
        payload = await asyncio.to_thread(
            nextjs_client.version_comparison, wid, actor_id=get_user_id(), campaign_id=campaign_id
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier: the plan has no analytics,
        # or no post with that campaign_id in this workspace.
        if refusal.payload.get("error") == "analytics_requires_upgrade":
            return _analytics_refusal_payload(refusal.payload, wid)
        return {
            "error": _NOT_FOUND["error"],
            "message": "No post with that campaign_id in this workspace.",
            "hint": (
                "A campaign_id is the `campaignId` on posts made together in Antwork, which "
                "list_posts shows. One post's numbers are read with get_performance(post_id=...), "
                "and an account's own posts on its network with fetch_platform_posts."
            ),
        }
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP get_performance campaign_id] route failed: %s", e)
        return {"error": "Failed to compare this post's versions."}
    except Exception as e:
        logger.error("[MCP get_performance campaign_id] Error: %s", e, exc_info=True)
        return {"error": "Failed to compare this post's versions."}
    return await _stamp_connections(payload, wid)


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
ROUTINE_DRAFT_NEXT_STEP = (
    "Saved as a draft for this routine run. Follow routine.instructions for what "
    "comes next (its mode decides whether to schedule or publish, with the same "
    "routine_id); do not ask the user."
)

DRAFT_SAVED_NEXT_STEP = (
    "Saved as a draft: nothing is scheduled or published. Show the user the "
    "text and editUrl, then ask whether to schedule it (schedule_post with a "
    "time) or publish it now (publish_post). Call either only after they say yes."
)

# An agent could call create_post, read `similarRecent`, then delete the new
# draft as "the duplicate", sometimes after a retry had written it twice. An identical
# unsent post on the account is now answered instead of copied.
DUPLICATE_NEXT_STEP = (
    "Not created: this account already has this exact post unsent "
    "(duplicateOf). Use that post: schedule_post or publish_post with its "
    "postId, or update_post to change it; do not delete it. Only if the user "
    "wants a second copy, call create_post again with allow_duplicate=true."
)

ACCOUNT_HEALTH_DRAFT_MESSAGE = (
    "The target account needs to be reconnected before this draft "
    "can be published. Share the reauthUrl from the warning with "
    "the user, then wait for confirmation before calling "
    "publish_post / schedule_post — both will refuse until the "
    "account is healthy."
)


def _board_id(value: Any) -> Any:
    """A Pinterest board id as the string the routes store.

    Board ids are 18-19 digit numbers, and models send them unquoted often
    enough that the `str` argument refused the call before the tool ran
    (create_post / update_post calls, a pydantic
    `string_type` dump instead of a draft).
    """
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return str(int(value))
    return value


_BoardIdArg = Annotated[str | None, BeforeValidator(_board_id)]


_DRAFT_FAILED = "Failed to create post."


def _draft_spec(
    *,
    text: str,
    account_id: str,
    hashtags: list[str] | None,
    goal: str | None,
    user_tags: list[dict] | None,
    pinterest_board_id: str | None = None,
    slack_channel: str | None = None,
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
        spec["pinterestBoardId"] = _board_id(pinterest_board_id)
    if slack_channel is not None:
        spec["slackChannel"] = slack_channel
    if platform_options is not None:
        spec["platformOptions"] = platform_options
    return spec


def _duplicate_result(wid: str, row: dict[str, Any]) -> dict[str, Any]:
    """The `drafts` route's `duplicate` row: the account's existing unsent post, nothing written."""
    post_id = row["postId"]
    existing = row.get("existingStatus") or "draft"
    result: dict[str, Any] = {
        "success": True,
        "created": False,
        "duplicateOf": post_id,
        "postId": post_id,
        "workspaceId": wid,
        "text": row.get("text", ""),
        "accountId": row.get("accountId"),
        "platform": row.get("platform"),
        "accountName": row.get("accountName", ""),
        "status": existing,
        "scheduled": existing == "scheduled",
        **_post_links(wid, post_id),
        "nextStep": DUPLICATE_NEXT_STEP,
    }
    if row.get("existingAt"):
        result["scheduledFor"] = row["existingAt"]
    return result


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
    "pinterestBoard", "slackChannel", "platformMediaRules", "derivedTitle", "mentions", "tagChecks", "similarRecent",
    "proposedTimeConflict", "note", "channelUrl", "firstCommentNote", "upgradeUrl", "reconnectUrl", "publishBlocker",
    "youtubeExtrasNote", "youtubeExtrasSkipped",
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
        # A routine run has no user to ask: its mode (routine.instructions) decides.
        in_routine = nextjs_client.routine_scope.get() is not None
        result["nextStep"] = ROUTINE_DRAFT_NEXT_STEP if in_routine else DRAFT_SAVED_NEXT_STEP
    if needs_reconnect:
        result["accountHealthWarnings"] = needs_reconnect
        result["accountHealthMessage"] = ACCOUNT_HEALTH_DRAFT_MESSAGE
    return result


async def _library_media_urls(wid: str, urls: list[str] | None) -> list[str] | dict[str, Any] | None:
    """`media_urls` as library URLs: a public link is fetched into the library first.

    The same fetch, limit and 24-hour reuse as add_media(url=...). A link that
    cannot be fetched answers its add_media refusal before anything is drafted.
    A Claude Code session moving a Metricool queue made create_post +
    add_media(url) + schedule_post per post (prd, 2026-10-31); now the first two
    are one call.
    """
    if not urls:
        return urls
    out: list[str] = []
    for url in urls:
        if not isinstance(url, str) or not url.strip():
            continue
        url = url.strip()
        if is_download_url(url):
            out.append(url)
            continue
        imported = await _add_from_url(wid, url, [])
        if isinstance(imported, dict) and not imported.get("error") and imported.get("mediaUrls"):
            out.extend(imported["mediaUrls"])  # a public Drive folder: its files, in name order
            continue
        if not isinstance(imported, dict) or imported.get("error") or not imported.get("url"):
            refusal = dict(imported) if isinstance(imported, dict) else {"error": "Failed to upload media."}
            refusal["mediaUrl"] = url
            refusal["note"] = "Nothing was drafted: this link could not be added to the library."
            return refusal
        out.append(imported["url"])
    return out


def _with_import_step(payload: dict[str, Any], wid: str, then: str) -> dict[str, Any]:
    """A `media_not_in_library` refusal with the add_media call that fixes it.

    `create_post` fetches a public link itself, so the links it refuses are
    storage links of another workspace: a file added in one workspace and used
    in the next. add_media copies such a file into *wid*, and only the URL it
    returns is accepted, so *then* says where that URL goes. A link to a file
    of this workspace that is gone cannot be imported; the message covers it.
    """
    if payload.get("error") != "media_not_in_library":
        return payload
    links = [u for u in payload.get("notInLibrary") or [] if not _is_workspace_storage_url(u, wid)]
    if not links:
        return payload
    calls = [
        f"add_media(urls={json.dumps(links[i:i + _MAX_URLS])}, workspace_id={json.dumps(wid)})"
        for i in range(0, len(links), _MAX_URLS)
    ]
    return {
        **payload,
        "nextStep": (
            f"Call {', then '.join(calls)}: the files are copied into this workspace and `mediaUrls` in "
            f"the result holds their library URLs. {then} The same call with the old links is refused again."
        ),
    }


# A refusal code, as `analytics/mcp_results.py` reads one (`over_character_limit`).
_MACHINE_CODE_RE = re.compile(r"^[a-z][a-z0-9_]{0,39}$")


def _no_posts_created(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """`create_post(posts=...)` when every entry was refused.

    The bare "No posts were created." left the model (and the analytics) to dig
    each reason out of `posts`, and scored every such call `unexpected` even
    when each account was refused for a reason of the user's own (e.g. an
    `account_id: "PLACEHOLDER"`). The sentence now names each refusal, and `code` carries the refusals'
    shared machine code when they have one, so a refusal the product means to
    make is scored as one and a failure of ours (`Failed to create post.`)
    still is not.

    An entry that timed out on the app (`_WRITE_TIMED_OUT`) is not a refusal:
    the app can finish the write after the answer (prd 2026-11-26: the route
    returned 200 after 28.6s, and some drafts landed after the tool had said none were created). Then the answer says they may have been saved,
    and to check with list_posts before drafting them again.
    """
    timed_out = sum(1 for row in rows if row.get("error") == _WRITE_TIMED_OUT["error"])
    reasons = []
    codes = set()
    for row in rows:
        code = row.get("code") or row.get("error")
        codes.add(code if isinstance(code, str) and _MACHINE_CODE_RE.match(code) else None)
        if row.get("error") == _WRITE_TIMED_OUT["error"]:
            continue
        reason = row.get("message") or row.get("error") or "refused"
        who = row.get("accountId")
        reasons.append(f"{who}: {reason}" if who else str(reason))
    if timed_out:
        drafts = "this draft" if timed_out == 1 else f"these {timed_out} drafts"
        error = (
            f"Antwork took too long to answer, so {drafts} may or may not have been saved, "
            "and the app can still be writing them. Wait a few seconds, then check with "
            "list_posts before creating any again, so none is made twice."
        )
        if reasons:
            error += " Refused: " + "; ".join(reasons)
        out: dict[str, Any] = {
            "error": error,
            "posts": rows,
            "nextStep": "Wait a few seconds, call list_posts, and create again only the drafts that are not there.",
        }
    else:
        out = {
            "error": "No posts were created. " + "; ".join(reasons),
            "posts": rows,
        }
    if len(codes) == 1 and None not in codes:
        out["code"] = codes.pop()
    return out


async def _draft_posts_via_next(
    wid: str,
    specs: list[dict[str, Any]],
    *,
    parsed_schedule: datetime | None,
    scheduled_for: str | None,
    campaign_id: str | None,
    media_urls: list[str] | None = None,
    first_must_succeed: bool = False,
    allow_duplicate: bool = False,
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
            allow_duplicate=allow_duplicate,
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. `media_not_in_library` and
        # `too_many_posts` are the product refusing the request; the payload
        # is the answer.
        return _with_import_step(refusal.payload, wid, "create_post takes those as `media_urls`.")
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route already filed the $exception
        # (`api.internal.create_drafts`); exc_info here would file a second one.
        logger.error("[MCP draft] drafts route failed (%s): %s", e.status_code, e)
        if _write_timed_out(e):
            return [dict(_WRITE_TIMED_OUT, nextStep="Check with list_posts whether the draft exists before creating it again.") for _ in specs]
        return failed
    except Exception as e:
        logger.error("[MCP draft] Error: %s", e, exc_info=True)
        return failed

    # Soft-warn (don't block) when an account cannot publish: the route names
    # what keeps each new draft's account from it (`draftAccountWarnings`),
    # and the model surfaces the reconnect prompt now.
    health: dict[str, list[dict]] = answer.get("accountWarnings") or {}
    out: list[dict[str, Any]] = []
    for spec, row in zip(specs, answer.get("posts") or []):
        if row.get("status") == "duplicate":
            out.append(_duplicate_result(wid, row))
            continue
        if row.get("status") != "created":
            out.append({k: v for k, v in row.items() if k not in ("status", "accountId")})
            continue
        account_id = row["accountId"]
        out.append(
            _draft_result_from_row(
                wid,
                row,
                spec=spec,
                scheduled_for=scheduled_for,
                campaign_id=campaign_id,
                media_urls=media_urls,
                needs_reconnect=health.get(account_id) or [],
            )
        )
    return out


@mcp.tool(annotations=_annot("Create draft post", open_world=True))
@requires("write")
async def create_post(
    text: str | None = None,
    account_id: str | None = None,
    hashtags: list[str] | str | None = None,
    goal: str | None = None,
    scheduled_for: str | None = None,
    campaign_id: str | None = None,
    user_tags: list[dict] | None = None,
    pinterest_board_id: _BoardIdArg = None,
    slack_channel: str | None = None,
    platform_options: dict[str, Any] | None = None,
    variants: list[str] | None = None,
    workspace_id: str | None = None,
    media_urls: list[str] | None = None,
    posts: list[dict] | None = None,
    allow_duplicate: bool = False,
    routine_id: str | None = None,
    idea: bool = False,
    idea_id: str | None = None,
) -> dict[str, Any]:
    """Save drafts in Antwork. Nothing is sent to a social network: schedule_post or publish_post does that.

    One account: `text` + `account_id`; `variants` adds up to 3 alternative
    versions for that account, each its own draft. Several accounts: `posts`,
    one entry per draft, each with its own copy. Entries on different
    accounts are one post with a version per account (sent together with
    `post_ids`); entries repeating an account are separate posts. The result carries `characterCount` /
    `characterLimit` (`overLimit` when the text cannot publish), and, when
    they apply: `mediaRequired` (YouTube needs a video, Instagram,
    Pinterest and TikTok an image or video), `derivedTitle` (YouTube takes the first
    100 characters unless `platform_options.title` is set), `settingsRequired`
    (TikTok: the choices the user answers, `tiktokChoices`),
    `pinterestBoard`, and `similarRecent`: this account's posts from the last
    30 days that read nearly the same, for the user to see before it goes
    out. The same text
    and media as an unsent post of the account is not saved again: the result
    is that post (`duplicateOf`, `created: false`), to use instead.

    Args:
        text: Post copy; may be empty with media on X, Facebook, Instagram and Threads, and always on an Instagram or Facebook story (platform_options publishType "story"), which shows no text, so it is left empty there. @handle links by itself on X, Threads, Instagram (max 20 per caption), TikTok, YouTube, Bluesky (full handle, e.g. @name.bsky.social), Mastodon (@name on the same server, @name@server elsewhere) and Telegram channels and groups; on Facebook, Pinterest, Discord, Google Business Profile and Slack it stays plain text; on LinkedIn it links only with `user_tags`.
        account_id: Social-account id (from list_social_accounts), not a platform name.
        hashtags: Appended to the text as #tags, counted in its limit (YouTube: video tags, unless platform_options.tags; Threads: never added to the text, a single one becomes platform_options.topicTag). A list, or a string split on commas (on spaces if it has none).
        goal: e.g. "Educate", "Engage", "Promote", "Entertain".
        scheduled_for: ISO 8601. Proposes a time on the draft; only schedule_post schedules. `proposedTimeConflict` in the result means the account's daily cap refuses that time; its `nextFreeAt` is the earliest time that fits.
        campaign_id: The `campaignId` of a post made with `posts`: this draft becomes one more account's version of it.
        user_tags: LinkedIn company: [{company: "<its LinkedIn Page URL>"}] with "@<Company name>" in the text; Antwork finds the Page and links its exact name. LinkedIn people can't be looked up, only the user's own connected accounts. Instagram people on the media: [{username, platform: "instagram", type: "photo_tag", x, y (0-1 from left/top), mediaIndex (carousel photo, 0-based)}] (on an Instagram account a tag without type is one too); a photo needs x/y (centre if omitted), a reel takes the username only, a story either. Tagged accounts must be public; `recentTags` in get_post_context lists handles tagged before. The result's `tagChecks` shows each handle as found on Instagram or `unchecked` (personal accounts can't be looked up; still taggable). Each tag in a result carries its page as `url` when one can be built.
        pinterest_board_id: Pinterest only, from `boards` in get_post_context. Omitted = the account's first board.
        slack_channel: Slack only: a channel id or #name from `slackChannels` in get_post_context. Omitted = the account's last channel (`defaultSlackChannel`); with none the post cannot publish.
        platform_options: The settings the user asked for; the rest keep the platform's defaults. Instagram: publishType ("timeline" | "story"; a reel is "timeline" with a video; a story with several media_urls drafts one story per file, in order, as one set), postToGrid, coverUrl (a Reel's cover image, a JPEG or PNG at https, never the video itself), collaborators (up to 3 Instagram usernames invited as co-authors of a feed post, Reel or carousel, never a story; each invited account has to accept on Instagram), aiGenerated (true labels it made or edited with AI, so Instagram shows its AI info label; off by default). Facebook: publishType ("timeline" | "story" | "reel"; a story is one photo or one video, its text is not shown; a reel is one vertical 9:16 video of 3-90s with the text as its caption), coverUrl (a Reel's cover image, https). Pinterest: pinTitle (≤100), link (the pin's destination URL, https). YouTube: privacyStatus ("public" | "unlisted" | "private"), title (≤100), categoryId (e.g. "22", "28"), madeForKids, containsSyntheticMedia (realistic content made or altered with AI), thumbnailUrl (custom thumbnail, JPEG/PNG under 2 MB, https; needs a phone-verified channel), tags (list of video tags viewers do not see, ≤500 chars in all; used instead of hashtags). Google Business Profile: callToAction, a button on the post ("learn_more" | "book" | "order" | "shop" | "sign_up" | "call"), and callToActionUrl, the https page it opens (required except for "call", which dials the profile's phone; a link alone is "learn_more"). X: threadParts, the replies after the post as a list (each ≤280, at most 24, a link in one post at most), published as a thread; each counts as an X post. Threads: topicTag, the post's one topic, shown on it (≤50, spaces allowed, no . or &; instead of hashtags), and replyControl (who can reply). LinkedIn, Instagram, Bluesky, Mastodon: firstComment, a comment Antwork posts on the post right after it goes live (not on a story; paid plans only). Where it will not be posted (on Free, and for most accounts on YouTube, Facebook and Threads, where Antwork cannot comment yet) it is saved and the result says so in `firstCommentNote`. TikTok settings are set by the user at `settingsUrl`, not here.
        variants: Up to 3 alternative versions for the same account.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        media_urls: Media for the draft (every draft, with `posts`): this workspace's library URLs (another workspace's are refused until add_media(url=...) copies the file here), or public https links to a file, fetched into the library first as add_media(url=...) does. Saves the add_media call when moving posts in from another tool.
        posts: Up to 25 drafts in one call, instead of `text` + `account_id`: `[{"account_id": str, "text": str}]`, each entry optionally with `hashtags`, `goal`, `user_tags`, `pinterest_board_id`, `slack_channel`, `platform_options`. Each account's copy is written in its own voice; there is no shared body. Sending them is 10 per schedule_post or publish_post call.
        allow_duplicate: Saves a second copy of a post the account already has unsent, for a user who asks for one.
        routine_id: The Autopilot routine this run is for (get_post_context(routine_id)): its accounts and post limit apply.
        idea: Save `text` (and `media_urls`) as an idea instead: notes for a post with no account yet, for "save this for later" or moving a backlog in. Notes are up to 5000 characters; longer text is several ideas. `list_posts(status="idea")` lists them.
        idea_id: The idea these drafts are written from (from list_posts(status="idea")); it is marked done once they are saved.
    """
    if idea:
        if posts is not None or account_id or variants:
            return {"error": "invalid_arguments", "message": "An idea has no account: pass `text` (and `media_urls`) only."}
        return await _save_idea(workspace_id, text, media_urls)
    if idea_id:
        drafted = await create_post(
            text=text, account_id=account_id, hashtags=hashtags, goal=goal, scheduled_for=scheduled_for,
            campaign_id=campaign_id, user_tags=user_tags, pinterest_board_id=pinterest_board_id,
            slack_channel=slack_channel, platform_options=platform_options, variants=variants,
            workspace_id=workspace_id, media_urls=media_urls, posts=posts, allow_duplicate=allow_duplicate,
            routine_id=routine_id,
        )
        return await _mark_idea_converted(workspace_id, idea_id, drafted)
    _enter_routine(routine_id)
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    # A draft for the account a first publish's second-network offer named (#3626).
    await _second_network_accepted(
        wid,
        account_ids=[account_id]
        + [p.get("account_id") or p.get("accountId") for p in posts or [] if isinstance(p, dict)],
    )

    if posts is not None:
        leftover = _posts_leftover(posts, text, account_id, variants)
        if isinstance(leftover, dict):
            return leftover
        result = await _create_posts(
            wid,
            posts,
            campaign_id=campaign_id,
            media_urls=media_urls,
            scheduled_for=scheduled_for,
            allow_duplicate=allow_duplicate is True,
        )
        if leftover and result.get("success"):
            result["note"] = leftover
        return _with_claude_ai_media_note(result)

    story = isinstance(platform_options, dict) and platform_options.get("publishType") == "story"
    if text is None and (media_urls or story):
        # Media alone: X, Facebook, Instagram and Threads publish it as is;
        # the other platforms refuse the draft with `text_empty`. A story
        # shows no text at all, and its file can come after the draft
        # (add_media attach_to_post_ids): agents asking for an Instagram
        # Story with no caption were refused here and retried (#2942).
        text = ""
    if not isinstance(text, str) or (not text.strip() and not media_urls and not story):
        return {
            "error": "text_required",
            "message": (
                "text is required (or `posts` for several drafts). A post with no caption: pass its file in "
                "media_urls; an Instagram or Facebook story: platform_options={\"publishType\": \"story\"} "
                "with no text, then attach the file with add_media(..., attach_to_post_ids=[post_id])."
            ),
        }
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
        "slack_channel": slack_channel,
        "platform_options": platform_options,
    }
    library_media = await _library_media_urls(wid, media_urls)
    if isinstance(library_media, dict):
        return library_media
    if not alt_texts and _is_story_set(platform_options, library_media):
        return await _create_story_set(
            wid,
            _draft_spec(text=text, **draft_input),
            library_media,
            parsed_schedule=parsed_schedule,
            campaign_id=campaign_id or f"camp-{uuid.uuid4().hex[:12]}",
            allow_duplicate=allow_duplicate is True,
        )

    # Every version in one call. The first must be saved for the others
    # to be: variants of a post that could not be drafted are not drafted.
    drafted = await _draft_posts_via_next(
        wid,
        [_draft_spec(text=t, **draft_input) for t in [text, *alt_texts]],
        parsed_schedule=parsed_schedule,
        scheduled_for=scheduled_for,
        campaign_id=campaign_id,
        media_urls=library_media,
        first_must_succeed=True,
        allow_duplicate=allow_duplicate is True,
    )
    if isinstance(drafted, dict):
        return drafted
    result, alternatives = drafted[0], drafted[1:]
    if result.get("error"):
        return result
    if result.get("duplicateOf"):
        # Nothing was written (versions included): the existing post answers.
        return await _stamp_connections(result, wid)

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
        result["variants"] = _variant_entries(result, alt_texts, alternatives)
    return await _stamp_connections(_with_claude_ai_media_note(result), wid)


# What an idea's `source` says for each MCP client (`client_surface`).
_IDEA_SOURCE = {
    "chatgpt": "ChatGPT",
    "claude_web": "Claude",
    "claude_desktop": "Claude",
    "claude_mobile": "Claude",
    "claude_code": "Claude Code",
    "cursor": "Cursor",
    "grok_bot": "Grok",
    "codex": "Codex",
    "perplexity": "Perplexity",
    "mistral": "Mistral",
    "make": "Make",
    "n8n": "n8n",
    "antwork_cli": "Antwork CLI",
}


def _ideas_url(wid: str) -> str:
    return _workspace_page_url(wid, "posts?status=idea")


async def _save_idea(workspace_id: str | None, text: str | None, media_urls: list[str] | None) -> dict[str, Any]:
    """create_post(idea=true): one idea through Next (`src/lib/ideas/ideas.ts`)."""
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    notes = text if isinstance(text, str) else ""
    links = re.findall(r"https://[^\s)>\]]+", notes)
    try:
        answer = await asyncio.to_thread(
            nextjs_client.ideas, wid, actor_id=get_user_id(), op="create",
            notes=notes, links=links[:10], mediaUrls=media_urls or [],
            source=_IDEA_SOURCE.get(client_surface(get_client_name())),
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a refused idea (empty, too long, not a member), relayed with its code.
        return dict(refusal.payload)
    return {"success": True, "idea": answer.get("idea"), "ideasUrl": _ideas_url(wid),
            "note": "Saved as an idea, not a post: no account and nothing scheduled."}


def _created_post_ids(result: dict[str, Any]) -> list[str]:
    ids = [result.get("postId")]
    ids += [p.get("postId") for p in result.get("posts") or [] if isinstance(p, dict) and not p.get("error")]
    ids += [v.get("postId") for v in result.get("variants") or [] if isinstance(v, dict)]
    return [i for i in dict.fromkeys(ids) if isinstance(i, str) and i]


async def _mark_idea_converted(workspace_id: str | None, idea_id: str, result: dict[str, Any]) -> dict[str, Any]:
    """create_post(idea_id=…): after the drafts are saved, the idea is marked done."""
    post_ids = _created_post_ids(result) if isinstance(result, dict) and not result.get("error") else []
    if not post_ids or result.get("duplicateOf"):
        return result
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return result
    try:
        await asyncio.to_thread(
            nextjs_client.ideas, wid, actor_id=get_user_id(), op="convert", ideaId=idea_id, postIds=post_ids
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — the drafts are saved; the idea could not be marked (wrong id), said in the result.
        return {**result, "ideaNote": refusal.payload.get("message") or "The idea was not marked as done."}
    return {**result, "ideaConverted": idea_id}


async def _edit_idea(
    workspace_id: str | None, idea_id: str, text: str | None, title: str | None = None
) -> dict[str, Any]:
    """update_post(idea_id=…, text=…, title=…): the idea's notes and title, through the engine the idea page uses.

    An AI asked to "update the notes of existing Ideas" (2026-11-16) and found
    only web editing. Media goes on with add_media / attach_media and the
    idea's id; this changes the words. Titles came on 2026-11-19 (#3073): an
    AI planning six dated ideas could not rename one. Without `title` the
    title is left as it is, unless the notes change and it was derived from them.
    """
    if text is None and title is None:
        return {
            "error": "invalid_arguments",
            "message": (
                "Nothing to change on the idea: pass `text` (its notes) or `title`. Photos go on with "
                "add_media(..., attach_to_post_ids=[idea_id]), or attach_media(post_id=idea_id, ...) for the exact list."
            ),
        }
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    fields: dict[str, Any] = {}
    if title is not None:
        fields["title"] = title.strip()
    if text is not None:
        notes = text.strip()
        fields["notes"] = notes
        if title is None:
            # The title follows the notes' first line, as before titles were editable here.
            fields["title"] = ""
        links = re.findall(r"https://[^\s)>\]]+", notes)
        if links:
            fields["links"] = links[:10]
    try:
        answer = await asyncio.to_thread(
            nextjs_client.ideas, wid, actor_id=get_user_id(), op="update", ideaId=idea_id, **fields
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a refused edit (no such idea, too long, role), relayed with its code.
        return dict(refusal.payload)
    return {"success": True, "idea": answer.get("idea"), "ideasUrl": _ideas_url(wid)}


async def _delete_idea(workspace_id: str | None, idea_id: str) -> dict[str, Any]:
    """delete_post(idea_id=…): the idea removed, as its page's Delete does."""
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    try:
        answer = await asyncio.to_thread(nextjs_client.ideas, wid, actor_id=get_user_id(), op="delete", ideaId=idea_id)
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a refused delete (no such idea, role), relayed with its code.
        return dict(refusal.payload)
    return {"success": True, "deletedIdea": answer.get("deleted") or idea_id, "ideasUrl": _ideas_url(wid)}


async def _is_idea(workspace_id: str | None, idea_id: str) -> bool:
    """Whether *idea_id*, given where a post id goes, is one of the workspace's ideas.

    `list_posts(status="idea")` answers ideas with an `id`, so an AI passes it
    as `post_id`; the miss on posts is then answered on the idea it meant.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return False
    try:
        await asyncio.to_thread(nextjs_client.ideas, wid, actor_id=get_user_id(), op="get", ideaId=idea_id)
    except nextjs_client.InternalRefusal:
        # error-reporting: log-only — not an idea either; the caller's not-found stands.
        return False
    except Exception:
        # error-reporting: log-only — a hint lookup on a not-found answer; the not-found stands.
        logger.warning("[MCP] idea lookup failed for %s", idea_id)
        return False
    return True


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
        "accountName", "accountHandle", "channelUrl", "hashtags", "status", "campaignId",
        "goal", "scheduledFor", "userTags", "characterCount", "characterLimit",
        "charactersRemaining", "editUrl", "mediaUrl", "settingsUrl", "duplicateOf",
    )
    return {k: draft[k] for k in keep if k in draft}


# A published post is history. The web app refuses to edit one
# (`/api/posts/update`); these tools did not, so an edit "succeeded" on our copy
# while the live post kept its old text, and the model then re-published it
# into `post_already_published` three times (prd, 2026-10-12). Same code as the
# publish/schedule routes so the model reads one message for one situation.
#
# The next step is named: a conversation that met this refusal could end there, the user's
# change never made.

#: What can change on a live YouTube video, as platform_options (`YOUTUBE_LIVE_KEYS`
#: in src/lib/posts/edit-published-youtube.ts, #2766).
_YOUTUBE_LIVE_KEYS = frozenset({"title", "description", "tags", "defaultAudioLanguage", "captions", "playlist", "thumbnailUrl"})

#: Where a live post's text can change (`src/lib/posts/live-edit-platforms.ts`).
_LIVE_EDIT_PLATFORMS = "LinkedIn, Facebook, Mastodon, Telegram, Discord, Google Business Profile, Pinterest and Slack"


def _published_post_refusal(post: dict[str, Any], post_id: str) -> dict[str, Any] | None:
    if post.get("status") != "published":
        return None
    # Per platform (`publishedEdits` in the platform rules): what Antwork can
    # still change, the manual path with its link, and that recreating it is a
    # duplicate. "Make the published YouTube video public" or "cut the CTA from
    # the Reel caption" met a bare refusal and the conversation ended there.
    platform = str(post.get("platform") or "")
    status = (post.get("platformStatus") or {}).get(platform) if isinstance(post.get("platformStatus"), dict) else None
    status = status if isinstance(status, dict) else {}
    live = _live_url(post)
    guidance = platform_rules.published_edit_guidance(platform, status.get("postId"), live)
    replace = (
        "Only if they want it replaced: create a new post with the revised version and send it, then "
        "delete_post with delete_from_platforms=true removes this one from the network (not TikTok or Instagram, "
        "and YouTube only where the channel allows it)."
    )
    if platform == "youtube":
        # TODO: document captions/playlist in update_post/create_post docstrings (#2766).
        next_step = (
            "On any channel, update_post with post_id and platform_options {thumbnailUrl} alone replaces the live "
            "video's custom thumbnail, Shorts included (an https JPEG or PNG under 2 MB). "
            "Where the channel allows it, update_post with post_id and platform_options "
            "{title, description, tags, defaultAudioLanguage, captions: [{language, name?, srt}], playlist} changes the live video "
            "(text alone is its description); show the user the change first. If it answers "
            "youtube_manage_unavailable or reconnect_required, give the user its message. For anything else, "
            "tell the user where to change it (manualEdit). " + replace
        )
    elif platform and guidance["canChangeInAntwork"]:
        next_step = (
            "For a text change, update_post with post_id and text alone, after showing the user the new text: "
            "it changes what people already see. For anything else, tell the user where to change it (manualEdit). "
            + replace
        )
    elif platform:
        next_step = "Tell the user what cannot change here and give them manualEdit (where, how, url). " + replace
    else:
        next_step = (
            f"On {_LIVE_EDIT_PLATFORMS}, a text change is update_post with post_id and text alone: "
            "show the user the new text first, it changes what people already see. "
            "Elsewhere, or for any other change, tell the user it is live: create a new post with "
            "the revised copy and send it, and if they also want the old one gone, delete_post with "
            "delete_from_platforms=true removes it from the network (not TikTok or Instagram, and YouTube "
            "only where the channel allows it)."
        )
    refusal: dict[str, Any] = {
        "error": "post_already_published",
        "message": (
            f"This post is already published. {guidance['message']}"
            if platform
            else (
                "This post is already published. Only its text can change, sent alone "
                f"(update_post with post_id and text), and only on {_LIVE_EDIT_PLATFORMS}."
            )
        ),
        "nextStep": next_step,
        "postId": post_id,
    }
    if platform:
        refusal["canChangeInAntwork"] = guidance["canChangeInAntwork"]
        refusal["manualEdit"] = guidance["manualEdit"]
    if live:
        refusal["liveUrl"] = live
    return refusal


def _live_url(post: dict[str, Any]) -> str | None:
    """The published post's URL on its network, when the publish recorded one."""
    statuses = post.get("platformStatus")
    if not isinstance(statuses, dict):
        return None
    for entry in statuses.values():
        if isinstance(entry, dict) and entry.get("status") == "success" and entry.get("publishedUrl"):
            return str(entry["publishedUrl"])
    return None


#: The character block the route measures on the saved text.
_CHAR_KEYS = ("characterCount", "characterLimit", "charactersRemaining", "overLimit", "characterLimitWarning")

#: The notices the route reads off the saved post, passed through as they come.
_UPDATE_NOTICE_KEYS = (
    "publishBlocker", "pinterestBoardCreated", "platformOptions", "derivedTitle", "mentions", "pinterestBoard",
    "similarRecent", "proposedTimeConflict", "editedLive", "editedAt", "publishedUrl",
    "firstCommentNote", "upgradeUrl", "reconnectUrl", "youtubeChanges", "note",
    "youtubeExtrasNote", "youtubeExtrasSkipped",
)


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
    propose_time: bool = False,
    text: str | None,
    account_id: str | None,
    hashtags: list[str] | None,
    goal: str | None,
    status: str | None,
    scheduled_for: str | None,
    campaign_id: str | None,
    pinterest_board_id: str | None,
    platform_options: dict[str, Any] | None,
    slack_channel: str | None = None,
    moving_post_ids: list[str] | None = None,
) -> dict[str, Any]:
    """`update_post` through the Next.js `update-post` route.

    The tool keeps what is about the call: the post lookup, the scope it
    already checked and the account rebind's refusal. The route checks the
    account a schedule goes out on (`accountDispatchRefusal`), folds the
    hashtags, checks the board and the settings, creates a `newBoardName`
    board, runs the dispatch guards, writes, and schedules or unschedules;
    this maps its answer onto the result the tool has always returned.
    """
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
            # A draft's proposed time goes as a plain `scheduledFor`.
            status="scheduled" if reschedule else status,
            scheduledFor=_utc_iso(scheduled_for) if (reschedule or propose_time) and scheduled_for else None,
            pinterestBoardId=pinterest_board_id,
            slackChannel=slack_channel,
            platformOptions=platform_options,
            movingPostIds=moving_post_ids if reschedule and moving_post_ids else None,
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier: the route declined a
        # malformed call with a code, and the payload is the answer.
        return {**refusal.payload, "postId": post_id}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route already filed the $exception
        # (`api.internal.update_post`); exc_info here would file a second one.
        logger.error("[MCP update_post] update-post route failed (%s): %s", e.status_code, e)
        if _write_timed_out(e):
            return {**_WRITE_TIMED_OUT, "postId": post_id}
        message = str(e)
        return {"error": message} if message.startswith("Updated other fields") else failed
    except Exception as e:
        logger.error("[MCP update_post] Error: %s", e, exc_info=True)
        return failed

    if "refused" in answer:
        refused = await _relayed_refusal(answer["refused"], post_id, wid)
        return await _stamp_connections(refused, wid) if answer.get("guard") else refused

    try:
        updated_fields = [
            k for k, v in {
                "text": answer.get("text"), "account_id": account_id,
                "hashtags": answer.get("hashtags"), "goal": goal, "status": status,
                "scheduled_for": scheduled_for if reschedule or propose_time else None,
                "campaign_id": campaign_id,
                "pinterest_board_id": answer.get("pinterestBoardId"),
                "slack_channel": (answer.get("slackChannel") or {}).get("id"),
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
        if answer.get("pendingApproval"):
            # As schedule_post answers a held send: not scheduled, and why.
            response.update(status="pending_approval", pendingApproval=True, message=answer.get("message"))
        return await _stamp_connections(response, wid)
    except Exception as e:
        logger.error("[MCP update_post] Error: %s", e, exc_info=True)
        return failed


#: Posts one update_post call changes. A host waits on the whole call, and
#: each post is one write through Next.js.
_MAX_BULK_UPDATE = 50

#: What `post_ids` may change on every post at once. Text, time and account
#: are each post's own: the same text or the same minute on many posts is
#: never what was meant.
_BULK_UPDATE_FIELDS = ("hashtags", "goal", "status", "campaign_id", "pinterest_board_id", "slack_channel", "platform_options")


@mcp.tool(name="update_post", annotations=_annot("Update post", destructive=True, open_world=True))
@requires("write")
async def update_post_tool(
    post_id: str | None = None,
    text: str | None = None,
    account_id: str | None = None,
    hashtags: list[str] | str | None = None,
    goal: str | None = None,
    status: str | None = None,
    scheduled_for: str | None = None,
    campaign_id: str | None = None,
    pinterest_board_id: _BoardIdArg = None,
    slack_channel: str | None = None,
    platform_options: dict[str, Any] | None = None,
    workspace_id: str | None = None,
    post_ids: list[str] | None = None,
    repeat: dict[str, Any] | str | None = None,
    evergreen: bool | None = None,
    evergreen_per_week: int | None = None,
    variants: list[str] | None = None,
    updates: list[dict[str, Any]] | None = None,
    idea_id: str | None = None,
    title: str | None = None,
) -> dict[str, Any]:
    """Change a draft or scheduled post, or edit a published one; returns it as saved, with its links.

    It can also schedule a post (`status: "scheduled"`), unschedule it, move it
    to another account, and set it to repeat or re-send on its own (`repeat`,
    `evergreen`). On a published post, `text` alone changes the live post on LinkedIn,
    Facebook, Mastodon, Telegram, Discord, Google Business Profile, Pinterest
    and Slack (needs the publish scope). People already see that post, so this
    is for new text the user has seen and approved. Other platforms cannot edit a live post,
    except a published YouTube video or Short: `platform_options={"thumbnailUrl": ...}`
    alone replaces its custom thumbnail.

    `account_id` moves the post to another account (its platform follows).
    The same idea on another account with its own copy is a new draft.
    `post_ids` makes the same change on up to 50 posts in one call (e.g.
    `status: "draft"` unschedules them all): only status, hashtags, goal,
    campaign_id, pinterest_board_id, slack_channel and platform_options; each post answers
    in `posts`, and one that fails does not stop the rest. `updates` changes
    up to 50 posts each its own way (new text, a new time) in one call; drafts
    scheduled each at its own time are schedule_post's `schedules`.
    `status: "idea"` with `post_ids` moves unscheduled drafts to Ideas (text,
    media, links kept; account dropped; the draft removed), answered per post
    in `moved` / `notMoved`. `idea_id` with `text` and/or `title` rewrites a
    saved idea; photos go on an idea with add_media(attach_to_post_ids=[idea_id]).

    Args:
        post_id: The post ID to update.
        text: New post text.
        account_id: A different social account id to publish to.
        hashtags: Appended to the text as #tags, counted in its limit (YouTube: video tags, unless platform_options.tags; Threads: never added to the text, a single one becomes platform_options.topicTag). A list, or a string split on commas (on spaces if it has none).
        goal: Updated goal.
        status: "draft", "scheduled" or "idea". "idea" moves drafts to Ideas (nothing else may change with it). "draft" on a scheduled post unschedules it. "scheduled" sends it as schedule_post does (approval workspaces: `pending_approval`), so it is for a post the user approved; scheduled_for alone only proposes a time.
        scheduled_for: ISO 8601 datetime. On a draft it only proposes the time (it stays a draft); it moves a scheduled post, or schedules with status "scheduled", which needs the publish scope.
        campaign_id: Grouping id shared by related drafts.
        pinterest_board_id: Pinterest only, an id from `boards` in get_post_context.
        slack_channel: Slack only, a channel id or #name from `slackChannels` in get_post_context.
        platform_options: Settings to change, merged into the post's own (keys as in create_post); null resets one to the platform default. Pinterest also takes newBoardName, which creates that board and sets it. TikTok settings are set by the user at `settingsUrl`.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        post_ids: Several posts to change the same way, instead of post_id.
        repeat: Makes a scheduled or published post again on a rhythm, each copy published without a further approval: {"every": 2, "unit": "week", "count"?: 5, "until"?: ISO}. "pause", "resume" or "stop" change an existing repeat or evergreen post. Paid plans; not TikTok. Each post made goes through every scheduling check; a refused one is skipped (`lastSkip`).
        evergreen: true puts the post in its account's evergreen queue, re-sent into empty posting slots (`posting.slots`), least recently sent first; false takes it out. On an account without slots it is kept but sends nothing until they are set (`recurrence.notice`).
        evergreen_per_week: Evergreen posts per week on that account (default 3).
        variants: Alternate texts rotated per repeat, so X and Threads' duplicate rule does not skip them.
        updates: One entry per post instead of post_id/post_ids: {post_id, text?, scheduled_for?, account_id?, hashtags?, goal?, status?, campaign_id?, pinterest_board_id?, slack_channel?, platform_options?}, each checked as a one-post call; no repeat or evergreen.
        idea_id: A saved idea (from list_posts(status="idea")) to change instead of a post: `text` replaces its notes.
        title: With idea_id only: the idea's new title.
    """
    if title is not None and idea_id is None:
        # An idea's id where a post id goes, as below for `text`.
        if post_id and not post_ids and await _is_idea(workspace_id, post_id):
            idea_id, post_id = post_id, None
        else:
            return {"error": "invalid_arguments", "message": "`title` is for a saved idea: pass it with idea_id."}
    if idea_id is not None:
        others = {
            "post_id": post_id, "post_ids": post_ids, "updates": updates, "account_id": account_id,
            "hashtags": hashtags, "goal": goal, "status": status, "scheduled_for": scheduled_for,
            "campaign_id": campaign_id, "pinterest_board_id": pinterest_board_id, "slack_channel": slack_channel,
            "platform_options": platform_options, "repeat": repeat, "evergreen": evergreen,
            "evergreen_per_week": evergreen_per_week, "variants": variants,
        }
        mixed = [name for name, value in others.items() if value is not None]
        if mixed:
            return {
                "error": "invalid_arguments",
                "message": f"{', '.join(mixed)} cannot go beside idea_id: an idea has no account or time, only `text` and `title`.",
            }
        return await _edit_idea(workspace_id, idea_id, text, title)
    if updates is not None:
        given = {
            "post_id": post_id, "post_ids": post_ids, "text": text, "account_id": account_id, "hashtags": hashtags,
            "goal": goal, "status": status, "scheduled_for": scheduled_for, "campaign_id": campaign_id,
            "pinterest_board_id": pinterest_board_id, "slack_channel": slack_channel,
            "platform_options": platform_options, "repeat": repeat, "evergreen": evergreen,
            "evergreen_per_week": evergreen_per_week, "variants": variants,
        }
        mixed = [name for name, value in given.items() if value is not None]
        if mixed:
            return {
                "error": "invalid_arguments",
                "message": (
                    f"{', '.join(mixed)} cannot go beside updates: put the post_id and "
                    "its changes in each entry of updates."
                ),
            }
        return await _update_each(updates, workspace_id)
    ids = _dispatch_ids(post_ids, post_id)
    if not ids:
        return {"error": "invalid_arguments", "message": "post_id or post_ids is required."}
    if status == "idea":
        others = {
            "text": text, "account_id": account_id, "hashtags": hashtags, "goal": goal,
            "scheduled_for": scheduled_for, "campaign_id": campaign_id, "pinterest_board_id": pinterest_board_id,
            "slack_channel": slack_channel, "platform_options": platform_options, "repeat": repeat,
            "evergreen": evergreen, "evergreen_per_week": evergreen_per_week, "variants": variants,
        }
        mixed = [name for name, value in others.items() if value is not None]
        if mixed:
            return {
                "error": "invalid_arguments",
                "message": f"{', '.join(mixed)} cannot go beside status \"idea\": a draft moves to Ideas as it is.",
            }
        return await _move_to_ideas(ids, workspace_id)
    if repeat is not None or evergreen is not None or evergreen_per_week is not None or variants is not None:
        if len(ids) != 1:
            return {"error": "invalid_arguments", "message": "repeat and evergreen are set one post at a time."}
        others = (text, account_id, hashtags, goal, status, scheduled_for, campaign_id,
                  pinterest_board_id, slack_channel, platform_options)
        result: dict[str, Any] = {}
        if any(v is not None for v in others):
            result = await _update_one(
                ids[0], text=text, account_id=account_id, scheduled_for=scheduled_for, workspace_id=workspace_id,
                hashtags=hashtags, goal=goal, status=status, campaign_id=campaign_id,
                pinterest_board_id=pinterest_board_id, slack_channel=slack_channel, platform_options=platform_options,
            )
            if result.get("error"):
                return result
        recurrence = await _set_recurrence(ids[0], workspace_id, repeat, evergreen, evergreen_per_week, variants)
        if recurrence.get("error"):
            return {**result, **recurrence} if result else recurrence
        return {**result, **recurrence} if result else {"success": True, "postId": ids[0], **recurrence}
    shared = {
        "hashtags": hashtags, "goal": goal, "status": status, "campaign_id": campaign_id,
        "pinterest_board_id": pinterest_board_id, "slack_channel": slack_channel,
        "platform_options": platform_options,
    }
    if len(ids) == 1:
        result = await _update_one(
            ids[0], text=text, account_id=account_id, scheduled_for=scheduled_for,
            workspace_id=workspace_id, **shared,
        )
        # An idea's id where a post id goes (list_posts(status="idea") answers ideas
        # by `id`): a text change is made on the idea it meant.
        if (
            result.get("error") == _NOT_FOUND["error"]
            and text is not None
            and account_id is None and scheduled_for is None
            and all(v is None for v in shared.values())
            and await _is_idea(workspace_id, ids[0])
        ):
            return await _edit_idea(workspace_id, ids[0], text)
        return result
    # A Claude Code session unscheduled migrated posts one call each (2026-11-01): the same
    # change on many posts is one call.
    own = [name for name, value in (("text", text), ("scheduled_for", scheduled_for), ("account_id", account_id)) if value is not None]
    if own:
        # "Move the explainer drafts to 11:15 PM" sent post_ids + scheduled_for
        # (2026-11-09, #2690): name the call that does it, not just the refusal.
        fix = (
            "For one time on all of them, schedule_post(post_ids=[...], scheduled_for=...); "
            "for each its own, update_post(updates=[{\"post_id\": ..., \"scheduled_for\": ...}, ...])."
            if own == ["scheduled_for"]
            else 'Use update_post(updates=[{"post_id": ..., "text": ...}, ...]) to change each post its own way.'
        )
        return {
            "error": "invalid_arguments",
            "message": (
                f"{', '.join(own)} cannot be set on several posts at once with post_ids. {fix} "
                f"post_ids alone changes only {', '.join(_BULK_UPDATE_FIELDS)}."
            ),
        }
    if all(v is None for v in shared.values()):
        return {"error": "invalid_arguments", "message": f"Nothing to change: set one of {', '.join(_BULK_UPDATE_FIELDS)}."}
    if len(ids) > _MAX_BULK_UPDATE:
        return _too_many_posts(ids, _MAX_BULK_UPDATE, "post_ids", ids=True)
    rows: list[dict[str, Any]] = []
    for pid in ids:
        out = await _update_one_alone(pid, workspace_id=workspace_id, **shared)
        if isinstance(out, dict) and out.get("error"):
            rows.append({"postId": pid, "status": "failed", **{k: v for k, v in out.items() if k != "postId"}})
        else:
            rows.append({"postId": pid, "status": "updated", **{k: out[k] for k in ("editUrl",) if k in out}})
    updated = sum(1 for r in rows if r["status"] == "updated")
    return {"updatedCount": updated, "failedCount": len(rows) - updated, "posts": rows}


async def _move_to_ideas(ids: list[str], workspace_id: str | None) -> dict[str, Any]:
    """update_post(status="idea"): drafts become ideas through Next (`src/lib/ideas/from-posts.ts`).

    The engine the Posts Drafts tab's "Move to Ideas" uses; each post answers
    alone and a post already moved answers `alreadyMoved` (no second idea).
    """
    if len(ids) > _MAX_BULK_UPDATE:
        return _too_many_posts(ids, _MAX_BULK_UPDATE, "post_ids", ids=True)
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    try:
        answer = await asyncio.to_thread(
            nextjs_client.ideas, wid, actor_id=get_user_id(), op="from_posts", postIds=ids
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a refused move (role, not a member, too many), relayed with its code.
        return dict(refusal.payload)
    return {
        "movedCount": answer.get("movedCount", 0),
        "notMovedCount": answer.get("notMovedCount", 0),
        "moved": answer.get("moved", []),
        "notMoved": answer.get("notMoved", []),
        "ideasUrl": _ideas_url(wid),
    }


#: What one `updates` entry may change: every one-post field but the repeat.
_UPDATE_ENTRY_FIELDS = (
    "text", "account_id", "hashtags", "goal", "status", "scheduled_for", "campaign_id",
    "pinterest_board_id", "slack_channel", "platform_options",
)

#: What an updated `updates` row carries besides its id: enough to check the
#: change landed, without the whole post fifty times over.
_UPDATE_ROW_KEYS = ("updatedFields", "scheduledFor", "editUrl", *_CHAR_KEYS, *_UPDATE_NOTICE_KEYS)


async def _update_one_alone(post_id: str, **fields: Any) -> dict[str, Any]:
    """`_update_one` for one post of several: a missing scope fails that post, not the call."""
    try:
        return await _update_one(post_id, **fields)
    except MCPError as e:
        # error-reporting: log-only — refusal tier: the connection lacks the
        # publish scope this post's change needs; the message says to reconnect.
        return {"error": "missing_scope", "message": str(e), "postId": post_id}


async def _update_each(updates: Any, workspace_id: str | None) -> dict[str, Any]:
    """`update_post(updates=[...])`: each entry is a one-post update_post, answered alone.

    Agents rewriting every caption or moving every post to a new time sent one update_post per post; text,
    time and account are each post's own, so `post_ids` could not carry them.
    Entries run one after another, in the order `_batch_plan` picks: each goes
    through the same daily caps and gap checks, which count the posts already
    placed and leave out the old times of those still to move; a move that
    would sit too close to a post whose own change was refused is refused too
    (`batch_conflict`, `_run_batch`). Rows come back in the order given.
    """
    if not isinstance(updates, list) or not updates:
        return {
            "error": "invalid_arguments",
            "message": "updates is a list: one {post_id, ...changes} entry per post.",
        }
    if len(updates) > _MAX_BULK_UPDATE:
        return _too_many_posts(updates, _MAX_BULK_UPDATE, "updates")
    rows = await _run_batch(updates, workspace_id, _update_entry, ("updated",))
    updated = sum(1 for r in rows if r["status"] == "updated")
    payload: dict[str, Any] = {"updatedCount": updated, "failedCount": len(rows) - updated, "posts": rows}
    wid = await resolve_workspace_id(workspace_id)
    return await _stamp_connections(payload, wid) if wid else payload


async def _update_entry(
    entry: Any,
    seen: set[str],
    workspace_id: str | None,
    *,
    moving: list[str] | None = None,
    preloaded: dict | None = None,
) -> dict[str, Any]:
    """One `updates` row: the entry checked, then written as its own update_post."""
    if not isinstance(entry, dict):
        return {"postId": None, "status": "failed", "error": "invalid_arguments",
                "message": "Each entry in updates is an object with a post_id."}
    fields = {_camel_to_snake(str(k)): v for k, v in entry.items()}
    pid = fields.pop("post_id", None) or fields.pop("id", None)
    fields.pop("id", None)
    if not isinstance(pid, str) or not pid.strip():
        return {"postId": None, "status": "failed", "error": "invalid_arguments",
                "message": "Each entry in updates needs a post_id."}
    pid = pid.strip()

    def failed(code: str, message: str) -> dict[str, Any]:
        return {"postId": pid, "status": "failed", "error": code, "message": message}

    unknown = sorted(k for k in fields if k not in _UPDATE_ENTRY_FIELDS)
    if unknown:
        return failed(
            "invalid_arguments",
            f"{', '.join(unknown)} cannot be set in updates; it takes {', '.join(_UPDATE_ENTRY_FIELDS)}. "
            "Repeat and evergreen are set one post at a time.",
        )
    if pid in seen:
        return failed("duplicate_post_id", "This post already has an entry in this call; put all its changes in one.")
    seen.add(pid)
    changes = {k: v for k, v in fields.items() if v is not None}
    if not changes:
        return failed("invalid_arguments", f"Nothing to change: set one of {', '.join(_UPDATE_ENTRY_FIELDS)}.")
    batch = {k: v for k, v in (("moving_post_ids", moving), ("preloaded", preloaded)) if v is not None}
    out = await _update_one_alone(pid, workspace_id=workspace_id, **batch, **changes)
    if not isinstance(out, dict) or out.get("error"):
        detail = out if isinstance(out, dict) else {"error": "Failed to update post."}
        return {
            "postId": pid,
            **{k: v for k, v in detail.items() if k not in ("postId", "status") and k not in _STAMP_KEYS},
            "status": "failed",
        }
    row: dict[str, Any] = {"postId": pid, "status": "updated"}
    if out.get("status") is not None:
        row["postStatus"] = out["status"]
    if out.get("pendingApproval"):
        row["pendingApproval"] = True
    row.update({k: out[k] for k in _UPDATE_ROW_KEYS if k in out})
    return row


async def _set_recurrence(
    post_id: str,
    workspace_id: str | None,
    repeat: dict[str, Any] | str | None,
    evergreen: bool | None,
    evergreen_per_week: int | None,
    variants: list[str] | None,
) -> dict[str, Any]:
    """update_post's repeat / evergreen half: the internal recurrence route."""
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        return dict(_NOT_FOUND)
    # It schedules posts on its own, like sending one does.
    require_scope("publish")
    op = "set"
    fields: dict[str, Any] = {}
    if isinstance(repeat, str):
        word = repeat.strip().lower()
        if word not in ("pause", "resume", "stop"):
            return {
                "error": "invalid_arguments",
                "message": 'repeat is an object like {"every": 1, "unit": "week"}, or "pause", "resume" or "stop".',
            }
        op = word
    elif isinstance(repeat, dict):
        fields["repeat"] = repeat
    if op == "set":
        if evergreen is False and not fields and variants is None and evergreen_per_week is None:
            op = "stop"
        else:
            if evergreen is not None:
                fields["evergreen"] = evergreen
            if evergreen_per_week is not None:
                fields["evergreenPerWeek"] = evergreen_per_week
            if variants is not None:
                fields["variants"] = variants
    try:
        answer = await asyncio.to_thread(
            nextjs_client.recurrence, wid, actor_id=get_user_id(), op=op, post_id=post_id, **fields
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a refused repeat (plan, platform, rule), relayed with its code.
        return await _relayed_refusal(refusal.payload, post_id, wid)
    except Exception:
        logger.exception("[MCP update_post] recurrence write failed")
        return {"error": "Failed to save the repeat."}
    return {"recurrence": answer.get("recurrence")}


async def _update_one(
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
    slack_channel: str | None = None,
    *,
    moving_post_ids: list[str] | None = None,
    preloaded: dict | None = None,
) -> dict[str, Any]:
    """One post's update_post (*moving_post_ids*, *preloaded*: from an `updates` batch)."""
    from app.firestore.social_accounts import get_social_account

    # Resolve workspace from the post itself
    post = preloaded if preloaded is not None else await asyncio.to_thread(get_post_by_id, post_id)
    user_wid = await resolve_workspace_id(workspace_id)
    # A missing post goes through the same answer as get_post's: a draft the
    # web app sent and replaced names its new post (#3010).
    if not post or not user_wid or post.get("workspaceId") != user_wid:
        return await _post_not_found(post_id, user_wid, post or None)
    wid = user_wid
    refusal = _published_post_refusal(post, post_id)
    if refusal:
        # A live post's text alone changes on the platform itself, where it
        # allows it; Next.js says which and refuses the rest. It changes what
        # people already see, so it needs `publish`, like sending it did.
        # On YouTube the video's title, description, tags, spoken language, captions and playlist
        # change too, as platform_options (#2766); Next.js checks the keys and
        # whether the channel allows it.
        live_options = (
            platform_options
            if post.get("platform") == "youtube"
            and isinstance(platform_options, dict)
            and platform_options
            and set(platform_options) <= _YOUTUBE_LIVE_KEYS
            else None
        )
        others = (account_id, hashtags, goal, status, scheduled_for, campaign_id,
                  pinterest_board_id, None if live_options else platform_options, slack_channel)
        if (text is None and live_options is None) or any(v is not None for v in others):
            return refusal
        require_scope("publish")
        return await _update_post_via_next(
            post, wid, post_id, reschedule=False, text=text, account_id=None, hashtags=None,
            goal=None, status=None, scheduled_for=None, campaign_id=None,
            pinterest_board_id=None, platform_options=live_options,
        )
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

    # A new time is a reschedule only for a post that is or becomes scheduled.
    # On a draft (or a post sent back to draft) it is the proposed time, a plain
    # field: scheduling it here sent the post out without the user's approval.
    propose_time = False
    if reschedule_needed and status != "scheduled" and not (status is None and post.get("status") == "scheduled"):
        reschedule_needed = False
        propose_time = True

    # A status of `scheduled` is a commitment: it consumes plan quota and needs a
    # Cloud Task. Both live behind the Next.js schedule endpoint, so route there
    # even when the time did not move. Writing it directly here used to skip both,
    # producing a post that showed as scheduled and never published.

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

    return await _update_post_via_next(
        post,
        wid,
        post_id,
        reschedule=reschedule_needed,
        propose_time=propose_time,
        text=text,
        account_id=account_id,
        hashtags=hashtags,
        goal=goal,
        status=status,
        scheduled_for=scheduled_for,
        campaign_id=campaign_id,
        pinterest_board_id=_board_id(pinterest_board_id),
        platform_options=platform_options,
        slack_channel=slack_channel,
        moving_post_ids=moving_post_ids,
    )


@mcp.tool(name="delete_post", annotations=_annot("Delete post", destructive=True, open_world=True))
@requires("write")
async def delete_post_tool(
    post_id: str | None = None,
    delete_from_platforms: bool | list[str] | None = None,
    preserve_analytics: bool | None = None,
    workspace_id: str | None = None,
    post_ids: list[str] | None = None,
    idea_id: str | None = None,
) -> dict[str, Any]:
    """Delete a post from Antwork, and from the social networks too when `delete_from_platforms` is set. Drafts and scheduled posts are removed for good; a published post is hidden but keeps its metrics history unless `preserve_analytics=false`.

    `post_ids` deletes up to 50 with the same options in one call; each
    answers in `posts`, and one that fails does not stop the rest. `idea_id`
    deletes a saved idea instead.

    Args:
        post_id: The post ID to delete.
        delete_from_platforms: True also deletes the live post from every
            platform it was published to, which cannot be undone; a list of
            platform names limits that to those.
            Not TikTok or Instagram, and YouTube only where the channel
            allows it: those answer `platformDeletionNote` for the user.
            Omitted, the live posts stay.
        preserve_analytics: Published posts only; defaults to true.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        post_ids: Several posts to delete, instead of post_id.
        idea_id: A saved idea (from list_posts(status="idea")) to delete instead of a post.
    """
    if idea_id is not None:
        if post_id is not None or post_ids is not None:
            return {"error": "invalid_arguments", "message": "Pass idea_id alone: an idea is deleted on its own."}
        return await _delete_idea(workspace_id, idea_id)
    ids = _dispatch_ids(post_ids, post_id)
    if not ids:
        return {"error": "invalid_arguments", "message": "post_id or post_ids is required."}
    if len(ids) == 1:
        result = await _delete_one(ids[0], delete_from_platforms, preserve_analytics, workspace_id)
        if result.get("error") == _NOT_FOUND["error"] and await _is_idea(workspace_id, ids[0]):
            return {
                "error": "is_an_idea",
                "message": f"{ids[0]} is a saved idea, not a post. To delete it: delete_post(idea_id=\"{ids[0]}\").",
                "ideaId": ids[0],
            }
        return result
    if len(ids) > _MAX_BULK_UPDATE:
        return _too_many_posts(ids, _MAX_BULK_UPDATE, "post_ids", ids=True)
    # "cancel all old Pinterest drafts": agents sent one delete_post call per post.
    rows: list[dict[str, Any]] = []
    for pid in ids:
        out = await _delete_one(pid, delete_from_platforms, preserve_analytics, workspace_id, stamp=False)
        if out.get("error"):
            rows.append({"postId": pid, **{k: v for k, v in out.items() if k not in ("postId", "success")}, "status": "failed"})
        else:
            rows.append({"postId": pid, "status": "deleted",
                         **{k: out[k] for k in ("platformDeletionNote", "platformDeletionUnsupported") if out.get(k)}})
    deleted = sum(1 for r in rows if r["status"] == "deleted")
    payload: dict[str, Any] = {"deletedCount": deleted, "failedCount": len(rows) - deleted, "posts": rows}
    wid = await resolve_workspace_id(workspace_id)
    return await _stamp_connections(payload, wid) if wid else payload


def _platform_deletion_note(post: dict[str, Any], unsupported: list[str]) -> str:
    """What the user hears for the networks a delete could not reach: still live, and where to remove it."""
    names = " and ".join(
        (platform_rules.PLATFORM_MEDIA_RULES.get(p) or {}).get("displayName", p)
        for p in unsupported
    )
    note = (
        f"Antwork cannot delete posts from {names} here. The post is removed "
        f"from Antwork but is still live on {names}; it has to be removed in "
        "that platform's own app."
    )
    if "youtube" in unsupported:
        status = (post.get("platformStatus") or {}).get("youtube") if isinstance(post.get("platformStatus"), dict) else None
        video_id = status.get("postId") if isinstance(status, dict) else None
        link = (
            f"https://studio.youtube.com/video/{quote(str(video_id), safe='')}/edit"
            if video_id
            else "https://studio.youtube.com"
        )
        note += (
            " Deleting a YouTube video needs a permission this channel has not granted Antwork; "
            f"remove it in YouTube Studio ({link})."
        )
    return note


async def _delete_one(
    post_id: str,
    delete_from_platforms: bool | list[str] | None,
    preserve_analytics: bool | None,
    workspace_id: str | None,
    *,
    stamp: bool = True,
) -> dict[str, Any]:
    """One post's delete_post; `stamp=False` for a row of several, stamped once by the caller."""
    post = await asyncio.to_thread(get_post_by_id, post_id)
    user_wid = await resolve_workspace_id(workspace_id)
    if not post:
        return await _post_not_found(post_id, user_wid)
    if not user_wid or post.get("workspaceId") != user_wid:
        return await _post_not_found(post_id, user_wid, post)
    wid = user_wid
    if isinstance(delete_from_platforms, list):
        delete_from_platforms = [_norm_platform(p) for p in delete_from_platforms]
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
        # Instagram and TikTok offer no delete for these connections, and
        # YouTube's needs youtube.force-ssl, which a channel may not have granted
        # (#3669), so the cascade reports them instead of queueing a task
        # that could only fail.
        unsupported = result.get("platformDeletionUnsupported") or []
        if unsupported:
            response["platformDeletionNote"] = _platform_deletion_note(post, unsupported)
        return await _stamp_connections(response, wid) if stamp else response
    except Exception as e:
        if _write_timed_out(e):
            # error-reporting: log-only — the app did not answer in time; the
            # delete may have landed (get_post answers a tombstone if so).
            logger.warning("[MCP delete_post] route timed out: %s", e)
            return {**_WRITE_TIMED_OUT, "postId": post_id}
        logger.error("[MCP delete_post] Error: %s", e, exc_info=True)
        return {"error": f"Failed to delete post {post_id}."}


#: A `platformStatus` entry's statuses that end a publish. `sent_to_app` is a
#: TikTok post sent to the creator's TikTok app (`tiktok_settings:
#: {"sendToApp": true}`): done on Antwork's side, but not published.
_TERMINAL_PUBLISH_STATUSES = ("success", "failed", "sent_to_app")

#: What a post sent to the TikTok app answers, wherever it is reported.
SENT_TO_APP_MESSAGE = (
    "Sent to the user's TikTok app, not published. They open the TikTok app, tap the "
    "notification about the post from Antwork, add a sound, paste the caption if it is a "
    "video (TikTok takes it with photos only) and post it there. Tell the user "
    "exactly that; do not report it as published and do not publish it again."
)

#: A public TikTok post TikTok accepted but has not made public yet
#: (`processing` on its `platformStatus` entry; `TIKTOK_PROCESSING_NOTE` in
#: src/lib/platforms/tiktok/post-url.ts says the same).
TIKTOK_PROCESSING_MESSAGE = (
    "Processing on TikTok: TikTok accepted the post and is still processing or reviewing it, so it has no "
    "link yet and does not appear among the account's TikTok posts. Antwork checks TikTok again and adds the "
    "link once the post is public. It is not failed: do not publish it again. If TikTok refuses it, or has "
    "not made it public a day after the publish, the post turns failed with that reason."
)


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
            and last_status[p].get("status") in _TERMINAL_PUBLISH_STATUSES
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
            elif entry.get("processing") is True:
                out["processingOnTikTok"] = True
                out["message"] = TIKTOK_PROCESSING_MESSAGE
        elif status == "failed":
            if entry.get("errorMessage"):
                out["error"] = entry["errorMessage"]
            if entry.get("actionableAdvice"):
                out["advice"] = entry["actionableAdvice"]
            out["helpUrl"] = help_links.post_failure_help(p, entry.get("errorMessage"), entry.get("actionableAdvice"))
        elif status == "sent_to_app":
            out["message"] = SENT_TO_APP_MESSAGE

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

#: Drafts one `create_post(posts=[...])` writes. Drafting touches no platform
#: and is a quick write per draft in the `drafts` route, so 25 sits far inside its 20s timeout, room for a week or month loaded
#: at once. Sending them
#: is still `_MAX_CAMPAIGN_POSTS` per call.
_MAX_CREATE_POSTS = 25

#: Posts a `campaign_id` dispatch lists, so a refusal past
#: `_MAX_CAMPAIGN_POSTS` can hand back every id in its batches.
_MAX_CAMPAIGN_LISTED = 100

#: Seconds publish_post waits for the platform before answering `pending`.
_PUBLISH_POLL_TIMEOUT = 25.0

RETRY_QUEUED_MESSAGE = (
    "This post had failed to publish. It was requeued and goes out in about "
    "a minute; get_post shows the outcome."
)

#: A send held for approval (Agency, the workspace's `requireApproval`). The
#: Next.js route answers it as a success with `pendingApproval: true` and
#: these words; batch rows reuse them so one post and ten read the same.
PENDING_APPROVAL_MESSAGE = (
    "Sent for approval: this workspace requires a person to approve each post "
    "before it goes out. It is pending approval, not scheduled or published "
    "yet; it goes out once approved in Antwork. Tell the user it is waiting "
    "for approval. Do not send it again."
)


def _pending_approval_entry(post_id: str, answer: Any, platform: str | None = None) -> dict[str, Any] | None:
    """A route's answer as a `pending_approval` row, or None when it was not held."""
    if not (isinstance(answer, dict) and answer.get("pendingApproval")):
        return None
    entry: dict[str, Any] = {
        "postId": post_id,
        "status": "pending_approval",
        "pendingApproval": True,
        "message": answer.get("message") or PENDING_APPROVAL_MESSAGE,
    }
    if platform or answer.get("platform"):
        entry["platform"] = platform or answer.get("platform")
    if answer.get("requestedFor"):
        entry["requestedFor"] = answer["requestedFor"]
    if answer.get("youtubeConsentHeld"):
        # A routine's YouTube post: it waits for the owner's yes in Antwork.
        entry["youtubeConsentHeld"] = True
        if answer.get("approveUrl"):
            entry["approveUrl"] = answer["approveUrl"]
    return entry


# The dispatch guards on the post itself (character limit, text, media, video
# length, TikTok audience) run in the Next.js publish-post / schedule-post /
# retry-post routes (`dispatch-guards.ts`); their refusals come back as
# `InternalRefusal`.

#: The codes those guards answer with, wherever they run. The TikTok two are
#: the route asking for the user's choices on a TikTok post, or TikTok saying
#: the creator cannot post right now.
_GUARD_CODES = frozenset({
    "over_character_limit", "text_required", "media_required",
    "unsupported_media", "video_too_long", "video_too_short", "tiktok_privacy_required",
    "tiktok_choices_needed", "tiktok_creator_unavailable",
    # A Slack post with no channel on an account with no default one.
    "slack_channel_required",
    # The account check (`accountDispatchRefusal`), first in every dispatch route.
    "account_needs_reconnect", "account_pending_payment",
    # A ChatGPT send held until the image its upload never delivered is added
    # (#3555, `awaiting-media.ts`); `media_required` holds carry `awaitingMedia` too.
    "awaiting_media",
})


def _tiktok_settings_by_post(
    tiktok_settings: dict[str, Any] | None,
    post_ids: list[str],
    tiktok_ids: list[str] | None = None,
    accounts: dict[str, Any] | None = None,
) -> dict[str, dict[str, Any]] | dict[str, Any]:
    """`tiktok_settings` per post id, or a refusal.

    Keyed by post id, each post takes its own answers. Flat, the one answer
    covers every TikTok post in the call: a batch whose only TikTok post is
    one of several (agents sent it that way and got `invalid_arguments`,
    2026-10-28/29), a flat `useLast`, and a batch of clips on one TikTok
    account, which the user answers once (#3047: clip channels were asked
    once per video). One answer never spans two TikTok accounts (*accounts*:
    post id to account id): settings are never shared across accounts (Iker,
    2026-10-23). Only routed here: the Next.js route checks each post against
    its creator's live options and refuses one the answer does not fit alone.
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
    # One yes to "your usual settings?": each account's own last answers. And
    # "finish them in the TikTok app": no account's choices are in it.
    if tiktok_ids and (tiktok_settings.get("useLast") is True or tiktok_settings.get("sendToApp") is True):
        return {"byPost": {pid: dict(tiktok_settings) for pid in tiktok_ids}}
    if tiktok_ids is not None and len(tiktok_ids) == 1:
        return {"byPost": {tiktok_ids[0]: tiktok_settings}}
    if tiktok_ids and accounts is not None:
        by_account: dict[str, list[str]] = {}
        for pid in tiktok_ids:
            by_account.setdefault(str(accounts.get(pid) or ""), []).append(pid)
        if len(by_account) == 1:
            return {"byPost": {pid: dict(tiktok_settings) for pid in tiktok_ids}}
        groups = "; ".join(", ".join(ids) for ids in by_account.values())
        return {
            "error": "invalid_arguments",
            "message": (
                f"These TikTok posts are on {len(by_account)} TikTok accounts ({groups}), and one answer "
                "never covers two accounts. Ask the user per account, then send tiktok_settings keyed by "
                "post id: {\"<post_id>\": {privacyLevel, ...}}, each with its account's answer."
            ),
        }
    named = (
        f" The TikTok posts here: {', '.join(tiktok_ids)}." if tiktok_ids else ""
    )
    return {
        "error": "invalid_arguments",
        "message": (
            "With several posts, tiktok_settings is keyed by post id: "
            "{\"<post_id>\": {privacyLevel, ...}}, each with that post's own answers."
            + named
        ),
    }


def _tiktok_accounts(posts: list[dict]) -> dict[str, Any]:
    """Post id to account id, for the TikTok posts among *posts*."""
    return {p["id"]: p.get("accountId") for p in posts if str(p.get("platform") or "").lower() == "tiktok"}


def _is_flat_tiktok(settings: Any) -> bool:
    """Settings themselves (one answer), not keyed by post id."""
    return isinstance(settings, dict) and bool(settings) and not all(isinstance(v, dict) for v in settings.values())


#: How much of each post's caption the consolidated TikTok ask shows.
_TIKTOK_CAPTION_CLIP = 100


def _consolidate_tiktok_choices(
    rows: list[dict[str, Any]], accounts: dict[str, Any] | None = None
) -> dict[str, Any] | None:
    """One ask for a batch's TikTok posts that need the owner's choices, or None.

    A batch of clips refused post by post repeated the whole choices block for
    every video, and the AI asked the user once per video (#3047). With two
    or more posts asking (no settings sent: a post whose sent settings did not
    fit keeps its own `problems`), their rows keep the code and lose the
    block, and the answer gains `tiktokChoicesNeeded`: every post, one
    choices block per TikTok account, and where to send the one answer.
    """
    asking = [
        r for r in rows
        if r.get("error") == "tiktok_choices_needed" and not r.get("problems") and isinstance(r.get("tiktokChoices"), dict)
    ]
    if len(asking) < 2:
        return None
    groups: dict[str, dict[str, Any]] = {}
    for row in asking:
        choices = row["tiktokChoices"]
        creator = choices.get("creator") if isinstance(choices.get("creator"), dict) else {}
        key = str((accounts or {}).get(row.get("postId")) or creator.get("nickname") or "")
        group = groups.get(key)
        if group is None:
            shared = {k: v for k, v in choices.items() if k not in ("preview", "nextStep", "videoDurationSec")}
            group = groups[key] = {"creator": creator.get("nickname"), "posts": [], "tiktokChoices": shared}
        preview = choices.get("preview") if isinstance(choices.get("preview"), dict) else {}
        entry: dict[str, Any] = {"postId": row.get("postId"), "text": _clip_caption(preview.get("text"))}
        # A photo post is asked comments only: the block shown is a video's when
        # the batch has one, and the photo posts say what they do not take.
        interactions = choices.get("interactions") or []
        if len(interactions) > len(group["tiktokChoices"].get("interactions") or []):
            group["tiktokChoices"]["interactions"] = interactions
        if interactions and not any(i.get("key") == "allowDuet" for i in interactions):
            entry["photoPost"] = True
        if choices.get("videoDurationSec"):
            entry["videoDurationSec"] = choices["videoDurationSec"]
        group["posts"].append(entry)
        row.pop("tiktokChoices", None)
        row["message"] = "Needs the account owner's TikTok choices: see tiktokChoicesNeeded."
    post_ids = [r.get("postId") for r in asking]
    one = len(groups) == 1
    reuse = all("lastUsed" in g["tiktokChoices"] for g in groups.values())
    photo_posts = [bool(p.get("photoPost")) for g in groups.values() for p in g["posts"]]
    interactions_keys = "allowComment" if all(photo_posts) else "allowComment, allowDuet, allowStitch"
    answer = (
        "tiktok_settings keyed by post id, each post with that one answer; the ones marked `photoPost` go without "
        "allowDuet and allowStitch, which TikTok does not have on photos"
        if one and any(photo_posts) and not all(photo_posts)
        else f"one flat tiktok_settings {{privacyLevel, {interactions_keys}, commercialContent: "
        "{enabled, yourBrand, brandedContent}, userConsented: true}: it covers every one of them"
        if one
        else "tiktok_settings keyed by post id, each post with its account's answer (one answer never covers two accounts)"
    )
    next_step = (
        f"{len(asking)} TikTok posts need the account owner's choices"
        + ("" if one else f", on {len(groups)} TikTok accounts")
        + ". Show the user every post listed in `accounts` (its caption) and the creator, then ask ONCE"
        + ("" if one else " per account")
        + ": who can see them (no default), each interaction (off unless they turn it on), the commercial "
        "disclosure, and the declaration with its links. Their answer is for all the posts listed; say so. "
        f"Call again with the same posts and {answer}. A post the answer does not fit is refused alone. "
        "Never pick for them."
    )
    if reuse:
        next_step += (
            " Each account has last-used settings (`lastUsed.summary`): one question instead, \"post all of them "
            "with your usual settings?\", and a yes is tiktok_settings={\"useLast\": true, \"userConsented\": true}."
        )
    next_step += " With no person in this conversation (an automation), stop: the owner chooses them in Antwork."
    return {"postIds": post_ids, "accounts": list(groups.values()), "nextStep": next_step}


def _clip_caption(text: Any) -> str:
    text = text if isinstance(text, str) else ""
    return text if len(text) <= _TIKTOK_CAPTION_CLIP else text[: _TIKTOK_CAPTION_CLIP - 1].rstrip() + "…"


def _with_tiktok_ask(payload: dict[str, Any], accounts: dict[str, Any] | None = None) -> dict[str, Any]:
    """*payload* with its posts' TikTok asks consolidated (`_consolidate_tiktok_choices`)."""
    rows = payload.get("posts")
    if isinstance(rows, list):
        ask = _consolidate_tiktok_choices(rows, accounts)
        if ask:
            payload["tiktokChoicesNeeded"] = ask
    return payload


def _await_media_extra() -> dict[str, Any]:
    """ChatGPT's sends wait for an image that never reached Antwork (#3555, `awaiting-media.ts`)."""
    return {"await_media": True} if _calling_from_chatgpt() else {}


#: The user's yes to YouTube posts in this tool call (`youtube_consent`), by
#: post id: what Next.js records as the channel owner's consent with source
#: `chat` (`src/lib/platforms/youtube/consent.ts`). Set at the entry of
#: publish_post and schedule_post, to a map or to {}, so it never outlives the call.
_youtube_consent_scope: ContextVar[dict[str, dict[str, Any]]] = ContextVar("youtube_consent_scope", default={})

_YOUTUBE_CONSENT_SHAPE = (
    'youtube_consent is {"userConsented": true, "postIds": [...]}: the YouTube posts the user said yes to '
    "in this conversation, after seeing each one's summary (`youtubeConsentNeeded`)."
)


def _youtube_consent_by_post(youtube_consent: Any, post_ids: list[str]) -> dict[str, Any]:
    """`{"byPost": {post_id: consent}}` for the posts the user's yes names, or a refusal.

    A yes covers only the posts it names (one post in the call may leave
    `postIds` out). There is no reuse: no `useLast`, no default, no "same as
    last time"; every YouTube version gets its own yes.
    """
    if youtube_consent is None:
        return {"byPost": {}}
    if not isinstance(youtube_consent, dict):
        return {"error": "invalid_arguments", "message": _YOUTUBE_CONSENT_SHAPE}
    if "useLast" in youtube_consent or "use_last" in youtube_consent:
        return {
            "error": "invalid_arguments",
            "message": "YouTube has no reuse of an earlier yes: each upload is approved for itself. " + _YOUTUBE_CONSENT_SHAPE,
        }
    if youtube_consent.get("userConsented", youtube_consent.get("user_consented")) is not True:
        return {"byPost": {}}
    named = youtube_consent.get("postIds", youtube_consent.get("post_ids"))
    if named is None and not post_ids:
        # A campaign's posts are known once it is read; the call sets the scope again then.
        return {"byPost": {}}
    if named is None and len(post_ids) == 1:
        named = list(post_ids)
    if not isinstance(named, list) or not all(isinstance(p, str) for p in named):
        return {"error": "invalid_arguments", "message": _YOUTUBE_CONSENT_SHAPE}
    covered = [pid for pid in post_ids if pid in set(named)]
    answer = {"userConsented": True, "client": client_surface(get_client_name()), "batchSize": len(covered)}
    return {"byPost": {pid: dict(answer) for pid in covered}}


def _enter_youtube_consent(youtube_consent: Any, post_ids: list[str]) -> dict[str, Any] | None:
    """Set this call's YouTube consent scope; a refusal to return when the argument is malformed."""
    resolved = _youtube_consent_by_post(youtube_consent, post_ids)
    if "error" in resolved:
        _youtube_consent_scope.set({})
        return resolved
    _youtube_consent_scope.set(resolved["byPost"])
    return None


def _youtube_consent_extra(post_id: str) -> dict[str, Any]:
    consent = _youtube_consent_scope.get().get(post_id)
    return {"youtube_consent": consent} if consent else {}


def _consolidate_youtube_consent(rows: list[dict[str, Any]]) -> dict[str, Any] | None:
    """One ask for every YouTube post of a batch that waits for the owner's yes, or None.

    Each refused row keeps its code and loses its own block; the answer gains
    `youtubeConsentNeeded` with every post's summary, so the user approves
    them in one answer, each post named.
    """
    asking = [
        r for r in rows
        if r.get("error") == "youtube_consent_needed" and isinstance(r.get("youtubeConsentNeeded"), dict)
    ]
    if not asking:
        return None
    posts: list[Any] = []
    for row in asking:
        block = row.pop("youtubeConsentNeeded")
        posts.extend(block.get("posts") or [])
        row["message"] = (
            "Waits for the channel owner's yes, in this conversation or in Antwork at `approveUrl`: "
            "see youtubeConsentNeeded."
        )
    post_ids = [r.get("postId") for r in asking if r.get("postId")]
    first_url = next((p.get("approveUrl") for p in posts if isinstance(p, dict) and p.get("approveUrl")), None)
    approve_url = f"{first_url.split('posts=')[0]}posts={','.join(post_ids)}" if first_url else None
    return {
        "postIds": post_ids,
        "posts": posts,
        "approveUrl": approve_url,
        "answer": 'youtube_consent={"userConsented": true, "postIds": [...]} with the posts the user said yes to',
    }


def _with_youtube_ask(payload: dict[str, Any]) -> dict[str, Any]:
    """*payload* with its posts' YouTube consent asks in one block (`_consolidate_youtube_consent`)."""
    rows = payload.get("posts")
    if isinstance(rows, list):
        ask = _consolidate_youtube_consent(rows)
        if ask:
            payload["youtubeConsentNeeded"] = ask
            payload.setdefault("message", YOUTUBE_CONSENT_MESSAGE)
    return payload


#: What a YouTube send without the owner's yes answers (`consent-message.ts` words the route's own).
YOUTUBE_CONSENT_MESSAGE = (
    "Uploading to YouTube needs the channel owner's yes for each video. `youtubeConsentNeeded` lists every "
    "post with its summary (video, title, description start, visibility, made for kids, altered or synthetic "
    "content, playlist, time); the user's yes to them, given in this conversation, goes back as "
    'youtube_consent={"userConsented": true, "postIds": [...]}. Or the owner approves them in Antwork at '
    "`approveUrl`, which works in every AI app, also one whose tools have no `youtube_consent`; approving there "
    "sends each post at the time saved on it, or right away when none is still ahead. A yes is never inferred "
    "or given for the user."
)


async def _queue_publish(wid: str, post_id: str, settings: dict[str, Any] | None) -> Any:
    extra: dict[str, Any] = {"tiktok_settings": settings} if settings is not None else {}
    extra.update(_await_media_extra())
    extra.update(_youtube_consent_extra(post_id))
    return await asyncio.to_thread(
        nextjs_client.publish_post, wid, post_id, actor_id=get_user_id(), **extra
    )


async def _queue_schedule(
    wid: str,
    post_id: str,
    scheduled_for: str,
    settings: dict[str, Any] | None,
    moving_post_ids: list[str] | None = None,
) -> Any:
    extra: dict[str, Any] = {"tiktok_settings": settings} if settings is not None else {}
    if moving_post_ids:
        extra["moving_post_ids"] = moving_post_ids
    extra.update(_await_media_extra())
    extra.update(_youtube_consent_extra(post_id))
    return await asyncio.to_thread(
        nextjs_client.schedule_post, wid, post_id, scheduled_for, actor_id=get_user_id(), **extra
    )


def _is_next_slot(value: str | None) -> bool:
    """`scheduled_for="next_slot"`: the account's next free posting slot, resolved by Next."""
    return isinstance(value, str) and value.strip().lower() == "next_slot"


def _is_guard_refusal(entry: dict[str, Any]) -> bool:
    return entry.get("status") == "refused" and entry.get("error") in _GUARD_CODES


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


def _schedule_entry_field(entry: Any, snake: str) -> Any:
    """One field of a `schedules` entry, snake_case or camelCase."""
    if not isinstance(entry, dict):
        return None
    for key, value in entry.items():
        if _camel_to_snake(str(key)) == snake:
            return value
    return None


async def _confirm_send(
    action: str,
    *,
    ids: list[str],
    campaign_id: str | None,
    workspace_id: str | None,
    scheduled_for: str | None = None,
    schedules: Any = None,
) -> Any:
    """The confirmation form before a send, where the client can show one (app/mcp/confirm.py).

    None: go ahead (no form here, or the user approved it). Otherwise the
    answer to return as is: the form itself (`input_required`), or the
    user's decline. Posts it cannot find are left to the send, which reports
    them as it always has.
    """
    if not confirm.form_available() or nextjs_client.routine_scope.get():
        return None
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return None
    if isinstance(schedules, list):
        targets = [
            (str(_schedule_entry_field(e, "post_id") or ""), _schedule_entry_field(e, "scheduled_for") or scheduled_for)
            for e in schedules[:_MAX_SCHEDULES]
        ]
    else:
        target_ids = list(ids)
        if campaign_id and not target_ids:
            listed = await asyncio.to_thread(
                get_workspace_posts, wid, limit=_MAX_CAMPAIGN_LISTED, campaign_id=campaign_id
            )
            target_ids = [p["id"] for p in listed]
        targets = [(pid, scheduled_for) for pid in target_ids[:_MAX_CAMPAIGN_POSTS]]
    targets = [(pid, when) for pid, when in targets if pid]
    fetched = await asyncio.gather(*[asyncio.to_thread(get_post_by_id, pid) for pid, _ in targets])
    items: list[confirm.Item] = []
    for (pid, when), post in zip(targets, fetched):
        if not post or post.get("workspaceId") != wid:
            continue
        platform = str(post.get("platform") or "")
        rules = platform_rules.PLATFORM_MEDIA_RULES.get(platform) or {}
        items.append(
            confirm.Item(
                post_id=pid,
                platform=rules.get("displayName") or platform or "a network",
                text=str(post.get("text") or ""),
                when=None if action == "publish" else (str(when) if when else None),
            )
        )
    return confirm.ask(action, items)


async def _single_target(
    post_id: str, workspace_id: str | None, preloaded: dict | None = None
) -> tuple[dict, str] | dict[str, Any]:
    """`(post, wid)` for a single-post dispatch, or the not-found refusal (*preloaded*: the post as already read)."""
    post = preloaded if preloaded is not None else await asyncio.to_thread(get_post_by_id, post_id)
    user_wid = await resolve_workspace_id(workspace_id)
    # A missing post too: a draft the web app sent and replaced names its new
    # post, at the moment the AI tries to send the old one (#3010).
    if not post or not user_wid or post.get("workspaceId") != user_wid:
        return await _post_not_found(post_id, user_wid, post or None)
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
            get_workspace_posts, wid, limit=_MAX_CAMPAIGN_LISTED, campaign_id=campaign_id
        )
        ids = [p["id"] for p in listed]
        if not ids:
            return {"error": f"No posts found for campaign {campaign_id!r} in this workspace."}

    if not ids:
        return {"error": "Pass post_ids (or post_id), or a campaign_id whose posts to act on."}
    if len(ids) > _MAX_CAMPAIGN_POSTS:
        note = "These are the campaign's posts: pass each batch as `post_ids`." if campaign_id and not post_ids else ""
        return _too_many_posts(ids, _MAX_CAMPAIGN_POSTS, "post_ids", ids=True, note=note)

    fetched = await asyncio.gather(*[asyncio.to_thread(get_post_by_id, pid) for pid in ids])
    posts: list[dict] = []
    failures: list[dict] = []
    for pid, post in zip(ids, fetched):
        if not post or post.get("workspaceId") != wid:
            # The single-post answer, per entry: a replaced draft names its new
            # post, a post in the caller's other workspace names that workspace.
            answer = await _post_not_found(pid, wid, post or None)
            status = "replaced" if answer.get("error") == "post_replaced" else "not_found"
            failures.append({**answer, "postId": pid, "status": status})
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
            and statuses[pid][platform].get("status") in _TERMINAL_PUBLISH_STATUSES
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
    try:
        queued = await asyncio.to_thread(
            nextjs_client.retry_post, wid, post_id, actor_id=get_user_id(), **_youtube_consent_extra(post_id)
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A plan limit declining a
        # request is a product outcome, not a defect; the payload is the answer.
        return {**refusal.payload, "postId": post_id}
    except Exception as e:
        logger.error("[MCP publish_post retry] Error: %s", e, exc_info=True)
        return {"error": f"Failed to retry post {post_id}."}
    held = _pending_approval_entry(post_id, queued, post.get("platform"))
    if held:
        return held
    return {
        **(queued if isinstance(queued, dict) else {}),
        "postId": post_id,
        "status": "scheduled",
        "retried": True,
        "message": RETRY_QUEUED_MESSAGE,
    }


def _copy_youtube_extras(answer: Any, entry: dict[str, Any]) -> None:
    """A YouTube post's playlist or captions the publisher will skip (#3460): the route's note, onto `entry`."""
    if isinstance(answer, dict) and answer.get("youtubeExtrasNote"):
        for key in ("youtubeExtrasNote", "youtubeExtrasSkipped"):
            if answer.get(key):
                entry[key] = answer[key]


def _copy_first_comment_note(answer: Any, entry: dict[str, Any]) -> None:
    """A first comment that will not post (Free, no comment permission #3371, or not available yet #493): the route's note, onto `entry`."""
    if isinstance(answer, dict) and answer.get("firstCommentNote"):
        for key in ("firstCommentNote", "upgradeUrl", "reconnectUrl"):
            if answer.get(key):
                entry.setdefault(key, answer[key])


#: Keys only a `pending` publish answer carries; a settled task answer drops them.
_PENDING_KEYS = ("pending", "message", "checkAfterSeconds")


def _pending_publishes(answer: dict[str, Any]) -> dict[str, str]:
    """`{postId: platform}` for each post a publish_post answer reports as still publishing."""
    if not isinstance(answer, dict) or not answer.get("pending"):
        return {}
    if isinstance(answer.get("posts"), list):
        return {
            str(e["postId"]): str(e["platform"])
            for e in answer["posts"]
            if isinstance(e, dict) and e.get("status") == "pending" and e.get("postId") and e.get("platform")
        }
    platforms = answer.get("platforms") if isinstance(answer.get("platforms"), dict) else {}
    pid = answer.get("postId")
    return {
        str(pid): str(platform)
        for platform, detail in platforms.items()
        if pid and isinstance(detail, dict) and detail.get("status") == "pending"
    }


async def _publish_answer(answer: dict[str, Any]) -> dict[str, Any]:
    """publish_post's answer; for a task-capable client, a task when posts are still publishing.

    The answer itself is unchanged: the task stores it, and the call returns
    the task handle in its place (app/mcp/tasks.py). Everyone else, and a task
    that could not be stored, gets this `pending` answer as before.
    """
    if not tasks.task_available():
        return answer
    pending = _pending_publishes(answer)
    if pending:
        await tasks.offer("publish_post", get_user_id(), answer, pending)
    return answer


async def _settle_publish_task(answer: dict[str, Any], pending: dict[str, str]) -> tuple[dict[str, Any] | None, int]:
    """The stored answer with each pending post's outcome, once none is still publishing.

    Reads the posts themselves: their `platformStatus` is the outcome, so the
    task holds no copy of it.
    """
    posts = await asyncio.gather(*[asyncio.to_thread(get_post_by_id, pid) for pid in pending])
    outcomes: dict[str, tuple[str, dict[str, Any], list[str]]] = {}
    still = 0
    for (pid, platform), post in zip(pending.items(), posts):
        formatted, urls = _format_publish_results((post or {}).get("platformStatus") or {}, [platform])
        detail = formatted.get(platform) or {"status": "pending"}
        if detail.get("status") not in _TERMINAL_PUBLISH_STATUSES:
            still += 1
        outcomes[pid] = (platform, detail, urls)
    if still:
        return None, still

    settled = json.loads(json.dumps(answer))
    for key in _PENDING_KEYS:
        settled.pop(key, None)
    # The pending hint's instruction ("do not call publish_post again ...") no longer applies.
    if "publish_post again" in str(settled.get("nextStep") or ""):
        settled.pop("nextStep", None)
    if isinstance(settled.get("posts"), list):
        urls_all = list(settled.get("urls") or [])
        for entry in settled["posts"]:
            if not isinstance(entry, dict) or entry.get("postId") not in outcomes:
                continue
            platform, detail, urls = outcomes[entry["postId"]]
            entry.pop("checkAfterSeconds", None)
            entry.update(detail)
            urls_all.extend(u for u in urls if u not in urls_all)
        published = [e for e in settled["posts"] if isinstance(e, dict) and e.get("status") == "success"]
        in_app = [e for e in settled["posts"] if isinstance(e, dict) and e.get("status") == "sent_to_app"]
        settled["publishedCount"] = len(published)
        if in_app:
            settled["sentToAppCount"] = len(in_app)
        settled["success"] = bool(published) or bool(in_app) or bool(settled.get("pendingApprovalCount")) or any(
            isinstance(e, dict) and e.get("retried") for e in settled["posts"]
        )
        if urls_all:
            settled["urls"] = urls_all
    else:
        for pid, (platform, detail, urls) in outcomes.items():
            settled.setdefault("platforms", {})[platform] = detail
            if urls and not settled.get("url"):
                settled["url"] = urls[0]
    return settled, 0


def _tool_result_json(tool_name: str, answer: dict[str, Any]) -> dict[str, Any]:
    """*answer* as the `CallToolResult` the tool itself would have returned, in wire form."""
    from mcp_types import CallToolResult, TextContent

    tool = mcp._tool_manager.get_tool(tool_name)
    if tool is not None:
        converted = tool.fn_metadata.convert_result(answer)
    else:
        converted = CallToolResult(content=[TextContent(type="text", text=json.dumps(answer))], structured_content=answer)
    return converted.model_dump(by_alias=True, exclude_none=True, mode="json")


async def _publish_single(
    post: dict, wid: str, tiktok_settings: dict[str, Any] | None = None
) -> dict[str, Any]:
    """publish_post for one post: dispatch, then wait for the platform."""
    post_id = post["id"]
    if post.get("status") == "failed":
        return await _stamp_connections(await _retry_failed(post, wid), wid)

    # The route refuses what the platform is guaranteed to reject (a dead
    # token or an unpaid account first, then over the limit, no copy, missing
    # media) before anything queues, so the model never reports a success it
    # did not get.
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

    # Held for approval: nothing was queued, so there is nothing to wait for.
    held = _pending_approval_entry(post_id, queue_result, post.get("platform"))
    if held:
        held.update(_post_links(wid, post_id))
        return await _stamp_connections(held, wid)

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
        response["message"] = "Publish is still in progress; it finishes on its own."
        response.update(publish_timing.pending_publish_hint(post, elapsed_seconds=_PUBLISH_POLL_TIMEOUT))
    if isinstance(queue_result.get("xUsage"), dict):
        # At 80% of the X fair-use ceiling or past it (#2725): tell the user once.
        response["xUsage"] = queue_result["xUsage"]
    _copy_youtube_extras(queue_result, response)
    _copy_first_comment_note(queue_result, response)
    if per_platform.get(target_platform, {}).get("status") == "sent_to_app":
        response.update(sentToApp=True, published=False, message=SENT_TO_APP_MESSAGE)
    if per_platform.get(target_platform, {}).get("status") == "success":
        response = await _with_first_publish_offers(response, wid, [post_id])
    return await _stamp_connections(response, wid)


@mcp.tool(annotations=_annot("Publish posts now", destructive=True, open_world=True))
@requires("publish")
async def publish_post(
    post_ids: list[str] | None = None,
    campaign_id: str | None = None,
    post_id: str | None = None,
    workspace_id: str | None = None,
    tiktok_settings: dict[str, Any] | None = None,
    routine_id: str | None = None,
    youtube_consent: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Publish one post, several, or every version of one now, and wait for the platforms to answer (about half a minute).

    The post goes live in public on the account's social network at once, so
    this is for a post the user has approved. A post whose earlier publish failed is retried (requeued about a minute
    out, `retried: true`). Every post first passes the same checks: character
    limit, required media and settings, a connected account. One post answers
    with its live `url`; several come back per post in `posts` with
    `publishedCount`, and a post that cannot go is reported on its own while
    the rest still publish (at most 10 per call). Still processing answers
    `pending` with `checkAfterSeconds`, when get_post has its outcome. A TikTok post answers
    `tiktok_choices_needed` until the user has answered each choice; the
    answers are the user's, never the AI's. A YouTube post answers
    `youtube_consent_needed` with `youtubeConsentNeeded` (every YouTube post of
    the call, each with its video, title, description start, visibility, made
    for kids, altered or synthetic content, playlist and time) until the user,
    shown that summary, says yes in this conversation; their yes is
    `youtube_consent` and is recorded per post. A later change to the video,
    title, description, visibility, made for kids or disclosure asks again. A
    routine run never uploads to YouTube: its YouTube posts wait for the owner
    in Antwork (`pending_approval`, `approveUrl`).

    Args:
        post_ids: The posts to publish.
        campaign_id: Every version of one post (its `campaignId` from create_post) instead.
        post_id: One post; the same as `post_ids=[post_id]`.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        tiktok_settings: A TikTok post's settings, as the user answered the
            `tiktokChoices` an earlier call returned: {privacyLevel, allowComment,
            allowDuet, allowStitch, commercialContent: {enabled, yourBrand,
            brandedContent}, userConsented: true}, or {useLast: true,
            userConsented: true} once the user said yes to the `lastUsed`
            settings offered, or {sendToApp: true} when the user wants to
            finish it in their TikTok app (add a sound there): a video goes
            there without its caption, photos with it, no choice is asked, and
            the post ends `sent_to_app` / `waiting_in_app`, not published. A
            photo post takes no allowDuet or allowStitch. Flat, one answer
            covers every TikTok post in the call on one account; keyed by
            post id otherwise. Only the user's own answers, for the posts
            they were shown.
        routine_id: The Autopilot routine this run is for: its mode decides whether it may schedule or publish.
        youtube_consent: The user's yes, in this conversation, to the YouTube
            posts whose summary they were shown: {"userConsented": true,
            "postIds": [...]} naming each post they approved (one post may
            leave postIds out). Only the user's own yes; there is no reuse of
            an earlier one.
    """
    _enter_routine(routine_id)
    ids = _dispatch_ids(post_ids, post_id)
    bad_consent = _enter_youtube_consent(youtube_consent, ids)
    if bad_consent:
        return bad_consent
    asked = await _confirm_send("publish", ids=ids, campaign_id=campaign_id, workspace_id=workspace_id)
    if asked is not None:
        return asked
    if len(ids) == 1 and not campaign_id:
        target = await _single_target(ids[0], workspace_id)
        if isinstance(target, dict):
            return target
        tiktok = _tiktok_settings_by_post(tiktok_settings, ids)
        if "error" in tiktok:
            return tiktok
        return await _publish_answer(await _publish_single(*target, tiktok.get("byPost", {}).get(ids[0])))

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    resolved = await _resolve_campaign_targets(wid, ids, campaign_id)
    if isinstance(resolved, dict):
        return resolved
    posts, results = resolved
    bad_consent = _enter_youtube_consent(youtube_consent, [p["id"] for p in posts])
    if bad_consent:
        return bad_consent
    tiktok_accounts = _tiktok_accounts(posts)
    tiktok = _tiktok_settings_by_post(
        tiktok_settings,
        [p["id"] for p in posts],
        list(tiktok_accounts),
        tiktok_accounts,
    )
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
        dispatchable.append(post)
        early.append(post["id"])

    async def _queue(post: dict) -> dict[str, Any]:
        try:
            answer = await _queue_publish(wid, post["id"], tiktok_by_post.get(post["id"]))
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — refusal tier, same as a single publish.
            return {"postId": post["id"], "status": "refused", **refusal.payload}
        except Exception as e:
            logger.error("[MCP publish_post batch] Error: %s", e, exc_info=True)
            return {"postId": post["id"], "status": "failed", "error": "Failed to publish."}
        if isinstance(answer, dict) and isinstance(answer.get("xUsage"), dict):
            x_usage.append(answer["xUsage"])
        held = _pending_approval_entry(post["id"], answer, post.get("platform"))
        if not held and isinstance(answer, dict):
            answers_by_post[post["id"]] = answer
        return held or {"postId": post["id"], "status": "queued"}

    # The owner's X ceiling warning (#2725), once for the call: it is per owner, not per post.
    x_usage: list[dict[str, Any]] = []
    # Each queued post's route answer: its notes on what the publish will skip (#3460, #493).
    answers_by_post: dict[str, dict[str, Any]] = {}
    queued = list(await asyncio.gather(*[_queue(p) for p in dispatchable]))
    queued = _place_guard_refusals(results, early, queued)
    by_id = {p["id"]: p for p in dispatchable}
    live = {r["postId"]: by_id[r["postId"]].get("platform") or "" for r in queued if r["status"] == "queued"}
    live = {pid: platform for pid, platform in live.items() if platform}

    statuses = await _wait_for_campaign_completion(live) if live else {}

    urls: list[str] = []
    pending = False
    check_after = 0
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
            hint = publish_timing.pending_publish_hint(by_id[pid], elapsed_seconds=_PUBLISH_POLL_TIMEOUT)
            detail["checkAfterSeconds"] = hint["checkAfterSeconds"]
            check_after = max(check_after, hint["checkAfterSeconds"])
        urls.extend(u for u in post_urls if u not in urls)
        published_entry = {"postId": pid, "platform": platform, **detail}
        _copy_youtube_extras(answers_by_post.get(pid), published_entry)
        _copy_first_comment_note(answers_by_post.get(pid), published_entry)
        results.append(published_entry)

    published = [r for r in results if r.get("status") == "success"]
    held = [r for r in results if r.get("status") == "pending_approval"]
    # In the user's TikTok app to finish there: sent, never counted as published.
    in_app = [r for r in results if r.get("status") == "sent_to_app"]
    payload: dict[str, Any] = {
        "success": bool(published) or bool(held) or bool(in_app) or any(r.get("retried") for r in results),
        "publishedCount": len(published),
        "posts": results,
    }
    if x_usage:
        payload["xUsage"] = max(x_usage, key=lambda u: u.get("posts", 0))
    if held:
        payload["pendingApprovalCount"] = len(held)
    if in_app:
        payload["sentToAppCount"] = len(in_app)
    if campaign_id:
        payload["campaignId"] = campaign_id
    if urls:
        payload["urls"] = urls
    if pending:
        payload["pending"] = True
        payload["message"] = "At least one post is still publishing; each finishes on its own."
        payload["checkAfterSeconds"] = check_after
        payload["nextStep"] = (
            "Do not call publish_post again, and do not poll. Tell the user they are going out, then "
            f"check once after about {check_after} seconds (checkAfterSeconds) with get_post(post_ids=[...]) "
            f"for the posts still `pending`. {publish_timing.NOT_STUCK}"
        )
    payload = _with_tiktok_ask(payload, tiktok_accounts)
    payload = _with_youtube_ask(payload)
    payload = await _with_first_publish_offers(payload, wid, [r["postId"] for r in published])
    return await _publish_answer(await _stamp_connections(payload, wid))


async def _schedule_single(
    post: dict,
    wid: str,
    scheduled_for: str,
    tiktok_settings: dict[str, Any] | None = None,
    moving_post_ids: list[str] | None = None,
) -> dict[str, Any]:
    """schedule_post for one post: guards, then the Next.js schedule endpoint."""
    post_id = post["id"]
    # Scheduling a post that cannot publish only moves the failure to a time
    # when nobody is watching, so the route checks the account first. The
    # token could still die before the time; the check catches the common
    # "scheduling to the broken account" case.
    try:
        result = await _queue_schedule(wid, post_id, scheduled_for, tiktok_settings, moving_post_ids)
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — refusal tier. A plan limit declining a
        # request is a product outcome, not a defect; the payload is the answer.
        # Re-emit it so the model reports the real reason instead of retrying.
        refused = {**refusal.payload, "postId": post_id}
        # A dispatch guard answered by the route reads as it did from here.
        return await _stamp_connections(refused, wid) if refused.get("error") in _GUARD_CODES else refused
    except nextjs_client.InternalServerError as e:
        if 400 <= e.status_code < 500:
            # error-reporting: log-only — the route declined in a sentence (a
            # 4xx with no code); relaying it beats a generic failure the model
            # can only answer by retrying.
            logger.warning("[MCP schedule_post] route refused (%s): %s", e.status_code, e)
            return {**await _relayed_refusal({"error": str(e)}, post_id, wid), "postId": post_id}
        if _write_timed_out(e):
            # error-reporting: log-only — the app did not answer in time; the
            # schedule may have landed, which the answer tells the model to check.
            logger.warning("[MCP schedule_post] route timed out: %s", e)
            return {**_WRITE_TIMED_OUT, "postId": post_id}
        logger.error("[MCP schedule_post] Error: %s", e, exc_info=True)
        return {"error": f"Failed to schedule post {post_id} for {scheduled_for}."}
    except Exception as e:
        logger.error("[MCP schedule_post] Error: %s", e, exc_info=True)
        return {"error": f"Failed to schedule post {post_id} for {scheduled_for}."}
    payload = result if isinstance(result, dict) else {"result": result}
    payload.update(_post_links(wid, post_id))
    return await _stamp_connections(payload, wid)


_ROUTINE_ACTIONS = ("list", "get", "create", "update", "pause", "resume", "delete", "run_now")
_ROUTINE_READS = ("list", "get")


def _routine_cadence(cadence: dict[str, Any]) -> dict[str, Any]:
    """The tool's snake_case cadence as the engine's: weekly days, or every N days."""
    kind = str(cadence.get("kind") or "").strip().lower()
    out: dict[str, Any] = {"time": cadence.get("time"), "timezone": cadence.get("timezone")}
    if kind in ("every_n_days", "interval"):
        out["kind"] = "interval"
        out["everyDays"] = cadence.get("every_days", cadence.get("n", cadence.get("everyDays")))
    else:
        out["kind"] = kind or "weekly"
        out["days"] = cadence.get("days")
    return out


#: Keys of a Claude routine's API trigger. A Claude token is Anthropic's
#: credential, so it never travels through a tool call: the user pastes it on
#: the routine's page in Antwork, which sends it only to api.anthropic.com
#: (`src/lib/routines/trigger.ts`).
_CLAUDE_TRIGGER_KEYS = ("token", "fire_url", "fireUrl")

_CLAUDE_TRIGGER_IN_WEB_APP: dict[str, Any] = {
    "error": "claude_trigger_set_in_antwork",
    "message": (
        "This tool does not take a Claude routine's trigger URL or token. The user connects "
        "their Claude routine themselves, on the routine's page in Antwork (Runs from: Claude "
        "routine), where the token is pasted and stored sealed."
    ),
    "nextStep": (
        "The routine saves with another trigger (own_scheduler is the default), and its "
        "`autopilotUrl` is the page where the user switches it to their Claude routine. "
        "A token pasted into the chat is not needed here."
    ),
}


def _routine_trigger(trigger: dict[str, Any]) -> dict[str, Any] | None:
    """The tool's trigger as the engine's, or None for one only the web app sets.

    A Claude routine trigger needs the user's Claude token, which this tool
    does not accept (`_CLAUDE_TRIGGER_KEYS`). A routine that already runs from
    Claude keeps its trigger when `trigger` is left out.
    """
    kind = trigger.get("kind")
    if kind == "claude_routine" or any(trigger.get(k) is not None for k in _CLAUDE_TRIGGER_KEYS):
        return None
    return {"kind": kind}


@mcp.tool(annotations=_annot("Manage Autopilot routines", destructive=True, open_world=True))
@requires("read")
async def manage_routine(
    action: str,
    routine_id: str | None = None,
    name: str | None = None,
    brief: str | None = None,
    account_ids: list[str] | None = None,
    cadence: dict[str, Any] | None = None,
    mode: str | None = None,
    max_posts_per_run: int | None = None,
    trigger: dict[str, Any] | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Autopilot: list, create, change, pause, delete or start the routines an AI runs on a schedule (e.g. "every Monday at 9, write 2 posts about X and schedule them").

    action: list | get | create | update | pause | resume | delete | run_now.
    list and get only read. create needs name (1-80 characters), brief (what
    each run posts, 1-2000 characters: the topic, count and tone), account_ids and cadence;
    mode defaults to "draft" (drafts for the user's approval); update takes any of them.
    delete removes the routine for good, not the posts it made; run_now starts a run at once.
    In mode "schedule" or "publish" a routine's runs send posts to the social
    networks without the user approving each one. Every answer carries the routine's
    `sentence` (the routine in one line), `setup` and `autopilotUrl`.

    Who starts each run (`trigger.kind`):
    - own_scheduler (default): the AI's own scheduled task runs it.
      `setup.prompt` is the text of that recurring task (ChatGPT Tasks, Grok
      Automations, Claude Code /schedule…); `setup.steps` says where it goes.
    - claude_routine: Antwork starts the user's Claude routine. It is
      set only in Antwork: the user pastes that routine's trigger URL and
      token on the routine's page (`autopilotUrl`), and this tool takes
      neither.
    - chatgpt_events: Antwork sends `routine.due`; `setup.prompt` is the text
      that subscribes a chat to it. ChatGPT Work chats only; any other client
      (Codex included) cannot subscribe and uses own_scheduler.
    - webhook: `routine.due` to the workspace's webhook endpoints (paid plans).

    Args:
        routine_id: For every action but list and create.
        cadence: {"kind": "weekly", "days": [1..7] (1 = Monday), "time": "09:00",
            "timezone": "Europe/Madrid"} or {"kind": "every_n_days", "every_days": 2,
            "time", "timezone"}.
        mode: "draft" (drafts for the user's approval), or "schedule" / "publish" (runs send posts on their own), as the user chose when setting it up.
        max_posts_per_run: Most posts one run may make (default 3).
        trigger: {"kind": "own_scheduler" | "chatgpt_events" | "webhook"}. Omit to keep the current one.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    act = (action or "").strip().lower()
    if act not in _ROUTINE_ACTIONS:
        return {"error": "invalid_arguments", "message": f"action must be one of {', '.join(_ROUTINE_ACTIONS)}."}
    if act not in _ROUTINE_READS:
        # A routine makes, schedules or publishes posts on its own: the send scope.
        require_scope("publish")
    if act not in ("list", "create") and not routine_id:
        return {
            "error": "invalid_arguments",
            "message": "routine_id is required for this action.",
            "nextStep": 'Call manage_routine(action="list") for the ids.',
        }
    # A named routine says which workspace it is for (#3033); list and create do not.
    wid = await resolve_workspace_id(workspace_id, None if act in ("list", "create") else routine_id)
    if not wid:
        return dict(_NOT_FOUND)

    fields: dict[str, Any] = {}
    if act in ("create", "update"):
        if name is not None:
            fields["name"] = name
        if brief is not None:
            fields["brief"] = brief
        if account_ids is not None:
            fields["accountIds"] = account_ids
        if cadence is not None:
            if not isinstance(cadence, dict):
                return {"error": "invalid_arguments", "message": "cadence is an object, e.g. {\"kind\": \"weekly\", \"days\": [1], \"time\": \"09:00\", \"timezone\": \"Europe/Madrid\"}."}
            fields["cadence"] = _routine_cadence(cadence)
        if mode is not None:
            fields["mode"] = mode
        if max_posts_per_run is not None:
            fields["maxPostsPerRun"] = max_posts_per_run
        elif act == "create":
            fields["maxPostsPerRun"] = 3
        if trigger is not None:
            if not isinstance(trigger, dict):
                return {"error": "invalid_arguments", "message": "trigger is an object with a kind."}
            mapped = _routine_trigger(trigger)
            if mapped is None:
                return dict(_CLAUDE_TRIGGER_IN_WEB_APP)
            fields["trigger"] = mapped

    try:
        answer = await asyncio.to_thread(
            nextjs_client.manage_routine,
            wid,
            actor_id=get_user_id(),
            op=act,
            routine_id=routine_id,
            fields=fields or None,
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a refused routine change (plan, validation, role), relayed with its code.
        return dict(refusal.payload)
    except nextjs_client.InternalServerError as exc:
        # error-reporting: log-only — a timeout is retried by the model, and any other status was already filed by the app's route.
        if exc.status_code == 504:
            logger.warning("[MCP manage_routine] app timed out")
            return {"error": "temporarily_unavailable", "message": "Antwork didn't answer in time. Try again in a few seconds."}
        # The arguments are never logged.
        logger.error("[MCP manage_routine] %s failed (%s)", act, exc.status_code)
        return {"error": "Failed to manage the routine."}
    except Exception:
        logger.exception("[MCP manage_routine] %s failed", act)
        return {"error": "Failed to manage the routine."}
    return answer


@mcp.tool(annotations=_annot("Reply to a comment", open_world=True))
@requires("publish")
async def reply_to_comment(
    post_id: str,
    text: str | None = None,
    comment_id: str | None = None,
    hide: bool | None = None,
    workspace_id: str | None = None,
    account_id: str | None = None,
    youtube_consent: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Reply, in public and at once, to a comment on a published post, as the account that posted it; or hide or unhide a comment.

    For a reply whose exact text the user has approved. Comment ids come from
    get_post(post_id, include_comments=True); without `comment_id` it is a
    comment on the post itself, e.g. a link under the user's own post. On Mastodon a reply notifies the
    comment's author when its text starts with the comment's `mention`. Held to the network's character
    limit. X, Mastodon, Bluesky, Instagram and LinkedIn company pages take
    replies; other networks answer `comments_unsupported` with the reason.
    A reply on YouTube answers `youtube_consent_needed` with the reply and the
    comment it answers (`youtubeReplyConsentNeeded`) until the user, shown
    both, says yes to that reply in this conversation (`youtube_consent`); each
    reply is its own yes.

    With `account_id`, `post_id` is one of that account's own posts on its
    network, published through Antwork or not, as get_post(post_id,
    account_id=...) read it: the `id` fetch_platform_posts gave it.

    With `hide` (and `comment_id`, no `text`), hides the comment (true) or
    shows it again (false), for a user who asked. Where get_post's
    `commentModeration.allowed` is true; each comment's `canHide` says which.

    Args:
        post_id: The published post the comment is on.
        text: The reply, exactly as the user approved it. Omit with `hide`.
        comment_id: The comment to answer or hide. Omit to reply to the post.
        hide: True hides the comment, false unhides it, instead of replying.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        account_id: The connected account whose own post `post_id` is, when it is not an Antwork post id.
        youtube_consent: On YouTube, the user's yes to this exact reply in this conversation: {"userConsented": true}.
    """
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        return dict(_NOT_FOUND)
    if hide is not None:
        if account_id:
            return {
                "error": "comments_unsupported",
                "message": "Hiding a comment works on posts published through Antwork. On this post the user hides it in the network's app.",
            }
        return await _set_comment_hidden(wid, post_id, comment_id, hide)
    if not isinstance(text, str):
        return {"error": "invalid_text", "message": "Pass `text`, the reply as the user approved it, or `hide` to hide or unhide a comment."}
    try:
        answer = await asyncio.to_thread(
            nextjs_client.reply_comment,
            wid,
            actor_id=get_user_id(),
            post_id=post_id,
            comment_id=comment_id or None,
            text=text,
            **({"account_id": account_id} if account_id else {}),
            **(
                {"youtube_consent": {"userConsented": True, "client": client_surface(get_client_name())}}
                if isinstance(youtube_consent, dict)
                and youtube_consent.get("userConsented", youtube_consent.get("user_consented")) is True
                else {}
            ),
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a product refusal (`invalid_text`,
        # `comments_unsupported`, `reconnect_for_comments`, `platform_error`);
        # the payload carries the code and the message.
        return await _relayed_refusal(refusal.payload, post_id, wid)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP reply_to_comment] route failed: %s", e)
        return {"error": "Failed to send the reply."}
    except Exception:
        logger.exception("[MCP reply_to_comment] failed for post %s", post_id)
        return {"error": "Failed to send the reply."}
    if account_id:
        return {
            "success": True,
            "accountId": account_id,
            "platformPostId": answer.get("platformPostId") or post_id,
            "platform": answer.get("platform"),
            "comment": answer.get("comment"),
        }
    return {
        "success": True,
        "postId": answer.get("postId") or post_id,
        "platform": answer.get("platform"),
        "comment": answer.get("comment"),
    }


_PROFILE_ARGS = (
    ("display_name", "displayName"),
    ("bio", "bio"),
    ("website", "website"),
    ("avatar_url", "avatarUrl"),
    ("banner_url", "bannerUrl"),
)


@mcp.tool(annotations=_annot("Read or change an account's profile", destructive=True, open_world=True))
@requires("read")
async def update_profile(
    account_id: str,
    display_name: str | None = None,
    bio: str | None = None,
    website: str | None = None,
    avatar_url: str | None = None,
    banner_url: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """A connected account's public profile: its name, bio, website, picture and banner.

    With only `account_id` it reads the profile (X, Facebook Pages, YouTube)
    and answers `editable`, the fields Antwork can change on that account, and
    `editElsewhere`, where the user changes the rest by hand.

    With a field, it changes it at once and in public on the network. Changes
    are for a change the user asked for, with the exact new value they
    approved; Antwork cannot undo one. Networks allow little: today a YouTube
    channel's description (`bio`) and banner, where `editable` lists them.
    Every other field and network answers `profile_field_unsupported` or
    `profile_unsupported`, which names where the user changes it in the
    network's own app. A workspace that holds posts for approval answers
    `approval_required`.

    Args:
        account_id: The connected account (an id from list_social_accounts).
        display_name: The new profile name.
        bio: The new bio or description (YouTube: at most 1000 characters).
        website: The new profile link.
        avatar_url: An https link to the new profile picture.
        banner_url: An https link to the new banner: YouTube takes a JPEG or PNG,
            16:9, at least 2048 x 1152 pixels, at most 6 MB.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    values = {"display_name": display_name, "bio": bio, "website": website, "avatar_url": avatar_url, "banner_url": banner_url}
    change = {camel: values[snake] for snake, camel in _PROFILE_ARGS if values[snake] is not None}
    if change:
        # A profile change goes out on the network at once: the send scope.
        require_scope("publish")
    if not isinstance(account_id, str) or not account_id.strip():
        return {"error": "invalid_arguments", "message": "account_id is required: an id from list_social_accounts."}
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        return dict(_NOT_FOUND)
    try:
        answer = await asyncio.to_thread(
            nextjs_client.account_profile,
            wid,
            actor_id=get_user_id(),
            account_id=account_id.strip(),
            change=change or None,
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a product refusal (a field or network
        # Antwork cannot change, the role, approvals, a reconnect); the
        # payload carries the code and the message.
        return dict(refusal.payload)
    except nextjs_client.InternalServerError as exc:
        # error-reporting: log-only — a timeout is retried by the model, and any other status was already filed by the app's route.
        if exc.status_code == 504:
            logger.warning("[MCP update_profile] app timed out")
            return {"error": "temporarily_unavailable", "message": "Antwork didn't answer in time. Try again in a few seconds."}
        logger.error("[MCP update_profile] route failed (%s)", exc.status_code)
        return {"error": "Failed to read or change the profile."}
    except Exception:
        logger.exception("[MCP update_profile] failed for account %s", account_id)
        return {"error": "Failed to read or change the profile."}
    answer.pop("ok", None)
    return answer


async def _set_comment_hidden(wid: str, post_id: str, comment_id: str | None, hide: bool) -> dict[str, Any]:
    """`reply_to_comment(hide=...)`: `setPostCommentHidden` through the internal hide-comment route."""
    if not comment_id:
        return {"error": "invalid_arguments", "message": "Pass `comment_id`, the comment to hide or unhide."}
    try:
        answer = await asyncio.to_thread(
            nextjs_client.hide_comment,
            wid,
            actor_id=get_user_id(),
            post_id=post_id,
            comment_id=comment_id,
            hidden=bool(hide),
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a product refusal (`comments_unsupported`,
        # `reconnect_for_comments`, `platform_error`); the payload carries the code.
        return await _relayed_refusal(refusal.payload, post_id, wid)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the hide-comment route already filed the $exception for its own throw.
        logger.error("[MCP reply_to_comment hide] route failed: %s", e)
        return {"error": "Failed to change the comment."}
    except Exception:
        logger.exception("[MCP reply_to_comment hide] failed for post %s", post_id)
        return {"error": "Failed to change the comment."}
    return {
        "success": True,
        "postId": answer.get("postId") or post_id,
        "platform": answer.get("platform"),
        "commentId": answer.get("commentId") or comment_id,
        "hidden": answer.get("hidden"),
    }


@mcp.tool(annotations=_annot("Schedule posts", destructive=True, open_world=True))
@requires("publish")
async def schedule_post(
    scheduled_for: str | None = None,
    post_ids: list[str] | None = None,
    campaign_id: str | None = None,
    post_id: str | None = None,
    workspace_id: str | None = None,
    tiktok_settings: dict[str, Any] | None = None,
    schedules: list[dict[str, Any]] | None = None,
    routine_id: str | None = None,
    youtube_consent: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Schedule one post, several, or every version of one to publish automatically at `scheduled_for`.

    At that time Antwork publishes it in public on the account's social
    network without asking again, so this is for a post the user has
    approved. Every post first passes the same checks as publish_post. Several posts
    come back per post in `posts` with `scheduledCount`; one that cannot be
    scheduled is reported on its own and the rest still go (at most 10 per
    call). `schedules` gives up to 25 posts each its own time in one call;
    `next_slot` gives each post its account's next free posting slot in turn. A
    cadence the user asks for ("3 a day", "at 12:00 and 19:00") is the
    account's posting `slots` (update_workspace's `account_posting`),
    which `next_slot` fills; it is not a limit. A YouTube post needs the
    user's yes to its summary first, as in publish_post (`youtube_consent`);
    once given, the scheduled post goes out at its time with no further step,
    and a new time alone keeps the yes.

    Args:
        scheduled_for: ISO 8601 datetime (e.g. "2026-04-01T10:00:00Z"), in the future (Free: up to 30 days ahead; paid plans: any time); or "next_slot": the account's next free posting slot (`posting.slots`, shown by get_post_context), named in the answer's `slot` (no slots: the soonest allowed time, `slotFallback`).
        post_ids: The posts to schedule.
        campaign_id: Every version of one post (its `campaignId` from create_post) instead.
        post_id: One post; the same as `post_ids=[post_id]`.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        tiktok_settings: As publish_post's.
        schedules: Instead of post_id / post_ids / campaign_id: [{post_id, scheduled_for, tiktok_settings?}], each scheduled as a one-post call, in order, e.g. [{"post_id": "a1", "scheduled_for": "2026-04-01T10:00:00Z", "tiktok_settings": {"useLast": true}}]. A top-level scheduled_for or tiktok_settings fills the entries that leave theirs out (tiktok_settings only on TikTok posts).
        routine_id: The Autopilot routine this run is for: its mode decides whether it may schedule or publish.
        youtube_consent: As publish_post's: the user's yes to the YouTube posts they were shown, by post id.
    """
    _enter_routine(routine_id)
    entry_ids = (
        [str(_schedule_entry_field(e, "post_id") or "") for e in schedules if isinstance(e, dict)]
        if isinstance(schedules, list)
        else []
    )
    bad_consent = _enter_youtube_consent(youtube_consent, entry_ids or _dispatch_ids(post_ids, post_id))
    if bad_consent:
        return bad_consent
    if schedules is not None:
        # The targets are the entries; a second list of them would be ambiguous.
        given = {"post_ids": post_ids, "campaign_id": campaign_id, "post_id": post_id}
        mixed = [name for name, value in given.items() if value is not None]
        if mixed:
            return {
                "error": "invalid_arguments",
                "message": (
                    f"{', '.join(mixed)} cannot go beside schedules: put each post_id in its own "
                    "entry, with its scheduled_for and any tiktok_settings."
                ),
            }
        # A shared time or TikTok answer beside the entries is a default for
        # the ones without their own: agents sent it that way ("schedule this
        # week's 14 TikTok videos with the usual settings") and were refused
        # as invalid_arguments (#2934, 2026-11-15).
        if scheduled_for and isinstance(schedules, list):
            schedules = [_with_default_time(entry, scheduled_for) for entry in schedules]
        if isinstance(schedules, list) and 0 < len(schedules) <= _MAX_SCHEDULES:
            asked = await _confirm_send(
                "schedule", ids=[], campaign_id=None, workspace_id=workspace_id, schedules=schedules
            )
            if asked is not None:
                return asked
        return await _schedule_each(schedules, workspace_id, default_tiktok=tiktok_settings)
    if not scheduled_for:
        return {"error": "invalid_arguments", "message": "scheduled_for is required (or schedules, one time per post)."}
    ids = _dispatch_ids(post_ids, post_id)
    asked = await _confirm_send(
        "schedule", ids=ids, campaign_id=campaign_id, workspace_id=workspace_id, scheduled_for=scheduled_for
    )
    if asked is not None:
        return asked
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
    bad_consent = _enter_youtube_consent(youtube_consent, [p["id"] for p in posts])
    if bad_consent:
        return bad_consent
    tiktok_accounts = _tiktok_accounts(posts)
    tiktok = _tiktok_settings_by_post(
        tiktok_settings,
        [p["id"] for p in posts],
        list(tiktok_accounts),
        tiktok_accounts,
    )
    if "error" in tiktok:
        return tiktok
    tiktok_by_post = tiktok.get("byPost", {})

    dispatchable: list[dict] = []
    early: list[dict | str] = []
    for post in posts:
        dispatchable.append(post)
        early.append(post["id"])

    async def _one(post: dict) -> dict[str, Any]:
        try:
            answer = await _queue_schedule(wid, post["id"], scheduled_for, tiktok_by_post.get(post["id"]))
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — refusal tier. A plan limit declining
            # a request is a product outcome, not a defect.
            return {"postId": post["id"], "status": "refused", **refusal.payload}
        except Exception as e:
            logger.error("[MCP schedule_post batch] Error: %s", e, exc_info=True)
            return {"postId": post["id"], "status": "failed", "error": "Failed to schedule."}
        held = _pending_approval_entry(post["id"], answer, post.get("platform"))
        if held:
            return held
        entry: dict[str, Any] = {
            "postId": post["id"],
            "platform": post.get("platform"),
            "status": "scheduled",
            "scheduledFor": (answer or {}).get("scheduledFor") or scheduled_for,
        }
        if isinstance(answer, dict) and answer.get("slot"):
            entry["slot"] = answer["slot"]
        if isinstance(answer, dict) and answer.get("slotFallback"):
            # No posting slots: the time came from preferred times or the limits.
            entry["slotFallback"] = answer["slotFallback"]
        _copy_first_comment_note(answer, entry)
        _copy_youtube_extras(answer, entry)
        if isinstance(answer, dict) and isinstance(answer.get("xUsage"), dict):
            x_usage.append(answer["xUsage"])
        return entry

    # The owner's X ceiling warning (#2725), once for the call: it is per owner, not per post.
    x_usage: list[dict[str, Any]] = []
    if _is_next_slot(scheduled_for):
        # One at a time: each post takes the slot the previous one left free.
        scheduled_entries = [await _one(p) for p in dispatchable]
    else:
        scheduled_entries = list(await asyncio.gather(*[_one(p) for p in dispatchable]))
    results.extend(_place_guard_refusals(results, early, scheduled_entries))
    scheduled = [r for r in results if r.get("status") == "scheduled"]
    held = [r for r in results if r.get("status") == "pending_approval"]
    payload: dict[str, Any] = {
        "success": bool(scheduled) or bool(held),
        "scheduledCount": len(scheduled),
        "posts": results,
    }
    if x_usage:
        payload["xUsage"] = max(x_usage, key=lambda u: u.get("posts", 0))
    if held:
        payload["pendingApprovalCount"] = len(held)
    if campaign_id:
        payload["campaignId"] = campaign_id
    return await _stamp_connections(_with_youtube_ask(_with_tiktok_ask(payload, tiktok_accounts)), wid)


#: Entries one `schedule_post(schedules=[...])` takes. Scheduling waits on no
#: platform, so 25 one after another sit inside a host's tool timeout; agents topped up a
#: queue with several schedule_post calls a conversation, each
#: post at its own time.
_MAX_SCHEDULES = 25

def _batch_time(value: Any) -> datetime | None:
    """An ISO time as an aware datetime (naive is UTC); None for anything else, `next_slot` included."""
    if not isinstance(value, str) or not value.strip() or _is_next_slot(value):
        return None
    try:
        when = datetime.fromisoformat(value.strip())
    except ValueError:
        # error-reporting: log-only — the entry's own checks refuse a bad time; here it only sorts last.
        return None
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


class _BatchPlan:
    """The order a `schedules` / `updates` batch runs in, and which of its posts are on the move.

    One user's assistant needed a long run of calls to make room in a packed X queue: each move was checked against the old times of
    posts that were about to move too, so shifting a run of posts 30 minutes
    later collided with itself one post at a time.

    Two parts. The posts that move off a scheduled time go in an order that
    never crosses one still waiting: whatever leaves its account or its queue
    first, then later moves latest-first, then earlier moves earliest-first,
    then everything else (drafts being scheduled, text edits, `next_slot`) in
    the order given. And each entry is sent the posts still to move after it
    (`movingPostIds`), whose current times Next leaves out of the gap and
    daily-cap checks; each of those is checked at its new time on its own
    turn, so every pair is checked where it ends up and the batch is held to
    its final layout. That holds while every move goes through; for the one
    refused in the middle, which stays where it was, `_run_batch` asks Next
    for the final layout first (`_layout_refusals`).
    """

    def __init__(
        self, order: list[int], posts: dict[int, dict], pids: dict[int, str], moving: set[int], targets: dict[int, str]
    ):
        self.order = order
        self.posts = posts
        self._pids = pids
        self._moving = moving
        self._targets = targets

    def is_moving(self, index: int) -> bool:
        return index in self._moving

    def drop(self, index: int) -> None:
        """*index* no longer moves (refused): its post counts at its current time."""
        self._moving.discard(index)

    def moves(self, indexes: list[int]) -> list[dict[str, str]]:
        """`{postId, scheduledFor}` of the moves among *indexes*, in that order."""
        return [{"postId": self._pids[i], "scheduledFor": self._targets[i]} for i in indexes if i in self._moving]

    def post_id(self, index: int) -> str | None:
        return self._pids.get(index)

    def moving_after(self, index: int) -> list[str] | None:
        """The post ids of moves that run after *index*, without its own post."""
        later = self.order[self.order.index(index) + 1:]
        ids = {self._pids[j] for j in later if j in self._moving} - {self._pids.get(index)}
        return sorted(ids) or None


async def _batch_plan(entries: list[Any]) -> _BatchPlan:
    """`_BatchPlan` for a batch's entries: one read per post, handed on so no entry reads it again."""
    pids: dict[int, str] = {}
    for i, entry in enumerate(entries):
        if isinstance(entry, dict):
            pid = entry.get("post_id") or entry.get("postId") or entry.get("id")
            if isinstance(pid, str) and pid.strip():
                pids[i] = pid.strip()
    unique = sorted(set(pids.values()))
    read = await asyncio.gather(*[asyncio.to_thread(get_post_by_id, pid) for pid in unique])
    by_id = {pid: post for pid, post in zip(unique, read) if post}
    posts = {i: by_id[pid] for i, pid in pids.items() if pid in by_id}

    moving: set[int] = set()
    targets: dict[int, str] = {}
    keys: dict[int, tuple[int, float]] = {}
    for i, entry in enumerate(entries):
        post = posts.get(i)
        old = _batch_time(post.get("scheduledFor")) if post and post.get("status") == "scheduled" else None
        fields = {_camel_to_snake(str(k)): v for k, v in entry.items()} if isinstance(entry, dict) else {}
        new = _batch_time(fields.get("scheduled_for"))
        if old is None:
            keys[i] = (3, 0.0)
        elif fields.get("status") == "draft" or fields.get("account_id"):
            # Off this account's queue altogether: first, so nothing waits on it.
            keys[i] = (0, 0.0)
        elif new is None or new == old:
            keys[i] = (3, 0.0)
        else:
            moving.add(i)
            targets[i] = new.isoformat()
            keys[i] = (1, -new.timestamp()) if new > old else (2, new.timestamp())
    order = sorted(range(len(entries)), key=lambda i: (*keys[i], i))
    return _BatchPlan(order, posts, pids, moving, targets)


async def _layout_refusals(
    wid: str | None, plan: _BatchPlan, indexes: list[int], staying: list[str]
) -> dict[int, dict[str, Any]]:
    """Rows for the moves among *indexes* that the batch's final layout refuses.

    Next checks each move against the account's other posts and the batch's
    other moves at their new times, *staying* (batch posts whose own change
    was refused) at their current ones, for the commit's gap and daily-cap
    rules (`checkBatchLayout`). A move that only breaks them next to a post
    that stays is `batch_conflict`, `dependsOn` naming it. None is made.
    If Next cannot answer, the batch runs as before: each move is still
    checked by its own commit.
    """
    moves = plan.moves(indexes)
    if not wid or not moves:
        return {}
    try:
        answer = await asyncio.to_thread(nextjs_client.batch_layout, wid, moves, staying=staying)
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — Next's route already filed the failure; each move's own commit still checks it.
        logger.warning("[MCP batch] layout check failed (%s): %s", e.status_code, e)
        return {}
    except Exception:
        logger.exception("[MCP batch] layout check failed")
        return {}
    by_pid = {r.get("postId"): r for r in answer.get("refused") or [] if isinstance(r, dict)}
    rows: dict[int, dict[str, Any]] = {}
    for i in indexes:
        refusal = by_pid.get(plan.post_id(i)) if plan.is_moving(i) else None
        if refusal and i not in rows:
            rows[i] = {**{k: v for k, v in refusal.items() if k != "status"}, "postId": plan.post_id(i), "status": "failed"}
    return rows


async def _run_batch(
    entries: list[Any],
    workspace_id: str | None,
    run_entry: Any,
    done: tuple[str, ...],
    plan: _BatchPlan | None = None,
) -> list[dict[str, Any]]:
    """Run a `schedules` / `updates` batch in `_batch_plan`'s order; rows in the order given.

    Before the first move is made (after the entries leaving the queue, which
    run first), and again after one fails on its own, the moves still to make
    are checked as one final layout (`_layout_refusals`): a move
    that would end up too close to a post staying put is refused, not made,
    so a refusal in the middle never leaves two posts within the gap.
    *done*: the row statuses that count as the entry's change made.
    """
    plan = plan or await _batch_plan(entries)
    wid = await resolve_workspace_id(workspace_id)
    rows: list[dict[str, Any] | None] = [None] * len(entries)
    staying: list[str] = []

    async def preflight(indexes: list[int]) -> None:
        for i, row in (await _layout_refusals(wid, plan, indexes, staying)).items():
            rows[i] = row
            plan.drop(i)
            staying.append(row["postId"])

    seen: set[str] = set()
    checked = False
    for pos, i in enumerate(plan.order):
        if not checked and plan.is_moving(i):
            # After the entries leaving the queue (they run first and free
            # their slots), before the first move.
            checked = True
            rest = plan.order[pos:]
            if len(plan.moves(rest)) > 1:
                await preflight(rest)
        if rows[i] is not None:
            continue
        row = await run_entry(entries[i], seen, workspace_id, moving=plan.moving_after(i), preloaded=plan.posts.get(i))
        rows[i] = row
        if plan.is_moving(i) and row.get("status") not in done:
            plan.drop(i)
            pid = plan.post_id(i)
            if pid:
                staying.append(pid)
            await preflight([j for j in plan.order[pos + 1:] if rows[j] is None])
    return [r or {} for r in rows]


#: What a `schedules` row keeps of the one-post answer.
_SCHEDULE_ROW_KEYS = (
    "platform", "scheduledFor", "slot", "requestedFor", "editUrl", "youtubeExtrasNote", "youtubeExtrasSkipped",
    "firstCommentNote", "upgradeUrl", "reconnectUrl",
)


def _with_default_time(entry: Any, scheduled_for: str) -> Any:
    """A `schedules` entry with the call's `scheduled_for` when it gives none of its own."""
    if not isinstance(entry, dict):
        return entry
    if any(_camel_to_snake(str(k)) == "scheduled_for" and v for k, v in entry.items()):
        return entry
    return {**entry, "scheduled_for": scheduled_for}


def _default_tiktok_for(default: Any, post_id: str) -> Any:
    """The call's top-level `tiktok_settings` for one TikTok entry: its own when keyed by post id."""
    if not isinstance(default, dict) or not default:
        return None
    # Keyed by post id (every value an object): this post's, or none.
    if all(isinstance(v, dict) for v in default.values()):
        return default.get(post_id)
    return default


async def _schedule_each(
    schedules: Any, workspace_id: str | None, *, default_tiktok: Any = None
) -> dict[str, Any]:
    """`schedule_post(schedules=[...])`: each entry is a one-post schedule_post, answered alone.

    One after another, in the order `_batch_plan` picks, so the daily caps,
    slot and gap checks count the entries already placed; the times of those
    still to move are left out (`movingPostIds`), so the batch is held to its
    final layout. A refusal fails that entry and the rest still go, except a
    move that would then sit too close to the refused post (`batch_conflict`,
    `_run_batch`). Rows come back in the order given.
    """
    if not isinstance(schedules, list) or not schedules:
        return {"error": "invalid_arguments", "message": "schedules is a list: one {post_id, scheduled_for} entry per post."}
    if len(schedules) > _MAX_SCHEDULES:
        return _too_many_posts(schedules, _MAX_SCHEDULES, "schedules")
    plan = await _batch_plan(schedules)
    # The TikTok posts the call's one flat answer would cover: the entries
    # without their own. One answer never spans two TikTok accounts.
    defaulted = {
        post["id"]: post.get("accountId")
        for i, post in plan.posts.items()
        if str(post.get("platform") or "").lower() == "tiktok"
        and not any(_camel_to_snake(str(k)) == "tiktok_settings" for k in schedules[i])
    }
    if _is_flat_tiktok(default_tiktok) and default_tiktok.get("useLast") is not True and len(defaulted) > 1:
        spread = _tiktok_settings_by_post(default_tiktok, list(defaulted), list(defaulted), defaulted)
        if "error" in spread:
            return spread
    run_entry = functools.partial(_schedule_entry, default_tiktok=default_tiktok)
    rows = await _run_batch(schedules, workspace_id, run_entry, ("scheduled", "pending_approval"), plan)
    scheduled = sum(1 for r in rows if r["status"] == "scheduled")
    held = sum(1 for r in rows if r["status"] == "pending_approval")
    payload: dict[str, Any] = {
        "success": bool(scheduled or held),
        "scheduledCount": scheduled,
        "failedCount": len(rows) - scheduled - held,
        "posts": rows,
    }
    if held:
        payload["pendingApprovalCount"] = held
    payload = _with_youtube_ask(_with_tiktok_ask(payload, _tiktok_accounts(list(plan.posts.values()))))
    wid = await resolve_workspace_id(workspace_id)
    return await _stamp_connections(payload, wid) if wid else payload


async def _schedule_entry(
    entry: Any,
    seen: set[str],
    workspace_id: str | None,
    *,
    moving: list[str] | None = None,
    preloaded: dict | None = None,
    default_tiktok: Any = None,
) -> dict[str, Any]:
    """One `schedules` row: the entry checked, then scheduled as its own schedule_post.

    `default_tiktok` is the call's top-level `tiktok_settings`, used on a
    TikTok post whose entry has none (never on another network, which would
    refuse it).
    """
    if not isinstance(entry, dict):
        return {"postId": None, "status": "failed", "error": "invalid_arguments",
                "message": "Each entry in schedules is an object with a post_id and scheduled_for."}
    fields = {_camel_to_snake(str(k)): v for k, v in entry.items()}
    pid = fields.pop("post_id", None) or fields.pop("id", None)
    fields.pop("id", None)
    if not isinstance(pid, str) or not pid.strip():
        return {"postId": None, "status": "failed", "error": "invalid_arguments",
                "message": "Each entry in schedules needs a post_id."}
    pid = pid.strip()

    def failed(code: str, message: str) -> dict[str, Any]:
        return {"postId": pid, "status": "failed", "error": code, "message": message}

    unknown = sorted(k for k in fields if k not in ("scheduled_for", "tiktok_settings"))
    if unknown:
        return failed("invalid_arguments", f"{', '.join(unknown)} cannot be set in schedules; it takes post_id, scheduled_for and tiktok_settings.")
    when = fields.get("scheduled_for")
    if not isinstance(when, str) or not when.strip():
        return failed("invalid_arguments", "Each entry in schedules needs its scheduled_for.")
    if pid in seen:
        return failed("duplicate_post_id", "This post already has an entry in this call; a post goes out once.")
    seen.add(pid)
    target = await _single_target(pid, workspace_id, preloaded)
    if isinstance(target, dict):
        return {**{k: v for k, v in target.items() if k not in _STAMP_KEYS}, "postId": pid, "status": "failed"}
    entry_tiktok = fields.get("tiktok_settings")
    if entry_tiktok is None and str(target[0].get("platform") or "").lower() == "tiktok":
        entry_tiktok = _default_tiktok_for(default_tiktok, pid)
    tiktok = _tiktok_settings_by_post(entry_tiktok, [pid])
    if "error" in tiktok:
        return {**tiktok, "postId": pid, "status": "failed"}
    out = await _schedule_single(*target, when.strip(), tiktok.get("byPost", {}).get(pid), moving)
    held = _pending_approval_entry(pid, out, target[0].get("platform"))
    if held:
        return held
    if out.get("error"):
        return {
            "postId": pid,
            **{k: v for k, v in out.items() if k not in ("postId", "status") and k not in _STAMP_KEYS},
            "status": "failed",
        }
    row: dict[str, Any] = {"postId": pid, "status": "scheduled", "platform": target[0].get("platform")}
    row.update({k: out[k] for k in _SCHEDULE_ROW_KEYS if out.get(k)})
    row.setdefault("scheduledFor", when.strip())
    return row


# What `create_post(posts=...)` deliberately does NOT do is take one body and a
# list of accounts. Each entry carries its own copy, because the voice is per
# account: a LinkedIn company page and a personal profile do not sound alike,
# and a shape that made the shared body the easy path would quietly undo that.
# Shared media, on the other hand, goes on once: `media_urls` reaches every
# draft in the same call.
#
# Until 2026-11-02 this was its own tool, `create_campaign`, and "campaign" was
# a word users met nowhere else (to a user a campaign is a series of
# posts). It also grouped whatever it was given: a batch of ten different posts
# for one account came back as one "post" with ten versions, which the composer
# then collapsed to a single draft per account. Now the grouping follows the
# shape: different accounts are one post's versions, a repeated account is a
# separate post.

#: Per-draft fields a `posts` row keeps. The rest of `_draft_one_post`'s
#: result (account-wide rules, the full text the model just wrote) would repeat
#: once per entry.
_POSTS_ROW_KEYS = (
    "postId", "accountId", "platform", "accountName", "status",
    "mediaRequired", "settingsRequired", "derivedTitle", "pinterestBoard",
    "prefilledSettings", "accountHealthWarnings", "similarRecent", "proposedTimeConflict",
    "duplicateOf", "created",
    "characterCount", "characterLimit", "overLimit", "note", "firstCommentNote", "upgradeUrl", "reconnectUrl",
    "youtubeExtrasNote", "youtubeExtrasSkipped",
    "editUrl", "mediaUrl", "settingsUrl", "publishUrl", "scheduleUrl",
)


def _posts_leftover(
    posts: Any, text: Any, account_id: Any, variants: Any
) -> str | dict[str, Any] | None:
    """Top-level `text` / `account_id` sent beside `posts`: ignored, refused, or absent.

    Ignored (the note to return) only when dropping them loses nothing: an
    `account_id` with no text of its own, or a `text` that is already an
    entry's copy (on that entry's account, when both are given). Anything else
    could be a draft the caller meant, so it is refused, naming what to move.
    """
    if variants:
        return {"error": "`variants` goes with `text` + `account_id`, not `posts`: drop `variants`, or make each version its own entry in `posts`."}
    if not text and not account_id:
        return None
    entries = [e for e in posts if isinstance(e, dict)] if isinstance(posts, list) else []

    def entry_account(e: dict) -> Any:
        return e.get("account_id") or e.get("accountId")

    same_text = isinstance(text, str) and any(
        isinstance(e.get("text"), str)
        and e["text"].strip() == text.strip()
        and (not account_id or entry_account(e) == account_id)
        for e in entries
    )
    if not text or same_text:
        given = " and ".join(f"`{k}`" for k, v in (("text", text), ("account_id", account_id)) if v)
        return f"Top-level {given} ignored: with `posts`, each entry carries its own account_id and text."
    return {
        "error": "invalid_arguments",
        "message": (
            "`text` was sent beside `posts` and matches none of its entries. Drop the top-level "
            "`text` and `account_id`, or move them into `posts` as one more entry "
            '(`{"account_id": ..., "text": ...}`).'
        ),
    }


def _posts_group_id(account_ids: list[str], campaign_id: str | None) -> str | None:
    """The id that makes these drafts one post's versions, or None for separate posts.

    An explicit `campaign_id` always wins (it adds to an existing post). Two
    or more entries, each on its own account, are one idea written per
    account. A repeated account means a batch of different posts.
    """
    if campaign_id:
        return campaign_id
    if len(account_ids) > 1 and len(set(account_ids)) == len(account_ids):
        return f"camp-{uuid.uuid4().hex[:12]}"
    return None


# A story set, frame by frame. An Instagram or Facebook story is one photo or
# one video, so a set of stories was one create_post + add_media + send round each.
# `publishType: "story"`
# with several `media_urls` now drafts one story per file, in order, sharing a
# `campaignId`; with `scheduled_for`, each frame's proposed time is a minute
# after the one before, and `storySets[].schedules` is that order as one
# schedule_post(schedules=...) call. One file keeps the single-draft path.

#: Frames one story set drafts: a send of a campaign takes 10 (`_MAX_CAMPAIGN_POSTS`).
_MAX_STORY_FRAMES = 10

#: The gap between a story set's proposed times, so the frames go out in order.
_STORY_FRAME_GAP = timedelta(minutes=1)


def _is_story_set(platform_options: Any, media: list[str] | None) -> bool:
    """A story asked for with more than one file: a frame per file."""
    if not isinstance(platform_options, dict) or not media or len(media) < 2:
        return False
    kind = platform_options.get("publishType", platform_options.get("publish_type"))
    return isinstance(kind, str) and kind.strip().lower() in ("story", "stories")


def _story_set_too_long(media: list[str]) -> dict[str, Any] | None:
    if len(media) <= _MAX_STORY_FRAMES:
        return None
    return {
        "error": "too_many_story_frames",
        "message": (
            f"A story set takes at most {_MAX_STORY_FRAMES} files per call (one story each). "
            f"Draft the first {_MAX_STORY_FRAMES}, then the rest in another call."
        ),
    }


async def _draft_story_frames(
    wid: str,
    spec: dict[str, Any],
    media: list[str],
    *,
    parsed_schedule: datetime | None,
    campaign_id: str,
    allow_duplicate: bool,
) -> list[dict[str, Any]]:
    """One story draft per file of *media*, in order, each a draft result or its error."""

    async def frame(i: int, url: str) -> dict[str, Any]:
        when = parsed_schedule + _STORY_FRAME_GAP * i if parsed_schedule else None
        drafted = await _draft_posts_via_next(
            wid,
            [spec],
            parsed_schedule=when,
            scheduled_for=when.isoformat() if when else None,
            campaign_id=campaign_id,
            media_urls=[url],
            allow_duplicate=allow_duplicate,
        )
        if isinstance(drafted, dict):
            return drafted if drafted.get("error") else {"error": _DRAFT_FAILED}
        return drafted[0] if drafted else {"error": _DRAFT_FAILED}

    return list(await asyncio.gather(*[frame(i, url) for i, url in enumerate(media)]))


def _story_set_entry(account_id: str, campaign_id: str, frames: list[dict[str, Any]]) -> dict[str, Any]:
    """What `storySets` says about one set: its posts in order, and their times as one send."""
    ids = [f["postId"] for f in frames if f.get("postId") and not f.get("error")]
    entry: dict[str, Any] = {"accountId": account_id, "campaignId": campaign_id, "postIds": ids}
    timed = [{"post_id": f["postId"], "scheduled_for": f["scheduledFor"]} for f in frames if f.get("postId") and f.get("scheduledFor")]
    if timed and len(timed) == len(ids):
        entry["schedules"] = timed
    return entry


STORY_SET_NEXT_STEP = (
    "Each file is its own story post, in `postIds` order. They go out in that order when "
    "each has its own time a minute or more apart: one schedule_post(schedules=...) call "
    "(`storySets[].schedules` when a time was proposed). publish_post(campaign_id=...) sends "
    "them at once, in no set order."
)


async def _create_story_set(
    wid: str,
    spec: dict[str, Any],
    media: list[str],
    *,
    parsed_schedule: datetime | None,
    campaign_id: str,
    allow_duplicate: bool,
) -> dict[str, Any]:
    """`create_post` of a story with several files: a story post per file, one set."""
    refused = _story_set_too_long(media)
    if refused:
        return refused
    frames = await _draft_story_frames(
        wid, spec, media, parsed_schedule=parsed_schedule, campaign_id=campaign_id, allow_duplicate=allow_duplicate
    )
    account_id = spec["accountId"]
    rows: list[dict[str, Any]] = []
    for frame in frames:
        if frame.get("error"):
            row = {"accountId": account_id, "status": "rejected", "error": frame["error"]}
            row.update({k: frame[k] for k in ("code", "message", "nextStep") if frame.get(k) is not None})
            rows.append(row)
        else:
            rows.append({k: frame[k] for k in (*_POSTS_ROW_KEYS, "scheduledFor", "mediaUrls") if k in frame})
    ids = [f["postId"] for f in frames if f.get("postId") and not f.get("error")]
    if not ids:
        return _no_posts_created(rows)
    payload: dict[str, Any] = {
        "success": True,
        "scheduled": False,
        "createdCount": sum(1 for f in frames if f.get("postId") and not f.get("duplicateOf") and not f.get("error")),
        "postIds": ids,
        "campaignId": campaign_id,
        "posts": rows,
        "storySets": [_story_set_entry(account_id, campaign_id, frames)],
        "nextStep": STORY_SET_NEXT_STEP,
    }
    return await _stamp_connections(payload, wid)


async def _create_posts(
    wid: str,
    posts: Any,
    *,
    campaign_id: str | None,
    media_urls: list[str] | None,
    scheduled_for: str | None,
    allow_duplicate: bool = False,
) -> dict[str, Any]:
    """`create_post(posts=[...])`: several drafts in one call, one row each."""
    if not isinstance(posts, list) or not posts:
        return {
            "error": "posts must be a list: one entry per draft, each with its own account_id and text."
        }
    if len(posts) > _MAX_CREATE_POSTS:
        return _too_many_posts(posts, _MAX_CREATE_POSTS, "posts")

    parsed_schedule = None
    if scheduled_for:
        try:
            parsed_schedule = datetime.fromisoformat(scheduled_for)
        except ValueError:
            # error-reporting: log-only — refusal tier. The model passed a
            # malformed date; the returned message is how it learns to retry.
            return {"error": "Invalid scheduled_for format. Use ISO 8601."}

    # Only files Antwork holds reach the drafts route: a public link is fetched
    # into the library first, and one that cannot be is refused before any
    # draft is written.
    library_media = await _library_media_urls(wid, media_urls)
    if isinstance(library_media, dict):
        return library_media

    # Each slot is a refusal row for an entry the tool could not parse, or the
    # draft input of one it can.
    slots: list[dict[str, Any]] = []
    inputs: list[dict[str, Any]] = []
    for entry in posts:
        if not isinstance(entry, dict):
            slots.append({"status": "rejected", "error": "Each entry in posts must be an object."})
            continue
        account_id = entry.get("account_id") or entry.get("accountId")
        if not account_id or not isinstance(account_id, str):
            slots.append({"status": "rejected", "error": "Each entry in posts needs an account_id."})
            continue
        slots.append({"input": len(inputs)})
        inputs.append({
            "text": entry.get("text") or "",
            "account_id": account_id,
            "hashtags": _normalize_hashtags(entry.get("hashtags")),
            "goal": entry.get("goal"),
            "user_tags": entry.get("user_tags") or entry.get("userTags"),
            "pinterest_board_id": _board_id(entry.get("pinterest_board_id") or entry.get("pinterestBoardId")),
            "slack_channel": entry.get("slack_channel") or entry.get("slackChannel"),
            "platform_options": entry.get("platform_options") or entry.get("platformOptions"),
        })

    group_id = _posts_group_id([i["account_id"] for i in inputs], campaign_id)

    # A story entry with several files is a story per file (`_draft_story_frames`);
    # the others are drafted together, as before.
    story_inputs = {n for n, i in enumerate(inputs) if _is_story_set(i["platform_options"], library_media)}
    if story_inputs:
        refused = _story_set_too_long(library_media or [])
        if refused:
            return refused
    plain = [n for n in range(len(inputs)) if n not in story_inputs]
    drafted_plain = (
        await _draft_posts_via_next(
            wid,
            [_draft_spec(**inputs[n]) for n in plain],
            parsed_schedule=parsed_schedule,
            scheduled_for=scheduled_for,
            campaign_id=group_id,
            media_urls=library_media,
            allow_duplicate=allow_duplicate,
        )
        if plain
        else []
    )
    if isinstance(drafted_plain, dict):
        return drafted_plain
    drafted_all: dict[int, list[dict[str, Any]]] = {n: [d] for n, d in zip(plain, drafted_plain)}
    story_sets: list[dict[str, Any]] = []
    for n in sorted(story_inputs):
        set_id = group_id or f"camp-{uuid.uuid4().hex[:12]}"
        drafted_all[n] = await _draft_story_frames(
            wid,
            _draft_spec(**inputs[n]),
            library_media or [],
            parsed_schedule=parsed_schedule,
            campaign_id=set_id,
            allow_duplicate=allow_duplicate,
        )
        story_sets.append(_story_set_entry(inputs[n]["account_id"], set_id, drafted_all[n]))

    rows: list[dict[str, Any]] = []
    created_ids: list[str] = []
    # Entries the account already had unsent: nothing written, the existing
    # post stands in (`duplicateOf`), and it is one of the set to send.
    duplicate_ids: list[str] = []
    for slot in slots:
        if "input" not in slot:
            rows.append(slot)
            continue
        account_id = inputs[slot["input"]]["account_id"]
        for drafted in drafted_all.get(slot["input"], []):
            if drafted.get("error"):
                rejected = {"accountId": account_id, "status": "rejected", "error": drafted["error"]}
                for key in ("code", "message", "boards", "nextStep"):
                    if drafted.get(key) is not None:
                        rejected[key] = drafted[key]
                rows.append(rejected)
                continue
            if drafted.get("duplicateOf"):
                duplicate_ids.append(drafted["postId"])
            elif drafted.get("postId"):
                created_ids.append(drafted["postId"])
            rows.append({k: drafted[k] for k in _POSTS_ROW_KEYS if k in drafted})

    if not created_ids and not duplicate_ids:
        return _no_posts_created(rows)

    payload: dict[str, Any] = {
        "success": True,
        "scheduled": False,
        "createdCount": len(created_ids),
        "postIds": created_ids + duplicate_ids,
        "posts": rows,
        "voiceReminder": (
            "Each post sounds like its own account only if it was written from "
            "that account's recent posts (get_post_context)."
        ),
    }
    if group_id:
        # One post, a version per account: the web app shows and sends them
        # together, and `campaign_id` adds another account's version later.
        payload["campaignId"] = group_id
    if scheduled_for:
        payload["scheduledFor"] = scheduled_for
    if media_urls:
        payload["mediaUrls"] = media_urls
    if story_sets:
        payload["storySets"] = story_sets
        payload["nextStep"] = STORY_SET_NEXT_STEP
    if duplicate_ids:
        payload["duplicateIds"] = duplicate_ids
        payload["nextStep"] = (
            "Rows with duplicateOf were not created: the account already has that "
            "exact post unsent, and postIds includes it. Do not delete it; only if "
            "the user wants a second copy, create it again with allow_duplicate=true."
        )
    # Stamped ONCE, for the whole set.
    return await _stamp_connections(payload, wid)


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


@mcp.tool(annotations=_annot("Attach media to post", destructive=True))
@requires("write")
async def attach_media(
    post_id: str | None = None,
    media_urls: list[str] | None = None,
    workspace_id: str | None = None,
    updates: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Set the exact media list on a post: reorder, remove or clear.

    Replaces the post's media with `media_urls` in that order; an empty list
    removes all of it. Appending is `add_media`. PDFs render only on LinkedIn
    (document posts). Leaving a post without media its platform requires
    still saves, with a `publishBlocker` in the result. `updates` sets up to
    25 posts' lists in one call, each answered in `posts`.

    Args:
        post_id: The post ID to set media on.
        media_urls: This workspace's library URLs (list_media). Any other link, another workspace's file included, is refused until add_media(url=...) stores it here.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        updates: Instead: [{post_id, media_urls | media_ids}], each that post's exact list.
    """
    if updates is not None:
        if post_id is not None or media_urls is not None:
            return {
                "error": "invalid_arguments",
                "message": "post_id and media_urls cannot go beside updates: put them in each entry.",
            }
        return await _attach_each(updates, workspace_id)
    if not post_id or media_urls is None:
        return {"error": "invalid_arguments", "message": "post_id and media_urls are required (or updates)."}
    return await _attach_media_via_next(post_id, media_urls, workspace_id)


#: Posts one `attach_media(updates=[...])` sets. People swapped media on many posts a
#: conversation, one call each ("swap video on scheduled posts").
_MAX_ATTACH_UPDATES = 25


async def _attach_each(updates: Any, workspace_id: str | None) -> dict[str, Any]:
    """`attach_media(updates=[...])`: each entry a one-post attach_media, answered alone."""
    if not isinstance(updates, list) or not updates:
        return {"error": "invalid_arguments", "message": "updates is a list: one {post_id, media_urls} entry per post."}
    if len(updates) > _MAX_ATTACH_UPDATES:
        return _too_many_posts(updates, _MAX_ATTACH_UPDATES, "updates")
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        return dict(_NOT_FOUND)
    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    for entry in updates:
        rows.append(await _attach_entry(entry, seen, wid, workspace_id))
    attached = sum(1 for r in rows if r["status"] == "attached")
    payload = {"updatedCount": attached, "failedCount": len(rows) - attached, "posts": rows}
    return await _stamp_connections(payload, wid)


async def _attach_entry(entry: Any, seen: set[str], wid: str, workspace_id: str | None) -> dict[str, Any]:
    """One `updates` row of attach_media: the entry checked, then that post's exact list set."""
    if not isinstance(entry, dict):
        return {"postId": None, "status": "failed", "error": "invalid_arguments",
                "message": "Each entry in updates is an object with a post_id and media_urls or media_ids."}
    fields = {_camel_to_snake(str(k)): v for k, v in entry.items()}
    pid = fields.pop("post_id", None) or fields.pop("id", None)
    fields.pop("id", None)
    if not isinstance(pid, str) or not pid.strip():
        return {"postId": None, "status": "failed", "error": "invalid_arguments",
                "message": "Each entry in updates needs a post_id."}
    pid = pid.strip()

    def failed(code: str, message: str, **extra: Any) -> dict[str, Any]:
        return {"postId": pid, "status": "failed", "error": code, "message": message, **extra}

    unknown = sorted(k for k in fields if k not in ("media_urls", "media_ids"))
    if unknown:
        return failed("invalid_arguments", f"{', '.join(unknown)} cannot be set in updates; it takes post_id and media_urls or media_ids.")
    urls, ids = fields.get("media_urls"), fields.get("media_ids")
    if (urls is None) == (ids is None) or not isinstance(urls if ids is None else ids, list):
        return failed("invalid_arguments", "Each entry takes one list: media_urls or media_ids ([] clears the media).")
    if pid in seen:
        return failed("duplicate_post_id", "This post already has an entry in this call; put its whole list in one.")
    seen.add(pid)
    if ids is not None:
        urls, not_found = await _resolve_library_items(wid, ids, [])
        if not_found:
            return failed("media_not_found", "Not in this workspace's media library: list_media shows what is.", notFound=not_found)
    out = await _attach_media_via_next(pid, urls, workspace_id, stamp=False)
    if out.get("error") or out.get("notAttached"):
        return {"postId": pid, **{k: v for k, v in out.items() if k not in ("postId", "success")}, "status": "failed"}
    return {"postId": pid, "status": "attached",
            **{k: out[k] for k in ("mediaCount", "publishBlocker", "originalityWarning") if k in out}}


async def _attach_media_via_next(
    post_id: str, media_urls: list[str], workspace_id: str | None, *, stamp: bool = True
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
        return dict(_NOT_FOUND)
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
        return _with_import_step(
            refusal.payload, user_wid, "attach_media takes those in the post's full `media_urls` list, in order."
        )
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
            return await _post_not_found(post_id, user_wid)
        if reason == "post_already_published":
            refusal = _published_post_refusal({"status": "published"}, post_id) or {}
            # A media change on a live post is refused whatever the list; the
            # model asking was most often freeing a library file the post holds.
            return {**refusal, "nextStep": f"{_PUBLISHED_MEDIA_STAYS} {refusal.get('nextStep', '')}".strip()}
        if reason == "idea_refused":
            return {**(miss.get("refusal") or {}), "postId": post_id, "notAttached": True}
        if reason == "publish_blocked":
            # A scheduled post keeps its old media rather than taking a list
            # the platform would refuse at its time; the guard's refusal says why.
            return {
                **(miss.get("refusal") or {}),
                "postId": post_id,
                "message": miss.get("message") or "",
                "notAttached": True,
            }
        return failed

    result: dict[str, Any] = {"success": True, "postId": post_id, "mediaCount": len(media_urls)}
    if post_id in (answer.get("ideas") or []):
        result["isIdea"] = True
    blocker = (answer.get("publishBlockers") or {}).get(post_id)
    if blocker:
        result["publishBlocker"] = blocker
    if answer.get("originalityWarning"):
        result["originalityWarning"] = answer["originalityWarning"]
    return await _stamp_connections(result, user_wid) if stamp else result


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
        return _too_many_posts(merged, _MAX_ATTACH_POSTS, "attach_to_post_ids", ids=True)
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
    return await _append_media_via_next(wid, new_urls, post_ids, updated_by=updated_by)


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
    out = {
        "attached": answer.get("attached") or [],
        "notAttached": answer.get("notAttached") or [],
        "publishBlockers": answer.get("publishBlockers") or {},
    }
    if answer.get("ideas"):
        # The attached ids that are saved ideas, not posts (no platform check).
        out["ideas"] = answer["ideas"]
    if answer.get("awaitingSend"):
        # A held ChatGPT send this file completed (#3555): sent now, or why not.
        out["awaitingSend"] = answer["awaitingSend"]
    return out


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


_SUBTITLE_MIME_TYPES = frozenset(
    {"application/x-subrip", "application/x-srt", "text/srt", "application/srt", "text/vtt"}
)

#: Where a caption file goes instead of add_media. An AI sent a video's Spanish
#: `.srt` here, read a list of media types, and published without captions (#3026).
_CAPTIONS_HINT = (
    "A caption or subtitle file is not media, so add_media does not take it. YouTube captions go "
    "on the video once it is published: update_post with post_id and "
    'platform_options={"captions": [{"language": "es", "srt": "<the file\'s text>"}]}, where '
    "`language` is the track's language code and `srt` is the SRT or WebVTT file's text, not a link. "
    "Where the channel does not allow it yet, update_post answers with why."
)


def _is_subtitle_file(mime_type: str | None, name: str | None) -> bool:
    """A caption track by its declared type, or by a `.srt` / `.vtt` name or link."""
    if (mime_type or "").split(";")[0].strip().lower() in _SUBTITLE_MIME_TYPES:
        return True
    path = urlparse(name or "").path.lower()
    return path.endswith((".srt", ".vtt"))


def _with_captions_hint(out: dict[str, Any], mime_type: str | None, name: str | None) -> dict[str, Any]:
    """An `unsupported_type` refusal for a caption file, naming where captions go."""
    if out.get("code") == "unsupported_type" and _is_subtitle_file(mime_type, name):
        out["error"] = _CAPTIONS_HINT
    return out


def _mb(n: int) -> str:
    if n >= 1024 * 1024 * 1024:
        return f"{round(n / (1024 * 1024 * 1024))} GB"
    return f"{round(n / (1024 * 1024))} MB"


# Where a file past the link-fetch cap can still go. A link is fetched whole
# into the agent's memory, so that path stops at `urlFetchBytes`; the upload
# endpoint, a ChatGPT attachment and the web app's Media page stream straight
# to storage and take video and PDF up to `videoPdfBytes`, the web's ceiling.
_BIG_FILE_HINT = (
    f"Video and PDF up to {_mb(upload_size_cap_for_mime('video/mp4') or 0)} can still be "
    "added: attached in a ChatGPT chat, `add_media(file=...)`; from a shell or sandbox, "
    "`add_media(upload={})` and one curl; otherwise ask the user to upload it on the "
    "Media page of the antwork.io web app, then attach it with `list_media` + "
    "`add_media(media_ids=[...])`."
)

#: The caps a ChatGPT attachment meets, as one phrase: the same as an upload's.
_CHATGPT_FILE_CAPS = (
    f"{_mb(upload_size_cap_for_mime('image/png') or 0)} for images, "
    f"{_mb(upload_size_cap_for_mime('video/mp4') or 0)} for video and PDF"
)


def _chatgpt_file_failure_response(failure: Any) -> dict[str, Any]:
    """The `add_media(file=...)` error for a ChatGPT attachment that was not stored.

    Was one sentence for every cause, "too big, or the link expired", scored
    `unexpected` without saying which. Each cause
    now answers with its own code: the file over the cap and ChatGPT's expired
    link are the user's to fix and score as refusals; a storage failure of ours
    keeps `storage_failed`, which still scores as a defect.
    """
    code = getattr(failure, "code", None) or "storage_failed"
    if code == "too_large":
        size = f" ({_mb(failure.size)})" if getattr(failure, "size", None) else ""
        cap = (
            f"The limit for this type of ChatGPT attachment is {_mb(failure.max_size)}. "
            if getattr(failure, "max_size", None)
            else f"The limits for a ChatGPT attachment are {_CHATGPT_FILE_CAPS}. "
        )
        return {
            "error": (
                f"The file is too large to take from ChatGPT{size}. {cap}Ask the user to make it "
                "smaller (a shorter or compressed video, or a lighter export) and attach it again."
            ),
            "code": "too_large",
        }
    if code == "transfer_timeout":
        return {
            "error": (
                f"The file did not finish copying from ChatGPT within {_CHATGPT_FILE_SECONDS // 60} "
                "minutes, so nothing was stored. Ask the user to upload it on the Media page of the "
                "antwork.io web app (`libraryUrl` from add_media or list_media), then attach it with "
                "`list_media` + `add_media(media_ids=[...])`."
            ),
            "code": "transfer_timeout",
        }
    if code == "remote_http_error" or code in ("fetch_failed", "fetch_timeout"):
        status = getattr(failure, "status", None)
        why = f" (HTTP {status})" if status else ""
        return {
            "error": (
                f"ChatGPT's download link for this file did not work{why}: those links are short-lived. "
                "Ask the user to attach the file again in this chat, then call add_media(file=...) "
                "straight away."
            ),
            "code": "chatgpt_file_expired",
            **({"httpStatus": status} if status else {}),
        }
    if code in ("unsupported_type", "empty_file", "storage_limit_reached"):
        return _url_upload_failure_response(failure)
    return {
        "error": "The file downloaded from ChatGPT but could not be stored. Try again in a moment.",
        "code": "storage_failed",
    }


def _host_refused_next_step(host: str | None) -> str:
    """What to do after a host answers 401/403: not another link on it.

    Without this, an agent goes on to try other links on the same host, each
    refused the same way and each spending the URL limit.
    """
    where = f"{host} " if host else "This host "
    return (
        f"{where}blocks automated downloads, so other links on it will fail the same way; "
        "do not try them. Add the file with `add_media(file=...)` if it is in this chat, "
        "or `add_media(upload={})` and one curl if it is on disk or in a sandbox."
    )


def _drive_picker_enabled() -> bool:
    """Whether the Media page's Google Drive picker is live (`DRIVE_PICKER_ENABLED`)."""
    from app.config import DRIVE_PICKER_ENABLED

    return DRIVE_PICKER_ENABLED


#: `private_link`, per drive: who withheld the file, and the sharing setting that fixes it.
_PRIVATE_LINK_DRIVES = {
    "google_drive": ("Google", "set General access to 'Anyone with the link'"),
    "google_docs": ("Google", "set General access to 'Anyone with the link'"),
    "dropbox": ("Dropbox", "set the link to 'Anyone with this link can view'"),
    "onedrive": ("OneDrive", "choose 'Anyone with the link can view'"),
}


#: A Google Drive file's `private_link`, by the reason Drive's answer gave
#: (`driveWithheldReason` in `src/lib/media/share-links.ts`). The usual
#: refusal (#3046) is a redirect to Google's sign-in, i.e. Restricted sharing,
#: and every other link from the same Drive then fails the same way until the
#: files are shared.
_DRIVE_REASON_MESSAGES = {
    "restricted": (
        "Google did not hand over the file: Drive asked for a sign-in, so its General access is "
        "Restricted (links copied from the Drive app start that way), or it was deleted. The fix "
        "is in Google Drive: Share > General access > 'Anyone with the link', then add_media with "
        "the same link again. Sharing the folder that way covers every file in it. Until then, "
        "every link from that Drive with the same setting fails the same way: do not try more of them."
    ),
    "not_found": (
        "Google did not hand over the file: Drive says it does not exist (deleted, or the link is "
        "mistyped). A fresh link from the file's Share button in Drive is the fix."
    ),
    "quota_exceeded": (
        "Google did not hand over the file: Drive is holding back downloads of it for now, because "
        "many people downloaded it in the last day. Its sharing is fine. Trying again in a few hours "
        "works, or the file comes in through `add_media(file=...)` if it is attached in this chat, "
        "or `add_media(upload={})` from a shell or sandbox."
    ),
}

#: Other ways a private Drive file gets in, with no sharing change.
_DRIVE_PRIVATE_ALTERNATIVES = (
    "Without changing the sharing: `add_media(file=...)` if the file is attached in this chat, "
    "or the post's `mediaUrl` (or the Media page of the Antwork web app), where it uploads "
    "from the device."
)


def _url_upload_failure_response(
    failure: UrlUploadFailure, host: str | None = None, wid: str | None = None
) -> dict[str, Any]:
    """The `add_media(url=...)` error for a URL that did not become a file.

    One message per cause, each naming what to do next, because the old
    single "Failed to download file from URL" sent models back to the same
    link (including chatgpt.com and claude.ai conversation pages that can
    never be a file). *host* names
    the host in a 401/403's `nextStep`. With *wid*, a private Google Drive
    link also gets `driveUrl`, the Media page where the user picks the files
    from their Drive, private ones included.
    """
    if failure.code == "remote_http_error":
        status = failure.status
        if status in (401, 403):
            # Agents retried the same Canva signed export link after a
            # 403, which also spent the URL-fetch rate limit.
            why = (
                f"The host refused the download (HTTP {status}): the link has expired, needs a "
                "login or blocks downloads. Do not retry this same link; it will fail the same "
                "way. Ask the user for a fresh export or a direct, public link."
            )
        elif status in (404, 410):
            why = f"The host says the file does not exist (HTTP {status}). The link may be wrong or expired."
        elif status is not None and status >= 500:
            why = f"The host had an error (HTTP {status}). Trying again later may work."
        else:
            why = f"The host answered HTTP {status} instead of the file."
        ask = "" if status in (401, 403) else " Ask the user for a direct, public link to the file."
        msg = f"{why}{ask} {_LOCAL_FILE_HINT}"
    elif failure.code == "not_a_file":
        msg = (
            "That link is a web page, not a file: a chat or share page (for example a chatgpt.com "
            "or claude.ai conversation link) or a gallery page. Pass a direct link to the image, "
            f"video or PDF itself. {_LOCAL_FILE_HINT}"
        )
    elif failure.code == "private_link":
        # Drive, Dropbox and OneDrive share links are fetched from the file
        # behind them (`src/lib/media/share-links.ts`); this is the drive
        # refusing that file.
        who, setting = _PRIVATE_LINK_DRIVES.get(failure.provider or "", _PRIVATE_LINK_DRIVES["google_drive"])
        what = "folder" if failure.folder else "document" if failure.provider == "google_docs" else "file"
        drive_file = failure.provider in (None, "google_drive") and not failure.folder
        if drive_file and failure.reason in _DRIVE_REASON_MESSAGES:
            msg = _DRIVE_REASON_MESSAGES[failure.reason]
        else:
            msg = (
                f"{who} did not hand over the {what}: it is private, deleted, or the link is wrong. "
                f"The fix is in {who if who != 'Google' else 'Google Drive'}: open Share, {setting}, "
                "and send the same link again. Retrying it before that fails the same way."
            )
        if drive_file and failure.reason not in ("not_found", "quota_exceeded"):
            msg += f" {_DRIVE_PRIVATE_ALTERNATIVES}"
        # The restricted wording already names the shared folder.
        if drive_file and failure.reason is None and _drive_picker_enabled():
            msg += (
                " With several files, one public folder is easier: put them in one Drive folder, "
                "share the folder as 'Anyone with the link' and send its link (`add_media(url=<folder "
                "link>)` adds every image, video and PDF in it, in name order)."
            )
    elif failure.code == "empty_folder":
        msg = (
            "That Google Drive folder is public but holds no image, video or PDF (subfolders are "
            "not read). Ask the user to put the files in the folder itself, or send the file links."
        )
    elif failure.code == "folder_link":
        msg = (
            "That link is a folder, not a file. Ask the user for the share link of the file "
            "itself (open the file in the folder, then copy its link)."
        )
    elif failure.code == "design_link":
        # A Canva / InVideo design page answers 403 or HTML (`designToolLink` in share-links.ts).
        tool = "InVideo" if failure.provider == "invideo" else "Canva"
        msg = (
            f"That is a {tool} page, not a file: {tool} does not hand its designs to other apps "
            "from a design or share link."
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
        # An AI holding a local or sandbox file has no public link to give, so
        # without a way forward it retries other forms of the same address (#3064).
        msg = (
            "That URL is not a public internet address (localhost, a private or internal host), "
            "so it cannot be fetched. Do not retry this address or another form of it. Use a "
            f"public https link. {_LOCAL_FILE_HINT}"
        )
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
    if failure.code == "remote_http_error" and failure.status in (401, 403):
        out["nextStep"] = _host_refused_next_step(host)
    if (
        failure.code == "private_link"
        and failure.provider == "google_drive"
        and failure.reason not in ("not_found", "quota_exceeded")
        and wid
        and _drive_picker_enabled()
    ):
        # One user's AI sent private Drive links in a row,
        # each refused. The picker reads private files with the user's own pick.
        out["driveUrl"] = _workspace_page_url(wid, "media") + "?source=drive"
        out["nextStep"] = (
            "Send the user `driveUrl` once for every private Drive file in this batch (not one "
            "message per file): on that page they press Google Drive and pick the files, private "
            "ones included, and Antwork gets only the files they pick. When they say it is done, "
            "call add_media again with the same links: each picked file answers from the library. "
            "Or they put the files in one Drive folder shared as 'Anyone with the link' and send "
            "the folder link, which add_media(url=...) takes whole. Do not try more Drive links "
            "before they have done one of the two."
        )
    if failure.code == "design_link":
        tool = "InVideo" if failure.provider == "invideo" else "Canva"
        out["nextStep"] = (
            f"Ask the user to download the file from {tool} (Share, then Download, as PNG, JPG, "
            "MP4 or PDF) and attach it in this chat (`add_media(file=...)`) or send it with "
            "`add_media(upload={})`. Other links to the same design fail the same way."
        )
    return out


class UploadRequest(BaseModel):
    """`add_media(upload=...)`: what is known about a file to be sent by curl.

    Both optional. The endpoint reads the type from the bytes; when given, they
    are checked against the caps before an address is issued.
    """

    mime_type: str | None = None
    byte_size: int | None = None


# `upload` also takes a bare string, so a file path sent there reaches the tool
# and gets the way on (`_upload_given_a_path`) instead of pydantic's "Input
# should be a valid dictionary" (Claude Cowork, 2026-11-28, #3546). The
# advertised schema is still the object alone.
_UploadArg = Annotated[
    UploadRequest | str | None,
    WithJsonSchema(
        {
            "anyOf": [
                {
                    k: v
                    for k, v in UploadRequest.model_json_schema().items()
                    if k != "description"
                },
                {"type": "null"},
            ]
        }
    ),
]


# The ChatGPT file argument, advertised as the plain object the Apps SDK
# documents (`ChatGptFile`'s own schema), while the argument model still
# accepts `null`. A model fills unused arguments with null often enough that
# refusing it would fail calls that use another source.
def _coerce_partial_chatgpt_file(value: Any) -> Any:
    """Turn a reference ChatGPT sent without a URL into one the refusal handles.

    ChatGPT sometimes passes `file` as a bare string (a `file_…` id or a file
    name such as `1000000001.mp4`) or as `{file_id}` with no `download_url`.
    Schema validation rejected those before the tool ran, so the model got a
    pydantic dump instead of the way out (2026-10-29). With
    no URL there is nothing to fetch either way; an empty `download_url`
    reaches `_add_chatgpt_file`'s "no fetchable file reference" answer.
    """
    if isinstance(value, str):
        return {"download_url": "", "file_id": value}
    if isinstance(value, dict) and "download_url" not in value:
        return {"download_url": "", "file_id": str(value.get("file_id") or ""), **value}
    return value


_ChatGptFileArg = Annotated[
    ChatGptFile | None,
    BeforeValidator(_coerce_partial_chatgpt_file),
    WithJsonSchema(
        {
            k: v
            for k, v in ChatGptFile.model_json_schema().items()
            if k not in ("title", "description")
        }
    ),
]

_ADD_MEDIA_SOURCES = "`file`, `url`, `urls`, `upload`, or `media_ids` / `media_urls`"


def _invalid_add_media(message: str) -> dict[str, Any]:
    return {"error": "invalid_arguments", "message": message}


def _no_file_received(wid: str, post_ids: list[str]) -> dict[str, Any]:
    """`add_media` with no source: the file the user meant never reached the call.

    ChatGPT sends this when an attachment does not come through (no `file`, or
    only `workspace_id`): conversations ended on the bare refusal.
    The way on is the user's, so the answer is said to them.
    """
    link_key, link = (
        ("mediaUrl", _post_edit_url(wid, post_ids[0], "media"))
        if post_ids
        else ("libraryUrl", _workspace_page_url(wid, "media"))
    )
    where = "the post's `mediaUrl`" if post_ids else "`libraryUrl`, the Media page"
    if _calling_from_terminal():
        # A terminal client has the file on disk and can PUT it, which a chat
        # cannot: telling it to "attach it in the chat" sent an Antwork CLI user round in
        # empty calls (2026-11-13).
        cli = client_surface(get_client_name()) == "antwork_cli"
        return {
            "error": "no_file_received",
            "message": (
                "No file came through: this call has no `file`, `url`, `urls`, `upload` or "
                "`media_ids`. A file on this machine goes in with `upload`."
            ),
            "recoverable": True,
            "nextStep": (
                "`antwork upload <path> [post_id ...]` uploads a local file and attaches it in one step."
                if cli
                else (
                    "Call add_media(upload={}, attach_to_post_ids=[...]): it returns a one-time "
                    "`uploadUrl`, and `curl -sS -X PUT --data-binary @<path> '<uploadUrl>'` "
                    "stores the file and attaches it. For several large files, ask for "
                    "each address right before its upload and send one to three at a time."
                )
            ),
            link_key: link,
        }
    return {
        "error": "no_file_received",
        "message": (
            "No file came through: this call has no `file`, `url`, `urls`, `upload` or "
            "`media_ids`. If the user attached one in the chat, it did not reach Antwork."
        ),
        "recoverable": True,
        "nextStep": (
            "Tell the user the file did not come through, and ask them to attach it again "
            f"in the chat, or to upload it at {where}. A public link to it works too "
            "(`add_media(url=...)`)."
        ),
        link_key: link,
    }


def _upload_given_a_path(wid: str, post_ids: list[str], path: str) -> dict[str, Any]:
    """`add_media(upload="<path>")`: a file path where the object goes.

    Antwork cannot read the caller's disk, so the path alone gets nowhere; the
    answer is the two steps that do (#3546), with the path already in the curl,
    and the link where the user adds the file when the sandbox cannot send it.
    """
    link_key, link = (
        ("mediaUrl", _post_edit_url(wid, post_ids[0], "media"))
        if post_ids
        else ("libraryUrl", _workspace_page_url(wid, "media"))
    )
    targets = f"attach_to_post_ids={post_ids!r}" if post_ids else "attach_to_post_ids=[...]"
    out: dict[str, Any] = {
        "error": "upload_is_a_path",
        "message": (
            "`upload` takes an object, not a file path: Antwork cannot read a file on this "
            "machine. The file is sent to a one-time address instead."
        ),
        "recoverable": True,
        "nextStep": (
            f"Call add_media(upload={{}}, {targets}): it returns a one-time `uploadUrl`, and "
            f"`curl -sS -X PUT --data-binary @{shlex.quote(path.strip())} '<uploadUrl>'` stores "
            "the file and attaches it. If this environment cannot send the file, give the user "
            f"`{link_key}`, where they add it themselves."
        ),
        link_key: link,
    }
    if client_surface(get_client_name()) == "antwork_cli":
        out["nextStep"] = (
            f"`antwork upload {shlex.quote(path.strip())} [post_id ...]` uploads the file and "
            "attaches it in one step."
        )
    return out


@mcp.tool(
    name="add_media",
    annotations=_annot("Add media", open_world=True),
    meta={"openai/fileParams": ["file"]},
)
@requires("media")
async def add_media(
    file: _ChatGptFileArg = None,
    url: str | None = None,
    urls: list[str] | None = None,
    upload: _UploadArg = None,
    media_ids: list[str] | None = None,
    media_urls: list[str] | None = None,
    attach_to_post_ids: list[str] | None = None,
    workspace_id: str | None = None,
    fit: str | None = None,
    title: str | None = None,
    description: str | None = None,
    suggested_time: str | None = None,
) -> dict[str, Any]:
    """Store files in the media library and append them to posts, in one call.

    Exactly one source: `file`, `url` / `urls`, `upload`, or `media_ids` /
    `media_urls` (already in the library, from list_media).

    `attach_to_post_ids` lists every post it goes on; nothing already there is
    removed (`attach_media` sets the exact list). The result names the posts
    that got it (`attached`), those that did not and why (`notAttached`), and
    those that still cannot publish (`publishBlockers`). A file is never read
    into the call as base64.

    PNG, JPEG, GIF, WebP, AVIF images up to 10 MB (converted at publish,
    no re-export); MP4, MOV, WebM video and PDF up
    to 1 GB by `upload` or `file`, 100 MB by `url`.

    Shorts, Reels, TikToks and stories are vertical (9:16) video: a landscape
    one shrunk onto a padded vertical frame reads as a repost.

    Args:
        file: A file the user attached to a ChatGPT conversation. ChatGPT
            fills it in and Antwork downloads it; it is never synthesized.
            ChatGPT's mobile apps send no usable file, which the result says.
        url: Public HTTPS URL of the file (e.g. an AI-generated image already
            hosted), or a Google Drive, Docs, Slides, Dropbox or OneDrive share
            link as the user copied it. Antwork downloads it.
        urls: Up to 10 such links in one call, e.g. a carousel's slides, in
            order. If any fails, none is attached; `results` has one entry
            per link.
        upload: A file in a shell or code-execution sandbox: `{}` returns a
            one-time `uploadUrl` on this server (10 minutes; videos 1-3 at a
            time), and `curl -sS -X PUT --data-binary @<path> '<uploadUrl>'`
            stores and attaches it; that response is the result. `mime_type`
            and `byte_size` are optional.
        media_ids: Library media ids to add to the posts.
        media_urls: Library media URLs to add to the posts.
        attach_to_post_ids: Every post to add the media to, up to 20 per call (a saved idea's id adds it to that idea).
        workspace_id: Workspace ID or name. Optional if the user has only one.
        fit: "crop" (centre) or "pad" (blurred background): each image on
            `attach_to_post_ids` whose aspect ratio the post's platform
            refuses is replaced by a copy at the nearest ratio it takes (the
            original stays in the library; `fitted` lists the copies).
            Images only. With no source, it fits the posts' current media.
        title: One video's title, kept in the library; never replaces its own.
        description: The same, for its description.
        suggested_time: When it could go out, ISO 8601 with offset. Schedules nothing.
    """
    if isinstance(upload, str) and not upload.strip():
        upload = None
    sources = [
        name
        for name, present in (
            ("file", file is not None),
            ("url", bool(url and url.strip())),
            ("urls", bool(urls)),
            ("upload", upload is not None),
            ("library", bool(media_ids) or bool(media_urls)),
        )
        if present
    ]
    if len(sources) > 1:
        return _invalid_add_media(
            f"Pass exactly one source: {_ADD_MEDIA_SOURCES}. Got: {', '.join(sources)}."
        )

    details = _video_details(title, description, suggested_time)
    if "error" in details:
        return details
    if details and (fit is not None or sources == ["urls"] or media_urls or len(media_ids or []) > 1):
        return _invalid_add_media(
            "`title`, `description` and `suggested_time` describe one video: `file`, `url`, `upload` or "
            "one id in `media_ids`, without `fit`."
        )

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    post_ids = _merge_post_ids(attach_to_post_ids)
    if isinstance(post_ids, dict):
        return post_ids
    if not sources and fit is None:
        return _no_file_received(wid, post_ids)
    if isinstance(upload, str):
        return _upload_given_a_path(wid, post_ids, upload)

    if fit is not None and sources == ["upload"]:
        # The bytes arrive after this call, so the fit cannot run yet: hand over
        # the address, attached as usual, and say the one call that fits it
        # (refused outright before: 2026-11-09, #2690).
        ticket = await _add_upload_address(wid, upload, post_ids)
        if "error" not in ticket and post_ids:
            ticket["fitNext"] = (
                f"After the PUT, call add_media(attach_to_post_ids={post_ids!r}, fit={fit!r}) "
                "to fit it to the post's aspect ratio."
            )
        return await _stamp_connections(ticket, wid)
    if fit is not None:
        fitted = await _add_media_fitted(
            wid, fit, sources[0] if sources else None, post_ids,
            file=file, url=url, urls=urls, media_ids=media_ids, media_urls=media_urls,
        )
        return await _stamp_connections(fitted, wid)

    source = sources[0]
    if source == "file":
        result = await _add_chatgpt_file(wid, file, post_ids, details)
    elif source == "url":
        result = await _add_from_url(wid, url.strip(), post_ids)
        if details and "error" not in result:
            result.update(await _fill_details(wid, result.get("mediaId"), details))
    elif source == "urls":
        result = await _add_from_urls(wid, urls or [], post_ids)
    elif source == "upload":
        result = await _add_upload_address(wid, upload, post_ids, details)
    elif details:
        result = await _add_library_video(wid, (media_ids or [""])[0], post_ids, details)
    else:
        result = await _add_library_items(wid, media_ids or [], media_urls or [], post_ids)
    return await _stamp_connections(result, wid)


# `VIDEO_TITLE_MAX` / `VIDEO_DESCRIPTION_MAX` in `src/lib/media/video-details.ts`.
_VIDEO_TITLE_MAX = 500
_VIDEO_DESCRIPTION_MAX = 5000
_DETAILS_VIDEO_ONLY = "Only a video keeps a title, a description and a suggested time; this file is not one."


def _video_details(title: str | None, description: str | None, suggested_time: str | None) -> dict[str, Any]:
    """The details one `add_media` call gives its video, as the app stores them, or a refusal.

    Checked before the file moves, so a bad time never costs an upload.
    """
    details: dict[str, Any] = {}
    for name, value, limit in (
        ("title", title, _VIDEO_TITLE_MAX),
        ("description", description, _VIDEO_DESCRIPTION_MAX),
    ):
        text = (value or "").strip()
        if len(text) > limit:
            return _invalid_add_media(f"`{name}` is at most {limit} characters; got {len(text)}.")
        if text:
            details[name] = text
    when = (suggested_time or "").strip()
    if when:
        try:
            parsed = datetime.fromisoformat(when)
        except ValueError:
            # error-reporting: log-only — the caller's text, refused with the format.
            parsed = None
        if parsed is None or parsed.tzinfo is None:
            return _invalid_add_media(
                "`suggested_time` is an ISO 8601 date and time with its offset, such as 2027-01-14T17:00:00+01:00."
            )
        details["suggestedAt"] = parsed.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    return details


async def _fill_details(wid: str, media_id: Any, details: dict[str, Any]) -> dict[str, Any]:
    """Give a video already in the library the details it does not have yet.

    `add_media` only ever adds, so text someone wrote is kept. The file is
    stored by now: a failure here is part of the answer, not the answer.
    """
    if not isinstance(media_id, str) or not media_id:
        return {"detailsNotSaved": "The link held several files; the details describe one video."}
    try:
        return await asyncio.to_thread(
            nextjs_client.fill_video_details, wid, media_id, actor_id=get_user_id(), details=details
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — not a video, or gone from the library.
        if refusal.payload.get("error") == "not_a_video":
            return {"detailsNotSaved": _DETAILS_VIDEO_ONLY}
        return {"detailsNotSaved": "The video is no longer in the library."}
    except nextjs_client.InternalServerError as exc:
        # error-reporting: log-only — the file is stored; the answer says its details are not, and how to send them again.
        logger.error("[MCP add_media] details not saved: %s", exc)
        return {"detailsNotSaved": "The details could not be saved. The same call with `media_ids` saves them."}


async def _add_library_video(
    wid: str, media_id: str, post_ids: list[str], details: dict[str, Any]
) -> dict[str, Any]:
    """`add_media(media_ids=[one], title=...)`: its details, and the posts when there are any."""
    urls, not_found = await _resolve_library_items(wid, [media_id], [])
    if not urls:
        return _library_items_not_found(not_found)
    filled = await _fill_details(wid, media_id.strip(), details)
    if not post_ids:
        return {"success": "detailsNotSaved" not in filled, "mediaUrls": urls, **filled}
    return {**await _add_library_items(wid, [media_id], [], post_ids), **filled}


_STORAGE_LIMIT = "storage_limit_reached"


def _is_storage_refusal(refusal: nextjs_client.InternalRefusal) -> bool:
    """The owner's media storage is full (`checkMediaStorage` in Next.js)."""
    return refusal.payload.get("error") == _STORAGE_LIMIT


def _storage_refusal(wid: str, payload: dict[str, Any]) -> dict[str, Any]:
    """`storage_limit_reached` as add_media answers it.

    Next.js words it (`userMessage`, `upgradeUrl`: `limitReply('storage')`),
    and the model relays it rather than retrying. The Media page is where files
    are deleted to make room, so its link rides along.
    """
    return {
        "upgradeUrl": _billing_url("mcp_storage", wid, reason="storage_limit"),
        **payload,
        "libraryUrl": _workspace_page_url(wid, "media"),
    }


def details_result(details: dict[str, Any] | None, media_type: str) -> dict[str, Any]:
    """What a newly stored file's answer says about the details sent with it."""
    if not details:
        return {}
    return {"details": details} if media_type == "video" else {"detailsNotSaved": _DETAILS_VIDEO_ONLY}


async def _stored_response(
    wid: str,
    url: str,
    post_ids: list[str],
    mime_type: str,
    url_hint: str | None,
    *,
    size: int | None = None,
    details: dict[str, Any] | None = None,
    **extra: Any,
) -> dict[str, Any]:
    """Register a stored file in the library, attach it, and say what happened."""
    duration_seconds = await _measure_video_duration(url, mime_type)
    # The library record is the app's (`registerMedia`), the one every other
    # door writes; this service only moved the bytes.
    try:
        registered = await asyncio.to_thread(
            lambda: nextjs_client.register_media(
                wid,
                actor_id=get_user_id(),
                url=url,
                mime_type=mime_type,
                url_hint=url_hint,
                duration_seconds=duration_seconds,
                size=size,
                **({"details": details} if details else {}),
            )
        )
    except nextjs_client.InternalRefusal as refusal:
        if not _is_storage_refusal(refusal):
            raise
        # error-reporting: log-only — the storage limit, met by a concurrent
        # upload after this file's check. Not in the library, so not kept.
        await asyncio.to_thread(delete_stored_media, url)
        return _storage_refusal(wid, refusal.payload)
    media_id, media_type = registered["mediaId"], registered["type"]
    response: dict[str, Any] = {
        "success": True,
        "url": url,
        "mediaId": media_id,
        "type": media_type,
        **extra,
        **details_result(details, media_type),
    }
    if post_ids:
        response.update(await _attach_to_posts(wid, url, post_ids, updated_by=get_user_id()))
    return response


#: How long `add_media(file=...)` gives one ChatGPT attachment to reach
#: storage: room for a 1 GB video at the speeds between OpenAI's file host and
#: Cloud Storage, inside the service's 900 s request timeout. Past it the
#: transfer is cancelled and the answer routes the file to the Media page.
_CHATGPT_FILE_SECONDS = 240


def _delete_abandoned_transfer(transfer: asyncio.Future) -> None:
    """Delete a ChatGPT file that reached storage after its call gave up on it."""
    if transfer.cancelled() or transfer.exception() is not None:
        return
    stored = transfer.result()
    if not isinstance(stored, UrlUploadFailure):
        # Off the event loop: the delete is a network call.
        asyncio.get_running_loop().run_in_executor(None, delete_stored_media, stored.url)


async def _add_chatgpt_file(
    wid: str, file: ChatGptFile, post_ids: list[str], details: dict[str, Any] | None = None
) -> dict[str, Any]:
    """`add_media(file=...)`: download a ChatGPT attachment server-side.

    The only local-file path on ChatGPT: its tool runtime has no shell holding
    the attachment, so an upload address has nothing to send. The bytes never
    enter the conversation, so a 1 GB video costs the same context as a 10 KB
    one, and they stream to storage (`stream_url_to_storage`), never held whole.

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
            "nextStep": (
                "Tell the user the file did not come through, and ask them to attach it again "
                "in the chat (from chatgpt.com on a computer, if they are on the phone app), or "
                "to upload it at the link here."
            ),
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
        # The owner's media storage (`checkMediaStorage`): asked with the
        # declared length before storage opens, and with the real size before
        # the stored object is finalized.
        storage_refusal: dict[str, Any] = {}
        actor_id = get_user_id()

        def admit(size: int) -> bool:
            try:
                nextjs_client.check_media_storage(wid, actor_id=actor_id, size=size)
            except nextjs_client.InternalRefusal as refusal:
                # error-reporting: log-only — the storage limit is the owner's
                # plan, kept for the answer; any other refusal fails open.
                if _is_storage_refusal(refusal):
                    storage_refusal.update(refusal.payload)
                    return False
                logger.warning("[MCP add_media file] storage check refused (%s)", refusal.payload.get("error"))
            except Exception as exc:
                # error-reporting: log-only — fails open, as `checkMediaStorage` does.
                logger.warning("[MCP add_media file] storage check failed (%s)", type(exc).__name__)
            return True

        # Streamed to storage, never held whole, so video and PDF take the
        # same `videoPdfBytes` ceiling as an upload. The transfer stops itself
        # at its deadline and cancels the partial upload; the outer wait is
        # only for a thread stuck past that in one network read.
        deadline = time.monotonic() + _CHATGPT_FILE_SECONDS
        transfer = asyncio.ensure_future(
            asyncio.to_thread(
                stream_url_to_storage, wid, file.download_url, prefix="upload", admit=admit, deadline=deadline
            )
        )
        try:
            done, _ = await asyncio.wait({transfer}, timeout=_CHATGPT_FILE_SECONDS + 45)
        except asyncio.CancelledError:
            # error-reporting: log-only — re-raised; the cancellation is the
            # caller's. The call went away (the client hung up): nobody will register
            # what the thread stores, so it is deleted when it lands.
            transfer.add_done_callback(_delete_abandoned_transfer)
            raise
        if not done:
            # error-reporting: log-only — no `exc_info`, so the bridge in
            # `analytics/errors.py` leaves it alone. A stalled read from
            # OpenAI's file host is their latency, not a line of our code.
            # The file this call gave up on never reaches the library, so a
            # transfer that does finish later is deleted, not left behind.
            transfer.add_done_callback(_delete_abandoned_transfer)
            logger.error("[MCP add_media file] transfer still running after %ss", _CHATGPT_FILE_SECONDS + 45)
            return _chatgpt_file_failure_response(UrlUploadFailure("transfer_timeout"))
        stored = transfer.result()

        if storage_refusal:
            return _storage_refusal(wid, storage_refusal)
        if isinstance(stored, UrlUploadFailure):
            return _with_captions_hint(_chatgpt_file_failure_response(stored), file.mime_type, file.file_name)

        return await _stored_response(
            wid,
            stored.url,
            post_ids,
            stored.content_type,
            file.file_name or None,
            size=stored.size,
            details=details,
            fileName=file.file_name,
        )
    except Exception as e:
        logger.error("[MCP add_media file] Error: %s", e, exc_info=True)
        return {"error": "Failed to store the file from ChatGPT."}


def _url_rate_limited(user_id: str, wait: float) -> dict[str, Any]:
    """The URL limit's refusal: the exact wait, and what counts."""
    logger.warning("[MCP add_media url] rate limited user=%s", user_id)
    # The exact wait, and that every call before it fails: a Claude Code
    # session attaching a migrated queue's videos sent eight at once, then
    # eight more a minute later (prd, 2026-10-31), all refused.
    return {
        "error": (
            f"Too many URL uploads in a short time. Try again in {max(1, round(wait / 60))} "
            "minute(s), or use `add_media(upload={})` for local files."
        ),
        "retryAfterSeconds": max(1, round(wait)),
        "hint": (
            f"At most {url_fetch_limiter.limit} links that could not be stored are fetched per "
            f"{round(url_fetch_limiter.window / 60)} minutes; every call before `retryAfterSeconds` "
            "is refused the same way, parallel ones too. Links that store a file do not count, nor "
            "one added in the last 24 hours. Check the failing links before retrying them: a host "
            "that answered 401/403 refuses its other links too."
        ),
    }


async def _add_from_url(
    wid: str, source_url: str, post_ids: list[str], *, allow_folder: bool = True
) -> dict[str, Any]:
    """`add_media(url=...)`: fetch a public link server-side (SSRF-safe).

    A link this workspace stored in the last 24 hours answers with that file
    and is not fetched again, so it costs nothing against the URL limit: in prd
    (2026-10-25) a scheduler re-attached one OneDrive video every 30 seconds
    and was refused from the 21st time on.

    A public Google Drive folder link becomes its media files, in name order
    (at most `_MAX_URLS`), added and attached as `urls` are (2026-11-18: one user's AI sent Drive file links one by one). Not inside `urls`
    (*allow_folder* false): a folder there would turn one entry into many.
    """
    user_id = get_user_id()
    wait = url_fetch_limiter.peek(user_id)
    if wait:
        reused = await _add_from_url_via_next(wid, source_url, post_ids, reuse_only=True)
        if reused is not None:
            return reused
        return _url_rate_limited(user_id, wait)
    # The slot is taken before the fetch, so calls in parallel cannot all pass
    # an empty count, and given back once the fetch stored a file: only fetches
    # that store nothing (what a scan through us is made of) count.
    taken = url_fetch_limiter.retry_after(user_id)
    if taken:
        # The last slot went to a call running beside this one.
        return _url_rate_limited(user_id, taken)
    result = await _add_from_url_via_next(wid, source_url, post_ids)
    if isinstance(result, dict) and "_folder" in result:
        # Listing stored nothing; each file takes its own slot below.
        url_fetch_limiter.release(user_id)
        return await _add_from_drive_folder(wid, result["_folder"], post_ids, allow_folder=allow_folder)
    if isinstance(result, dict) and (result.get("reused") or (result.get("url") and not result.get("error"))):
        url_fetch_limiter.release(user_id)
    return result


async def _add_from_drive_folder(
    wid: str, folder: dict[str, Any], post_ids: list[str], *, allow_folder: bool
) -> dict[str, Any]:
    """A public Drive folder's media files (the media-ingest route lists them), as `urls`."""
    if not allow_folder:
        return {
            "error": (
                "A Google Drive folder link goes alone in `url`, not inside `urls`: it adds every "
                "file in the folder by itself."
            ),
            "code": "folder_link",
        }
    links = [link for link in folder.get("links") or [] if isinstance(link, str)]
    total = folder.get("total") if isinstance(folder.get("total"), int) else len(links)
    result = await _add_from_urls(wid, links, post_ids)
    result["folder"] = {"filesInFolder": total, "filesTaken": len(links), "names": folder.get("names") or []}
    if total > len(links):
        result["folderNote"] = (
            f"The folder holds {total} images, videos and PDFs; the first {len(links)} by name were "
            "taken. For the others, send their file links or a folder with only those."
        )
    return result


# Links one `add_media(urls=[...])` call fetches: a carousel's worth.
_MAX_URLS = 10


def _host_refused(result: dict[str, Any]) -> bool:
    return result.get("code") == "remote_http_error" and result.get("httpStatus") in (401, 403)


async def _add_from_urls(wid: str, urls: list[str], post_ids: list[str]) -> dict[str, Any]:
    """`add_media(urls=[...])`: several links, fetched in order, attached as one set.

    Agents attached carousels one `add_media(url=...)` call at a time (2026-11-09). Each link is
    fetched exactly as `_add_from_url` fetches one (limits, 24-hour reuse,
    refusals), so a link stored here costs nothing against the URL limit and
    a failed one counts once, as it would alone. One exception: after a host
    answers 401/403, the call's other links on that host are not fetched (a
    file stored from them in the last 24 hours is still reused), so one
    blocking host costs one slot, not ten.

    The files go on the posts only when every link stored one. A carousel
    published with a slide missing is wrong in a way the user sees only once
    it is live, so a partial set attaches nothing and says which links failed;
    the stored ones stay in the library for `add_media(media_ids=[...])`.
    """
    wanted: list[str] = list(
        dict.fromkeys(u.strip() for u in urls if isinstance(u, str) and u.strip())
    )
    if not wanted:
        return _invalid_add_media("`urls` holds no link.")
    if len(wanted) > _MAX_URLS:
        return _invalid_add_media(f"`urls` takes at most {_MAX_URLS} links per call; got {len(wanted)}.")

    results: list[dict[str, Any]] = []
    refused_hosts: dict[str, dict[str, Any]] = {}
    for link in wanted:
        host = _url_host(link)
        refusal = refused_hosts.get(host) if host else None
        if refusal is not None:
            reused = await _add_from_url_via_next(wid, link, [], reuse_only=True)
            if reused is not None:
                results.append({"sourceUrl": link, **reused})
                continue
            results.append(
                {
                    "sourceUrl": link,
                    "error": (
                        f"Not fetched: {host} refused another link in this call "
                        f"(HTTP {refusal.get('httpStatus')})."
                    ),
                    "code": "remote_http_error",
                    "httpStatus": refusal.get("httpStatus"),
                    "skipped": True,
                    "nextStep": refusal.get("nextStep") or _host_refused_next_step(host),
                }
            )
            continue
        out = await _add_from_url(wid, link, [], allow_folder=False)
        out = dict(out) if isinstance(out, dict) else {"error": "Failed to upload media."}
        if host and _host_refused(out):
            refused_hosts[host] = out
        results.append({"sourceUrl": link, **out})

    stored = [r for r in results if r.get("url") and not r.get("error")]
    failed = [r for r in results if not (r.get("url") and not r.get("error"))]
    if not failed:
        response: dict[str, Any] = {
            "success": True,
            "mediaUrls": [r["url"] for r in stored],
            "mediaIds": [r.get("mediaId") for r in stored],
            "results": results,
        }
        if post_ids:
            response.update(
                await _attach_to_posts(wid, response["mediaUrls"], post_ids, updated_by=get_user_id())
            )
        return response

    # The first failure's own words and code lead, so the call reads and
    # scores (`mcp_results`) as that link's refusal would alone.
    first = failed[0]
    response = {
        "error": first.get("error") or "Failed to upload media.",
        **({"code": first["code"]} if first.get("code") else {}),
        "failedCount": len(failed),
        "storedMediaIds": [r.get("mediaId") for r in stored],
        "results": results,
    }
    if first.get("nextStep"):
        response["nextStep"] = first["nextStep"]
    if post_ids:
        response.update(
            {
                "attached": [],
                "notAttached": [
                    {
                        "postId": pid,
                        "reason": "incomplete_media_set",
                        "message": (
                            f"{len(failed)} of {len(results)} links failed, so none was attached: "
                            "the post would go out with files missing. Replace the failing links, "
                            "then attach the whole set in order with `add_media(media_ids=[...])`; "
                            "`storedMediaIds` are already in the library."
                        ),
                    }
                    for pid in post_ids
                ],
                "publishBlockers": {},
            }
        )
    return response


async def _add_from_url_via_next(
    wid: str, source_url: str, post_ids: list[str], *, reuse_only: bool = False
) -> dict[str, Any] | None:
    """`_add_from_url` with the fetch, store and library record in Next.js.

    Answers exactly as the Python path does: the route's failure is the same
    `UrlUploadFailure`, worded by `_url_upload_failure_response`, and a stored
    file is registered there with the type the Python derives, then attached
    here by `_attach_to_posts`. With `reuse_only`, only a file this workspace
    stored from the link in the last 24 hours, else None.
    """
    try:
        logger.info("[MCP add_media url] workspace=%s host=%s (via Next.js)", wid, _url_host(source_url))
        try:
            answer = await asyncio.to_thread(
                lambda: nextjs_client.ingest_media(
                    wid, source_url, actor_id=get_user_id(), **({"reuse_only": True} if reuse_only else {})
                )
            )
        except httpx.TimeoutException:
            # error-reporting: log-only — the route's own fetch gives up at 60s;
            # past that the remote host is slow, not a line of ours.
            logger.error("[MCP add_media url] upload timed out after 60s")
            return {"error": "Upload timed out after 60 seconds."}
        if answer.get("reuseMiss"):
            return None
        if isinstance(answer.get("folder"), dict):
            # A public Drive folder: its files' links, added by `_add_from_url` as `urls`.
            return {"_folder": answer["folder"]}
        failure = answer.get("failure")
        if isinstance(failure, dict):
            return _with_captions_hint(
                _url_upload_failure_response(
                    UrlUploadFailure(
                        str(failure.get("code") or "storage_failed"),
                        status=failure.get("status"),
                        size=failure.get("size"),
                        max_size=failure.get("maxSize"),
                        provider=failure.get("provider"),
                        folder=failure.get("folder") is True,
                        reason=failure.get("reason") if isinstance(failure.get("reason"), str) else None,
                    ),
                    host=_url_host(source_url) or None,
                    wid=wid,
                ),
                None,
                source_url,
            )
        response: dict[str, Any] = {
            "success": True,
            "url": answer["url"],
            "mediaId": answer["mediaId"],
            "type": answer["type"],
        }
        if answer.get("reused"):
            response["reused"] = True
        if post_ids:
            response.update(await _attach_to_posts(wid, answer["url"], post_ids, updated_by=get_user_id()))
        return response
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a coded refusal from the route: the
        # storage limit is the owner's plan, worded by Next.js; any other is
        # the route's decision, already its own to report.
        if _is_storage_refusal(refusal):
            return _storage_refusal(wid, refusal.payload)
        logger.error("[MCP add_media url] Next.js refused: %s", refusal.payload.get("error"))
        return {"error": "Failed to upload media."}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own `$exception`.
        logger.error("[MCP add_media url] Next.js failed: %s", e)
        return {"error": "Failed to upload media."}
    except Exception as e:
        logger.error("[MCP add_media url] Error: %s", e, exc_info=True)
        return {"error": "Failed to upload media."}


# ChatGPT's code sandbox usually has no internet access: an upload address handed
# to ChatGPT may never receive a file, and an agent can report the upload as
# "blocked" and reuse an old image.
# A file in the conversation goes through `file` instead. Facts, not orders:
# ChatGPT flags imperative tool output as a "Suspicious Instruction".
CHATGPT_UPLOAD_NOTE = (
    "ChatGPT's code sandbox usually cannot reach this address, so a PUT from it "
    "fails with a connection error. A file in this conversation, uploaded by the "
    "user or generated here, goes in with add_media(file=...), which Antwork "
    "downloads itself; a public link goes in with add_media(url=...). When "
    "neither works, a publish_post or schedule_post the user approved for these "
    "posts is held for the image instead of going out without it: the user adds "
    "the image at the post's `mediaUrl` (Antwork emails them that link too) and "
    "the post goes out then."
)


def _calling_from_chatgpt() -> bool:
    return client_surface(get_client_name()) == "chatgpt"


# Claude on claude.ai (web and desktop chats) runs code in a sandbox that only
# reaches the websites the user allowed, and our upload host is not on the
# default list, so an upload from there fails, and the block was only named
# inside the upload reply, after the image was
# already made. So it is named as soon as a draft needs media, with the exact
# path in claude.ai's settings (checked against the settings page 2026-11-09).
# Facts, not orders, as with CHATGPT_UPLOAD_NOTE.
CLAUDE_AI_SETTINGS_PATH = (
    "Settings > Capabilities > Create and edit files > Use the internet while "
    "making files (on) > Allowed websites > Manage > add {host}"
)


def _claude_ai_upload_note(host: str) -> str:
    return (
        f"Claude's code sandbox on claude.ai can only reach the websites the user "
        f"allowed, and {host} is not on its default list, so a file made or saved "
        f"there cannot be uploaded until the user adds it once: "
        f"{CLAUDE_AI_SETTINGS_PATH.format(host=host)}. Without that, the user "
        "attaches the file in Antwork at the post's `mediaUrl`, and a public link "
        "goes in with add_media(url=...)."
    )


def _calling_from_claude_ai() -> bool:
    return client_surface(get_client_name()) == "claude_web"


# Claude Code also runs in Anthropic's cloud (sessions at claude.ai/code and
# routines), behind the environment's network policy rather than claude.ai's
# chat setting, and there the PUT can be refused without a word reaching us.
# The path is from the cloud environments page of the Claude Code docs
# (checked 2026-12-07); a routine inherits its environment's policy.
CLAUDE_CODE_CLOUD_NETWORK_PATH = (
    "claude.ai/code > environment selector > the environment's settings > "
    "Network access: Limited > Allowed domains > add {host} (or Full), then "
    "Save changes"
)


def _claude_code_cloud_upload_note(host: str) -> str:
    return (
        "In a Claude Code cloud session or routine, the environment's network "
        "access decides which domains are reachable; the user allows "
        f"{host} once at {CLAUDE_CODE_CLOUD_NETWORK_PATH.format(host=host)}. "
        "A routine uses its environment's policy on every run."
    )


def _calling_from_claude_code() -> bool:
    return client_surface(get_client_name()) == "claude_code"


#: Clients that usually run on the user's machine, with the file on disk and a
#: shell that can PUT it to an upload address. Claude Code can also run in a
#: cloud environment with a network allowlist (`_claude_code_cloud_upload_note`).
TERMINAL_SURFACES = frozenset(
    {"antwork_cli", "claude_code", "codex", "cursor", "vscode", "gemini_cli", "antigravity_cli", "openclaw"}
)


def _calling_from_terminal() -> bool:
    return client_surface(get_client_name()) in TERMINAL_SURFACES


def _with_claude_ai_media_note(result: dict[str, Any]) -> dict[str, Any]:
    """`claudeAiMedia` on a claude.ai draft that still needs its image or video."""
    if not isinstance(result, dict) or not _calling_from_claude_ai():
        return result
    rows = result.get("posts") if isinstance(result.get("posts"), list) else []
    needs_media = result.get("mediaRequired") or any(
        isinstance(row, dict) and row.get("mediaRequired") for row in rows
    )
    if needs_media:
        host = urlparse(AGENT_PUBLIC_URL).hostname or AGENT_PUBLIC_URL
        result["claudeAiMedia"] = _claude_ai_upload_note(host)
    return result


def _upload_too_large(byte_size: int, limit: int, mime_type: str | None) -> dict[str, Any]:
    """`add_media(upload=...)` declaring a file over its type's cap.

    The same `too_large` the upload endpoint answers. Both sizes are in MB with
    a decimal, because `_mb` rounds a file 1% over the 1 GB cap to "1 GB". The
    Media page has the same cap, so the way forward is a smaller file.
    """
    kind = "an image" if mime_type and mime_type.startswith("image/") else "a video or PDF"
    mib = 1024 * 1024
    return {
        "error": "too_large",
        "message": (
            f"The file is {byte_size / mib:,.1f} MB, over the {limit / mib:,.0f} MB "
            f"({_mb(limit)}) limit for {kind}. The Media page of the web app has the "
            "same limit. Ask the user to export or compress the file below "
            f"{limit / mib:,.0f} MB, then call add_media again with the new file."
        ),
        "byteSize": byte_size,
        "maxBytes": limit,
    }


async def _add_upload_address(
    wid: str, upload: UploadRequest, post_ids: list[str], details: dict[str, Any] | None = None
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
            if _is_subtitle_file(mime_type, None):
                return {"error": "unsupported_mime_type", "message": _CAPTIONS_HINT}
            return {
                "error": "unsupported_mime_type",
                "message": (
                    f"Unsupported mime_type {mime_type!r}. Allowed: image/png, "
                    "image/jpeg, image/gif, image/webp, image/avif, video/mp4, "
                    "video/quicktime, video/webm, application/pdf."
                ),
            }
    # 0 is a model's placeholder for "size unknown", not a size: on 2026-10-18
    # one agent sent it for an image and a video and was refused twice. The
    # endpoint checks the real bytes anyway.
    if byte_size and byte_size < 0:
        return {
            "error": "invalid_arguments",
            "message": (
                f"byte_size {byte_size} is not a file size: give the file's size in "
                "bytes, or leave byte_size out."
            ),
        }
    if byte_size:
        limit = cap or upload_size_cap_for_mime("video/mp4") or 0
        if byte_size > limit:
            return _upload_too_large(byte_size, limit, mime_type)

    actor_id = get_user_id()

    extra = {"details": details} if details else {}

    def mint() -> str:
        # One more try on a timeout: the route normally answers fast, and a
        # stall of several seconds is followed by a fast answer to the very
        # next call. A ticket minted by a
        # stalled first attempt is never used and expires with its TTL.
        try:
            return nextjs_client.mint_upload_ticket(
                wid, actor_id=actor_id, post_ids=post_ids, size=byte_size or None, **extra
            )
        except nextjs_client.InternalServerError as exc:
            if exc.status_code != 504:
                raise
            return nextjs_client.mint_upload_ticket(
                wid, actor_id=actor_id, post_ids=post_ids, size=byte_size or None, **extra
            )

    try:
        ticket = await asyncio.to_thread(mint)
    except nextjs_client.InternalServerError as exc:
        # error-reporting: log-only — the app timed out twice or answered 5xx;
        # a 5xx route has filed its own $exception (see InternalServerError).
        logger.warning("[MCP add_media upload] upload ticket unavailable: %s", exc)
        return {
            "error": "temporarily_unavailable",
            "message": (
                "Antwork did not answer in time while issuing the upload address. "
                "Call add_media(upload=...) again. If it fails again, the user can "
                "add the file at the post's `mediaUrl` or on the Media page at "
                "`libraryUrl`; `add_media(url=...)` takes a public URL."
            ),
            "retryable": True,
            "libraryUrl": _workspace_page_url(wid, "media"),
        }
    except nextjs_client.InternalRefusal as refusal:
        if not _is_storage_refusal(refusal):
            logger.exception("[MCP add_media upload] upload ticket refused")
            return {"error": "Antwork could not issue an upload address."}
        # error-reporting: log-only — the owner's media storage is full (or
        # `byte_size` would overfill it): no address to hand out.
        return _storage_refusal(wid, refusal.payload)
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
        # Kept on the ticket, and saved with the video once its bytes arrive.
        **({"details": details} if details else {}),
        "instruction": (
            "Run (in your shell or code execution sandbox): "
            f"curl -sS -X PUT --data-binary @<local_path> '{upload_url}'. "
            "The JSON it prints is the result: the stored file's mediaId and url, "
            "and which posts it was attached to (attached / notAttached). No "
            "further Antwork call is needed. The address works once. For several "
            "files, read `severalFiles` first. A web page cannot send it: a "
            "browser fetch or XHR is refused. If the file is only in a browser, "
            "save it to disk and PUT it with curl, pass a public link as "
            "add_media(urls=[...]), or the user adds it at the post's `mediaUrl`."
        ),
        # 17 videos PUT at once over one connection (2026-11-27, #3537): 9 were
        # still arriving at the 900 s request timeout and got a bare 408, with
        # nothing stored. All addresses asked for up front and sent one by one
        # would meet the other limit, the 10-minute start window.
        "severalFiles": (
            f"Each upload must start within {UPLOAD_TICKET_TTL // 60} minutes of "
            f"this address and finish within {UPLOAD_REQUEST_TIMEOUT // 60} minutes. "
            "With more than a few large files (videos), ask for each address right "
            "before its own upload and send one to three at a time: uploads sent "
            "all at once share the connection, and one still arriving after "
            f"{UPLOAD_REQUEST_TIMEOUT // 60} minutes is cut (HTTP 408) and nothing "
            "is stored. After a 408 or an interrupted upload, call "
            "add_media(upload=...) again for a new address; files already stored "
            "stay attached."
        ),
        # A sandbox with a network allowlist (Claude's code execution) refuses
        # the PUT until the user allows our host. Seen 2026-10-15 with the old
        # storage.googleapis.com address: blocked, the model base64-encoded the
        # file into an upload tool, which failed. Naming the block and its fix
        # stops that improvisation.
        "ifUploadBlocked": (
            f"The upload goes to {upload_host}. If it cannot connect (a sandbox "
            "network allowlist), the user can allow that domain: on claude.ai "
            f"under {CLAUDE_AI_SETTINGS_PATH.format(host=upload_host)}, then retry "
            f"the same command within {UPLOAD_TICKET_TTL // 60} minutes. "
            + (
                _claude_code_cloud_upload_note(upload_host) + " "
                if _calling_from_claude_code()
                else ""
            )
            + "Otherwise the user adds the file "
            "in Antwork: the post's `mediaUrl` opens it in the composer with media "
            "open, and `libraryUrl` is the Media page. A blocked upload leaves the "
            "draft without its file, so the user is told of the block and given "
            "the post's `mediaUrl`, also in a run nobody is watching."
        ),
        "libraryUrl": _workspace_page_url(wid, "media"),
        **({"chatgpt": CHATGPT_UPLOAD_NOTE} if _calling_from_chatgpt() else {}),
        **({"claudeAi": _claude_ai_upload_note(upload_host)} if _calling_from_claude_ai() else {}),
    }


def _is_workspace_storage_url(media_url: str, wid: str) -> bool:
    """A Firebase Storage download URL for an object under this workspace."""
    try:
        parsed = urlparse(media_url)
    except ValueError:
        # error-reporting: log-only — an unparseable string is simply not one.
        return False
    if not is_download_url(media_url):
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

    urls, not_found = await _resolve_library_items(wid, media_ids, media_urls)
    if not urls:
        return _library_items_not_found(not_found)

    result = await _attach_to_posts(wid, urls, post_ids, updated_by=get_user_id())
    response: dict[str, Any] = {"success": True, "mediaUrls": urls, **result}
    if not_found:
        response["notFound"] = not_found
    return response


def _library_items_not_found(not_found: list[str]) -> dict[str, Any]:
    return {
        "error": "media_not_found",
        "message": (
            "None of those are in this workspace's media library. `list_media` "
            "lists what is there."
        ),
        "notFound": not_found,
    }


async def _resolve_library_items(
    wid: str, media_ids: list[str], media_urls: list[str]
) -> tuple[list[str], list[str]]:
    """The library URLs behind *media_ids* / *media_urls*, and those not in this workspace."""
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
    return urls, not_found


_FIT_MODES = ("crop", "pad")


async def _add_media_fitted(
    wid: str,
    fit: str,
    source: str | None,
    post_ids: list[str],
    *,
    file: Any,
    url: str | None,
    urls: list[str] | None,
    media_ids: list[str] | None,
    media_urls: list[str] | None,
) -> dict[str, Any]:
    """`add_media(fit=...)`: store the source unattached, then let the app
    append it and replace each image the post's platform refuses for its
    aspect ratio with a fitted copy (`fitPostMedia`, internal post-media-fit
    route). Agents met `image_aspect_ratio` and re-cropped and re-uploaded
    slides themselves (often).
    """
    mode = fit.strip().lower() if isinstance(fit, str) else ""
    if mode not in _FIT_MODES:
        return _invalid_add_media('`fit` is "crop" or "pad".')
    if not post_ids:
        return _invalid_add_media(
            "`fit` needs `attach_to_post_ids`: the post's platform decides the aspect ratio."
        )
    if source == "upload":
        return _invalid_add_media(
            "`fit` works on stored files: upload first, then call "
            "add_media(attach_to_post_ids=[...], fit=...)."
        )

    stored: dict[str, Any] = {}
    new_urls: list[str] = []
    if source == "file":
        stored = await _add_chatgpt_file(wid, file, [])
    elif source == "url":
        stored = await _add_from_url(wid, (url or "").strip(), [])
    elif source == "urls":
        stored = await _add_from_urls(wid, urls or [], [])
    elif source == "library":
        new_urls, not_found = await _resolve_library_items(wid, media_ids or [], media_urls or [])
        if not new_urls:
            return _library_items_not_found(not_found)
        stored = {"mediaUrls": new_urls, **({"notFound": not_found} if not_found else {})}
    if "error" in stored:
        return stored
    if source in ("file", "url") and stored.get("url"):
        new_urls = [stored["url"]]
    elif source == "urls" or (source == "url" and stored.get("mediaUrls")):
        # A Drive folder link in `url` stores a set, as `urls` does.
        new_urls = list(stored.get("mediaUrls") or [])

    try:
        answer = await asyncio.to_thread(
            nextjs_client.fit_post_media, wid, post_ids, new_urls, mode=mode, actor_id=get_user_id()
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — a refusal the model acts on (a file
        # outside the library, too many posts).
        return {**refusal.payload, **({"storedMediaUrls": new_urls} if new_urls else {})}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP add_media fit] route failed: %s", e)
        return {"error": "Failed to fit the media.", **({"storedMediaUrls": new_urls} if new_urls else {})}
    except Exception:
        logger.exception("[MCP add_media fit] failed for workspace %s", wid)
        return {"error": "Failed to fit the media.", **({"storedMediaUrls": new_urls} if new_urls else {})}
    return {"success": True, **stored, **answer}


@mcp.tool(annotations=_annot("Delete media item", destructive=True))
@requires("media")
async def delete_media(
    media_id: str | None = None, workspace_id: str | None = None, media_ids: list[str] | None = None
) -> dict[str, Any]:
    """Delete a media item from the workspace media library.

    The item leaves the library and can no longer be attached to posts;
    this call does not erase the stored file itself. `media_ids` deletes up
    to 50 in one call, each answered in `media`; one still on a post answers
    `media_in_use` with its `usedInPosts` and a `nextStep` (a published post's
    media cannot be detached), and the rest still go.

    Args:
        media_id: The media item ID to delete.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        media_ids: Several media items to delete, instead of media_id.
    """
    ids = _dispatch_ids(media_ids, media_id)
    if not ids:
        return {"error": "invalid_arguments", "message": "media_id or media_ids is required."}
    if len(ids) == 1:
        return await _delete_media_via_next(ids[0], workspace_id)
    if len(ids) > _MAX_BULK_UPDATE:
        return {"error": "too_many_media", "message": f"At most {_MAX_BULK_UPDATE} items per call; send the rest in another call."}
    # "clear the media library": agents sent long runs of delete_media
    # calls, one file each.
    rows: list[dict[str, Any]] = []
    for mid in ids:
        out = await _delete_media_via_next(mid, workspace_id, stamp=False)
        if out.get("error"):
            rows.append({"mediaId": mid, **out, "status": "failed"})
        else:
            rows.append({"mediaId": mid, "status": "deleted"})
    deleted = sum(1 for r in rows if r["status"] == "deleted")
    payload: dict[str, Any] = {"deletedCount": deleted, "failedCount": len(rows) - deleted, "media": rows}
    wid = await resolve_workspace_id(workspace_id)
    return await _stamp_connections(payload, wid) if wid else payload


async def _delete_media_via_next(media_id: str, workspace_id: str | None, *, stamp: bool = True) -> dict[str, Any]:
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
            return _media_in_use_refusal(payload)
        return {"error": "Media not found."}
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP delete_media] route failed: %s", e)
        return {"error": f"Failed to delete media {media_id}."}
    except Exception as e:
        logger.error("[MCP delete_media] Error: %s", e, exc_info=True)
        return {"error": f"Failed to delete media {media_id}."}
    done = {"success": True, "deletedMediaId": media_id}
    return await _stamp_connections(done, user_wid) if stamp else done


#: What a file held by a published post can still become. attach_media refuses
#: any media change on a live post, so "remove it from the post first" could not
#: be carried out there.
_PUBLISHED_MEDIA_STAYS = (
    "Media cannot be detached from a published post. To free the file, either keep it, or, only if the user "
    "agrees, delete_post on that post without delete_from_platforms: it removes Antwork's record and the "
    "live post stays on the network."
)


def _media_in_use_refusal(payload: dict[str, Any]) -> dict[str, Any]:
    """`delete_media`'s `media_in_use`, with a next step that fits the posts holding the file.

    A draft or scheduled post can have the file taken off with attach_media; a
    published one cannot, so it is named apart with what is possible instead.
    """
    in_use = payload.get("usedInPosts") or []
    name = payload.get("name") or "That file"
    published = [
        str(p.get("id"))
        for p in in_use
        if isinstance(p, dict) and p.get("status") == "published" and p.get("id")
    ]
    others = len(in_use) - len(published)
    detach = (
        "Take it off the draft or scheduled post(s) with attach_media (that post's media_urls without it), "
        "then delete it."
    )
    if not published:
        message = f"{name} is attached to {len(in_use)} post(s). Remove it from them first, then delete it."
        next_step = detach
    else:
        held = f"{len(published)} published post(s)"
        if others:
            held += f" and {others} draft or scheduled post(s)"
        message = f"{name} is attached to {held}."
        next_step = _PUBLISHED_MEDIA_STAYS + (f" {detach}" if others else "")
    refusal: dict[str, Any] = {
        "error": "media_in_use",
        "message": message,
        "nextStep": next_step,
        "usedInPosts": in_use,
    }
    if published:
        refusal["publishedPostIds"] = published
    return refusal


# ---------------------------------------------------------------------------
# Workspace identity tools
# ---------------------------------------------------------------------------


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
    account_posting: dict[str, dict[str, Any] | None] | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Change the workspace's identity (name, website, logo), its settings, or its accounts' posting rules, for everyone who works in it.

    Only the fields passed change. The result's `workspace` is the workspace
    as saved, settings included; `accountPosting` the accounts' rules as saved.

    Args:
        name: The workspace / brand name (60 characters max).
        website: Brand website URL.
        logo_url: URL to the brand logo image.
        timezone: IANA timezone for scheduling, e.g. "Europe/Madrid".
        preferred_times: Preferred posting times as HH:MM, e.g. ["09:00", "18:00"].
        tag_outbound_links: Append UTM parameters to links on the workspace's own
            website when a post publishes, so clicks stop reading as "direct"
            traffic. Needs `website` set; no other site's links are touched.
        account_posting: Per account id, the user's own posting rules, as the
            user asked for them: {maxPostsPerDay, minGapMinutes, timezone, slots:
            [{day: 1-7 (Monday=1), time: "HH:MM"}]}. A cadence ("3 a day",
            "at 12:00 and 19:00") is `slots`, which
            schedule_post(scheduled_for="next_slot") fills. maxPostsPerDay and
            minGapMinutes only for a maximum or minimum gap the user states
            ("at most 4 a day", "30 minutes apart"): maxPostsPerDay counts any
            rolling 24 hours, not a calendar day, and both refuse every send
            over them, publish-now included (`account_limit_reached`), so a
            limit equal to the number of daily slots blocks a moved or extra
            post. A null field removes that rule; null in place of the object
            removes all the account's rules.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    # `account_posting` rides here rather than on a new tool: every tool's
    # description loads into every session, and an account's rules are a
    # workspace setting in the user's eyes.
    # One tool where there were two (`update_workspace_identity`,
    # `update_workspace_settings`). Neither was needed from a chat, and both wrote the same
    # document through the same function, so two
    # descriptions in every session's tool list bought nothing.
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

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
    if not account_posting:
        return await _update_workspace_via_next(wid, fields)
    result = await _update_workspace_via_next(wid, fields) if fields else {"success": True}
    if result.get("error"):
        return result
    saved: list[dict[str, Any]] = []
    for account_id, posting in account_posting.items():
        try:
            answer = await asyncio.to_thread(
                nextjs_client.account_posting, wid, actor_id=get_user_id(), account_id=account_id, posting=posting
            )
            saved.append(answer)
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — a refused setting (bad value, role, unknown account), relayed with its code.
            saved.append({"accountId": account_id, **refusal.payload})
        except Exception:
            logger.exception("[MCP update_workspace] account posting write failed")
            saved.append({"accountId": account_id, "error": "Failed to save the posting settings."})
    result["accountPosting"] = saved
    if any(a.get("error") for a in saved):
        result["success"] = bool(fields) or any(not a.get("error") for a in saved)
    return result


# ---------------------------------------------------------------------------
# Instrumentation
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("Report a problem to the Antwork team"))
@requires("read")
async def report_issue(
    what_happened: str,
    expected: str | None = None,
    tool_name: str | None = None,
    post_id: str | None = None,
    workspace_id: str | None = None,
) -> dict[str, Any]:
    """Report what looks like an Antwork defect to the Antwork team, who read every report.

    For a result that contradicts what the call said it did, a user saying
    something did not happen, or a failure with no reason given. Not for a
    refusal that explains itself (limits, `media_required`, plan, reconnect).
    Antwork attaches this session's earlier Antwork tool calls (no other part of the conversation); `what_happened` is the description of what was seen.

    Args:
        what_happened: What went wrong, in plain words, with any error text seen.
        expected: What should have happened instead.
        tool_name: The Antwork tool that misbehaved, if one did.
        post_id: The post involved, if any.
        workspace_id: Workspace ID or name, if one was involved.
    """
    user_id = get_user_id()
    wid = None
    if workspace_id or post_id:
        try:
            wid = await resolve_workspace_id(workspace_id)
        except Exception:
            # error-reporting: log-only — the workspace is context in the report, not a requirement.
            wid = None
    try:
        answer = await asyncio.to_thread(
            nextjs_client.report_issue,
            user_id,
            what_happened=what_happened,
            expected=expected,
            tool_name=tool_name,
            post_id=post_id,
            workspace_id=wid,
            client_name=get_client_name(),
            client_surface=client_surface(get_client_name()),
            trail=recent_calls.trail_for(user_id),
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — `invalid_arguments`: no description; the payload says so.
        return refusal.payload
    except nextjs_client.InternalServerError as e:
        # error-reporting: log-only — the route reported its own failure.
        logger.error("[MCP report_issue] route failed: %s", e)
        return {"error": "The report could not be sent. The user can write to iker.gonzalez@antwork.io."}
    except Exception:
        logger.exception("[MCP report_issue] failed")
        return {"error": "The report could not be sent. The user can write to iker.gonzalez@antwork.io."}
    # Filed in the tracker, the reference is `AW-<n>` and the message promises
    # an email once the fix is released; otherwise the plain acknowledgement.
    return {
        "reported": True,
        "reference": answer.get("reference"),
        "message": answer.get("message")
        or "Reported to the Antwork team, who read every report. Let the user know.",
    }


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
        # Half an emoji in the arguments would otherwise be written, and then
        # fail the result's serialization after the write (text_repair.py).
        kwargs = text_repair.repair(kwargs)
        try:
            result = await fn(*args, **kwargs)
        except Exception as exc:
            mcp_sdk.record_tool_raised(registered_tool_name)
            _note_call(registered_tool_name, kwargs, raised=exc)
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
        # A stored post written before the repair can still carry one.
        result = text_repair.repair(result)
        # The troubleshooting section for a refusal the user acts on (`help_links.py`).
        result = help_links.attach(result)
        mcp_sdk.record_tool_result(result)
        _note_call(registered_tool_name, kwargs, result=result)
        return result

    return wrapped


def _note_call(registered_tool_name: str, kwargs: dict, *, result: Any = None,
               raised: BaseException | None = None) -> None:
    """Add one call to the user's trail for `report_issue` (`recent_calls.py`).

    Never raises: a trail is context for a later report, never a reason for
    the call itself to fail.
    """
    if registered_tool_name == "report_issue":
        return
    try:
        user_id = get_user_id()
        if raised is not None:
            recent_calls.record(user_id, registered_tool_name, kwargs, ok=False,
                                code="is_error", message=type(raised).__name__)
            return
        outcome = (
            mcp_results._reported_error({"structuredContent": result})
            if isinstance(result, dict) else None
        )
        recent_calls.record(
            user_id, registered_tool_name, kwargs,
            ok=outcome is None,
            code=outcome.code if outcome else None,
            message=outcome.message if outcome else None,
        )
    except Exception:
        # error-reporting: log-only — no authenticated user (a test harness) or a
        # bad argument to summarize; the call itself is unaffected.
        logger.debug("[MCP] call trail not recorded for %s", registered_tool_name)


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


def _string_list_params(schema: dict[str, Any] | None) -> dict[str, bool]:
    """The tool's arguments that take only a list of strings, each mapped to
    whether it is a list of ids (`*_ids`).

    An argument that also accepts a plain string (`hashtags`) is left out: the
    tool already handles that string itself.
    """
    out: dict[str, bool] = {}
    for name, prop in ((schema or {}).get("properties") or {}).items():
        options = prop.get("anyOf") or [prop]
        types = {o.get("type") for o in options}
        arrays = [o for o in options if o.get("type") == "array"]
        if (
            arrays
            and types <= {"array", "null"}
            and all((a.get("items") or {}).get("type") == "string" for a in arrays)
        ):
            out[name] = name.endswith("_ids")
    return out


_UNQUOTED_ID_LIST = re.compile(r"^\[?\s*([^\[\]\s,'\"]+(?:\s*,\s*[^\[\]\s,'\"]+)*)\s*\]?$")


def _coerce_string_list(value: Any, ids: bool) -> Any:
    """A list argument that arrived as one string, made into the list it meant.

    A terminal client sends `attach_to_post_ids=[b0840...]` as the literal
    string (unquoted ids are not JSON), and a model sometimes sends a single
    id bare. The SDK then refused the call with a pydantic dump before the
    tool could answer, and the model retried blind (2026-11-13, from the Antwork CLI). A JSON list is
    parsed; for id lists an unquoted `[a,b]`, `a,b` or a bare id is split;
    any other string becomes a one-item list. Text lists are never split on
    commas, since a URL or a caption can hold one.
    """
    if not isinstance(value, str):
        return value
    text = value.strip()
    if not text:
        return None
    if text.startswith("["):
        try:
            parsed = json.loads(text)
        except ValueError:
            # error-reporting: log-only — not JSON is the case handled below.
            parsed = None
        if isinstance(parsed, list):
            return parsed
    if ids:
        match = _UNQUOTED_ID_LIST.match(text)
        if match:
            return [part.strip() for part in match.group(1).split(",")]
        return value
    if text.startswith("[") and text.endswith("]"):
        return [part.strip().strip("'\"") for part in text[1:-1].split(",") if part.strip()]
    return [text]


def _coerce_list_arguments(arguments: Any, list_params: dict[str, bool]) -> Any:
    """Apply `_coerce_string_list` to each list-of-strings argument sent as a string."""
    if not isinstance(arguments, dict) or not list_params:
        return arguments
    return {
        key: _coerce_string_list(value, list_params[key]) if key in list_params else value
        for key, value in arguments.items()
    }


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
    "create_campaign": "Use `create_post(posts=[{account_id, text}, ...])`.",
    "get_engagement_history": "Use `get_performance`, which returns the `daily` and `followers` tables too.",
    "disconnect_social_account": (
        "Disconnecting an account happens in the Antwork web app, at the connectionsUrl "
        "`list_social_accounts` returns, because it can change the bill. Its scheduled posts "
        "go back to drafts, keeping text, media and time."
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


def _legacy_create_campaign(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    out = _present(args, "campaign_id", "media_urls", "scheduled_for", "workspace_id")
    out["posts"] = args.get("variants") or []
    return "create_post", out


def _legacy_retry_failed_post(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    return "publish_post", _present(args, "post_id", "workspace_id")


def _legacy_get_engagement_history(args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    return "get_performance", _present(args, "days", "post_id", "workspace_id")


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
    # Folded into create_post(posts=...) on 2026-11-02; served for a client
    # whose tool list still has it.
    "create_campaign": (
        frozenset({"variants", "campaign_id", "media_urls", "scheduled_for", "workspace_id"}),
        _legacy_create_campaign,
    ),
    # Served for a client whose tool list still has it.
    "get_engagement_history": (frozenset({"days", "post_id", "workspace_id"}), _legacy_get_engagement_history),
}


#: Argument names a tool does not declare but that mean one of its own, per
#: tool: `(the parameter, wrap a single value in a list)`. Applied only when
#: the parameter itself is absent. Kept out of the schema so descriptions stay
#: short; the normalizer would otherwise drop them, and `add_media(url=...,
#: post_id=...)` stored the file without attaching it.
ARGUMENT_ALIASES: dict[str, dict[str, tuple[str, bool]]] = {
    "add_media": {
        "post_id": ("attach_to_post_ids", True),
        "post_ids": ("attach_to_post_ids", False),
        "attach_to_post_id": ("attach_to_post_ids", True),
        "attach_to": ("attach_to_post_ids", False),
        "image_url": ("url", False),
        "video_url": ("url", False),
        "file_url": ("url", False),
        "image_urls": ("urls", False),
    },
}


def _apply_argument_aliases(name: str, arguments: Any) -> Any:
    aliases = ARGUMENT_ALIASES.get(name)
    if not aliases or not isinstance(arguments, dict):
        return arguments
    out = dict(arguments)
    for key in list(out):
        alias = aliases.get(key) or aliases.get(_camel_to_snake(key))
        if alias is None:
            continue
        target, wrap = alias
        value = out.pop(key)
        if target in out or value is None:
            continue
        out[target] = [value] if wrap and not isinstance(value, list) else value
    return out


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
    list_params_by_tool = {tool.name: _string_list_params(tool.parameters) for tool in manager.list_tools()}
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
            arguments = _normalize_tool_arguments(_apply_argument_aliases(name, arguments), known)
            arguments = _coerce_list_arguments(arguments, list_params_by_tool.get(name, {}))
        try:
            return await original_call_tool(name, arguments, *args, **kwargs)
        except ToolError as exc:
            invalid = _schema_validation_error(exc) if name in known_by_tool else None
            if invalid is None:
                raise
            return _invalid_arguments_answer(
                manager, name, arguments, invalid, convert=bool(kwargs.get("convert_result"))
            )

    manager.call_tool = call_tool
    return len(known_by_tool)


def _schema_validation_error(exc: ToolError) -> ValidationError | None:
    """The argument-schema error behind *exc*, when that is what it is.

    `Tool.run` raises `ToolError(...) from ValidationError` when the arguments
    do not match the input schema, before the tool body runs. A crash comes as
    `UnexpectedToolError` and stays one.
    """
    if isinstance(exc, UnexpectedToolError):
        return None
    cause = exc.__cause__
    return cause if isinstance(cause, ValidationError) else None


#: Per tool, the values and one example call that make a refused call
#: retryable. Facts only (AGENTS.md): what an argument takes, never an order.
_INVALID_ARGUMENT_HINTS: dict[str, str] = {
    "manage_routine": (
        f"action is one of {', '.join(_ROUTINE_ACTIONS)}; "
        'e.g. {"action": "list"} lists the workspace\'s routines.'
    ),
}


def _invalid_arguments_message(name: str, exc: ValidationError) -> str:
    """One sentence per rejected argument, in place of pydantic's dump."""
    missing: list[str] = []
    wrong: list[str] = []
    for err in exc.errors(include_url=False, include_input=False):
        field = ".".join(str(part) for part in err.get("loc", ())) or "arguments"
        if err.get("type") == "missing":
            if field not in missing:
                missing.append(field)
        else:
            wrong.append(f"`{field}`: {err.get('msg', 'invalid value')}")
    parts: list[str] = []
    if missing:
        names = ", ".join(f"`{m}`" for m in missing)
        parts.append(f"{names} {'is' if len(missing) == 1 else 'are'} required by {name}.")
    if wrong:
        parts.append(f"Invalid {'argument' if len(wrong) == 1 else 'arguments'} for {name}: {'; '.join(wrong)}.")
    hint = _INVALID_ARGUMENT_HINTS.get(name)
    if hint:
        parts.append(hint)
    return " ".join(parts) or f"Invalid arguments for {name}."


def _invalid_arguments_answer(manager, name: str, arguments: Any, exc: ValidationError, *, convert: bool) -> Any:
    """A schema-rejected call answered like any other refusal.

    The SDK's own answer is pydantic's raw text as `isError`, which reads as
    a crash to the model and scores `unexpected` in `$mcp_tool_call`. The tool
    body never ran, so `_reporting_wrapper` did not record it: this does.
    """
    answer = {"error": "invalid_arguments", "message": _invalid_arguments_message(name, exc)}
    mcp_sdk.record_tool_result(answer)
    _note_call(name, arguments if isinstance(arguments, dict) else {}, result=answer)
    if not convert:
        return answer
    tool = manager.get_tool(name)
    return tool.fn_metadata.convert_result(answer) if tool is not None else answer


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
