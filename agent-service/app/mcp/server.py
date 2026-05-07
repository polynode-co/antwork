"""MCP server exposing Antwork workspace tools and resources.

Runs as a Streamable HTTP transport mounted on the FastAPI app at /mcp.
Authenticates via OAuth Bearer token. The token is user-scoped — a single
token grants access to all workspaces the user belongs to.

If the user has one workspace, it's auto-selected. If multiple, the agent
should call list_workspaces first and pass workspace_id to other tools.
"""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from mcp.server.fastmcp import FastMCP

from mcp.types import TextContent, ToolAnnotations

from app.mcp.auth import require_scope

from app.mcp.generate import generate_post_content, generate_campaign_posts, PLATFORM_LIMITS
from app.firestore.posts import (
    attach_media_to_post,
    create_draft_post,
    delete_media_item,
    delete_post,
    get_media_by_id,
    get_post_by_id,
    get_post_metrics_history,
    get_published_posts_with_metrics,
    get_workspace_media,
    get_workspace_posts,
    update_post,
)
from app.firestore.social_accounts import get_workspace_social_accounts
from app.firestore.voice_profiles import get_workspace_voice_profiles
from app.firestore.workspace import (
    create_workspace as _create_workspace,
    get_workspace,
    get_workspace_daily_metrics,
    get_workspace_settings,
    update_workspace as _update_workspace,
)
from app.mcp.context import (
    get_user_default_workspace_id,
    get_user_id,
    get_user_workspaces,
    resolve_workspace_id,
)
from app.mcp import nextjs_client
from app.storage.firebase_storage import (
    upload_from_url,
    upload_image_to_storage,
)

logger = logging.getLogger(__name__)

VALID_PLATFORMS = {"linkedin", "x", "facebook", "instagram", "threads", "youtube", "tiktok", "pinterest"}
VALID_STATUSES = {"draft", "scheduled"}

NO_WORKSPACE_MSG = (
    "Multiple workspaces — pass `workspace_id` (the user's preferred one, "
    "or pick from the `workspaces` list in this response). After this one "
    "retry the workspace will be auto-set as default and follow-up tool "
    "calls won't need workspace_id again."
)

NO_ACCOUNT_MSG = (
    "No Antwork account found for this user. Sign up at https://antwork.io to get started."
)


async def _resolve_wid(workspace_id: str | None) -> str | dict:
    """Resolve workspace ID. Returns the ID string or an error dict."""
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        workspaces = await get_user_workspaces()
        if not workspaces:
            return {"error": NO_ACCOUNT_MSG}
        if workspace_id:
            return {"error": "Workspace not found or access denied."}
        # Embed the workspace list directly in the error so the model can
        # retry without an extra list_workspaces round trip.
        return {
            "error": NO_WORKSPACE_MSG,
            "workspaces": [{"id": w["id"], "name": w["name"]} for w in workspaces],
        }
    return wid


async def _verify_post_ownership(post_id: str, wid: str) -> dict | None:
    """Verify a post exists and belongs to the workspace. Returns error dict or None."""
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    if post.get("workspaceId") != wid:
        return {"error": "Post not found."}
    return None


def _validate_platforms(platforms: list[str] | None) -> str | None:
    if not platforms:
        return None
    invalid = set(platforms) - VALID_PLATFORMS
    if invalid:
        return f"Invalid platforms: {invalid}. Valid: {sorted(VALID_PLATFORMS)}"
    return None


# ---------------------------------------------------------------------------
# MCP Server instance
# ---------------------------------------------------------------------------

mcp = FastMCP(
    "Antwork",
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
        "- `start_media_upload` is special: when the user has multiple "
        "workspaces and no default, the drop-zone iframe renders a picker. "
        "Don't ask in chat — just call the tool.\n"
        "- `workspace_id` accepts IDs and names, but IDs are exact; prefer "
        "the IDs returned by `list_workspaces` over names that might match "
        "multiple workspaces.\n\n"
        "Post workflow (IMPORTANT):\n"
        "- create_post only creates a DRAFT. It does NOT publish or schedule.\n"
        "- To schedule: call create_post first, then call schedule_post with the returned postId.\n"
        "- To publish now: call create_post first, then call publish_post with the returned postId.\n"
        "- Always complete both steps when the user asks to schedule or publish a post.\n\n"
        "AI content generation:\n"
        "- Use generate_post to create on-brand content from a topic. It uses the workspace identity and per-platform voice profiles.\n"
        "- Use create_campaign to generate a multi-post content plan around a theme.\n"
        "- Both tools auto-create drafts by default — follow up with schedule_post or publish_post.\n"
        "- Use fetch_platform_posts to get recent posts from connected social accounts. "
        "Call it before generate_post or create_campaign when you need context about what was recently posted "
        "(e.g., to avoid repetition or to understand recent themes). Not every generation needs it.\n\n"
        "Media:\n"
        "- Use list_media to find existing images, videos, or PDFs in the workspace library.\n"
        "- Use start_media_upload to give the user a one-time URL they can drop a file on. "
        "ALWAYS prefer this over upload_media when the user attached a file to chat — "
        "base64-encoding their file inside a tool call burns conversation tokens and will "
        "blow the context window even on small phone photos.\n"
        "- Use upload_media only for tiny (<200 KB) images you have a public URL for, "
        "or for AI-generated bytes.\n"
        "- Use attach_media to add media to a post."
    ),
    stateless_http=True,
    json_response=True,
    transport_security={"enable_dns_rebinding_protection": False},
)


# ---------------------------------------------------------------------------
# Tool metadata helpers
# ---------------------------------------------------------------------------

import functools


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

    `destructiveHint` is only meaningful when `readOnlyHint` is False, per
    the MCP spec, so we leave it None for read-only tools.
    """
    return ToolAnnotations(
        title=title,
        readOnlyHint=read_only,
        destructiveHint=None if read_only else destructive,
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
_ANALYTICS_CHART_HTML = Path(__file__).parent / "apps" / "analytics-chart" / "dist" / "mcp-app.html"
_POSTS_TABLE_HTML = Path(__file__).parent / "apps" / "posts-table" / "dist" / "mcp-app.html"
_CONNECTIONS_PANEL_HTML = Path(__file__).parent / "apps" / "connections-panel" / "dist" / "mcp-app.html"
_UPLOAD_ZONE_HTML = Path(__file__).parent / "apps" / "upload-zone" / "dist" / "mcp-app.html"


@mcp.resource("ui://antwork/calendar.html", mime_type="text/html;profile=mcp-app")
async def calendar_app_ui() -> str:
    """Interactive calendar view for scheduled and published posts."""
    return _CALENDAR_HTML.read_text()


@mcp.resource("ui://antwork/post-preview.html", mime_type="text/html;profile=mcp-app")
async def post_preview_app_ui() -> str:
    """Per-platform post preview rendered alongside post tool results."""
    return _POST_PREVIEW_HTML.read_text()


@mcp.resource("ui://antwork/media-gallery.html", mime_type="text/html;profile=mcp-app")
async def media_gallery_app_ui() -> str:
    """Thumbnail-grid view of the workspace media library."""
    return _MEDIA_GALLERY_HTML.read_text()


@mcp.resource("ui://antwork/analytics-chart.html", mime_type="text/html;profile=mcp-app")
async def analytics_chart_app_ui() -> str:
    """SVG line chart for time-series engagement metrics."""
    return _ANALYTICS_CHART_HTML.read_text()


@mcp.resource("ui://antwork/posts-table.html", mime_type="text/html;profile=mcp-app")
async def posts_table_app_ui() -> str:
    """Compact post-list table for list_posts and search_posts."""
    return _POSTS_TABLE_HTML.read_text()


@mcp.resource("ui://antwork/upload-zone.html", mime_type="text/html;profile=mcp-app")
async def upload_zone_app_ui() -> str:
    """In-chat drop-zone iframe for media uploads (start_media_upload)."""
    return _UPLOAD_ZONE_HTML.read_text()


@mcp.resource("ui://antwork/connections-panel.html", mime_type="text/html;profile=mcp-app")
async def connections_panel_app_ui() -> str:
    """Per-platform social connection panel with Connect buttons."""
    return _CONNECTIONS_PANEL_HTML.read_text()


# Tools that return post-shaped payloads light up the same preview app via
# `_meta.ui.resourceUri`. Centralized so all post tools stay in sync.
_POST_UI_META = {"ui": {"resourceUri": "ui://antwork/post-preview.html"}}

# list_media / get_media share one gallery.
_MEDIA_UI_META = {"ui": {"resourceUri": "ui://antwork/media-gallery.html"}}

# Time-series metric tools share one line chart.
_ANALYTICS_UI_META = {"ui": {"resourceUri": "ui://antwork/analytics-chart.html"}}

# list_posts / search_posts share one compact table.
_POSTS_TABLE_UI_META = {"ui": {"resourceUri": "ui://antwork/posts-table.html"}}

# get_connection_urls / list_social_accounts share one connections panel.
_CONNECTIONS_UI_META = {"ui": {"resourceUri": "ui://antwork/connections-panel.html"}}

# start_media_upload renders an in-chat drop-zone iframe.
_UPLOAD_ZONE_UI_META = {"ui": {"resourceUri": "ui://antwork/upload-zone.html"}}


# ---------------------------------------------------------------------------
# Workspace discovery
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("Who am I?", read_only=True))
@requires("read")
async def whoami() -> dict:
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
    return {
        "userId": user_id,
        "email": data.get("email", ""),
        "displayName": data.get("displayName", ""),
        "plan": data.get("plan", ""),
        "subscriptionStatus": data.get("subscriptionStatus", ""),
        "defaultWorkspaceId": data.get("defaultWorkspaceId") or None,
    }


@mcp.tool(annotations=_annot("List workspaces", read_only=True))
@requires("read")
async def list_workspaces() -> dict:
    """List all workspaces the authenticated user belongs to.

    Call this first if you need to know which workspaces are available.
    If the user has only one workspace, other tools auto-select it.
    Each entry is flagged with `isDefault: true` when it matches the
    user's persisted default workspace — that's the one any tool will
    auto-select when `workspace_id` is omitted.

    Each entry also includes a `logoData` field — a small inlined data:
    URL of the workspace logo, used by the MCP App iframes' workspace
    header. Sandbox CSPs block cross-origin image loads, so MCP-App
    consumers should render `logoData`, not `logoUrl`, to display the
    logo.
    """
    workspaces, default_wid = await asyncio.gather(
        get_user_workspaces(),
        get_user_default_workspace_id(),
    )

    # Inline logos so iframe consumers can render them without violating
    # CSPs that block cross-origin image loads. Cached server-side, so
    # repeated calls don't re-download.
    logo_targets = [w["logoUrl"] for w in workspaces if w.get("logoUrl")]
    logo_data_by_url: dict[str, str] = {}
    if logo_targets:
        from app.storage.firebase_storage import to_inline_data_url
        from concurrent.futures import ThreadPoolExecutor

        def _inline(url: str) -> tuple[str, str | None]:
            return url, to_inline_data_url(url)

        with ThreadPoolExecutor(max_workers=min(8, len(logo_targets))) as pool:
            for src, data in pool.map(_inline, logo_targets):
                if data:
                    logo_data_by_url[src] = data

    out = []
    for w in workspaces:
        entry = {
            **w,
            "isDefault": (default_wid is not None and w["id"] == default_wid),
        }
        logo_url = w.get("logoUrl") or ""
        if logo_url and logo_url in logo_data_by_url:
            entry["logoData"] = logo_data_by_url[logo_url]
        out.append(entry)

    return {
        "workspaces": out,
        "totalCount": len(out),
        "defaultWorkspaceId": default_wid,
    }


@mcp.tool(annotations=_annot("Set or clear default workspace"))
@requires("write")
async def set_default_workspace(workspace_id: str | None = None) -> dict:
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
    from app.firestore.client import get_db
    from google.cloud.firestore_v1 import DELETE_FIELD, SERVER_TIMESTAMP

    # Clear path
    if workspace_id is None or (isinstance(workspace_id, str) and not workspace_id.strip()):
        try:
            await asyncio.to_thread(
                lambda: get_db().collection("users").document(user_id).set(
                    {
                        "defaultWorkspaceId": DELETE_FIELD,
                        "updatedAt": SERVER_TIMESTAMP,
                    },
                    merge=True,
                )
            )
        except Exception as e:
            logger.error("[MCP set_default_workspace clear] write failed: %s", e)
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
                    "updatedAt": SERVER_TIMESTAMP,
                },
                merge=True,
            )
        )
    except Exception as e:
        logger.error("[MCP set_default_workspace] write failed: %s", e)
        return {"error": "Couldn't save default workspace. Please try again."}

    name = next((w["name"] for w in await get_user_workspaces() if w["id"] == wid), "")
    return {"success": True, "workspaceId": wid, "name": name}


@mcp.tool(annotations=_annot("Create workspace"))
@requires("write")
async def create_workspace(
    name: str,
    description: str | None = None,
) -> dict:
    """Create a new workspace owned by the authenticated user.

    Use this when the user wants a separate brand / client / project space —
    each workspace has its own connected social accounts, voice profiles,
    posts, and media library. Subsequent tool calls can target the new
    workspace by passing `workspace_id` (its returned ID or its name).

    Args:
        name: Workspace name (required, 1–50 characters).
        description: Optional one-line description.
    """
    if not name or not name.strip():
        return {"error": "Workspace name is required."}
    trimmed = name.strip()
    if len(trimmed) > 50:
        return {"error": "Workspace name must be 50 characters or fewer."}

    user_id = get_user_id()
    try:
        workspace_id = await asyncio.to_thread(
            _create_workspace, user_id, trimmed, description
        )
    except Exception as e:
        logger.error("[MCP create_workspace] Error: %s", e)
        return {"error": "Failed to create workspace. Please try again."}

    # Invalidate the per-request workspace cache so subsequent tool calls
    # in this same MCP session see the new workspace immediately.
    from app.mcp.context import _workspaces_cache
    _workspaces_cache.set(None)

    return {
        "success": True,
        "workspaceId": workspace_id,
        "name": trimmed,
        "description": description or "",
    }


# ---------------------------------------------------------------------------
# Read-only tools
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("List posts", read_only=True), meta=_POSTS_TABLE_UI_META)
@requires("read")
async def list_posts(
    status: str | None = None,
    limit: int = 50,
    workspace_id: str | None = None,
) -> dict:
    """Retrieve recent posts from a workspace.

    Args:
        status: Filter by status: "draft", "scheduled", "published", or "failed".
        limit: Max posts to return (default 50, max 50).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped_limit = min(max(1, limit), 50)
    posts = await asyncio.to_thread(get_workspace_posts, wid, limit=clamped_limit, status=status)
    return {"posts": posts, "totalCount": len(posts)}


@mcp.tool(annotations=_annot("List connected social accounts", read_only=True), meta=_CONNECTIONS_UI_META)
@requires("read")
async def list_social_accounts(workspace_id: str | None = None) -> dict:
    """List the social media accounts currently connected to the workspace.

    Returns one entry per active connection with platform, account name,
    handle, account ID, and token health. Use before publishing or scheduling
    to confirm the target platforms are connected — call get_connection_urls
    if any expected platform is missing.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
    return {"accounts": accounts, "totalCount": len(accounts), "workspaceId": wid}


@mcp.tool(annotations=_annot("Get social-account connection URLs", read_only=True), meta=_CONNECTIONS_UI_META)
@requires("read")
async def get_connection_urls(workspace_id: str | None = None) -> dict:
    """Get OAuth connection URLs for each social platform.

    Returns URLs the user can open in a browser to connect their social
    accounts. The MCP client should present these as clickable links.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    from app.config import NEXTJS_PUBLIC_URL
    from app.mcp.connect_token import mint_connect_token
    from urllib.parse import urlencode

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
        logger.error("[MCP get_connection_urls] %s", e)
        return {"error": str(e)}

    platforms = ["linkedin", "x", "facebook", "instagram", "threads", "youtube", "tiktok", "pinterest"]
    qs = urlencode({"workspaceId": wid, "userId": user_id, "mcpToken": mcp_token})
    urls = {p: f"{base}/api/socials/{p}/connect?{qs}" for p in platforms}

    accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
    connected = {a["platform"] for a in accounts}

    return {
        "connectionUrls": urls,
        "alreadyConnected": sorted(connected),
        "notConnected": sorted(set(platforms) - connected),
        "workspaceId": wid,
    }


@mcp.tool(annotations=_annot("Fetch recent posts from social platforms", read_only=True, open_world=True))
@requires("read")
async def fetch_platform_posts(
    platform: str | None = None,
    max_posts: int = 10,
    workspace_id: str | None = None,
) -> dict:
    """Fetch recent posts from connected social media platforms.

    Retrieves actual published posts from your social accounts (not just
    Antwork drafts), including text, engagement metrics, publish date,
    and permalink. Useful for understanding what you've been posting
    and what's performing well.

    Args:
        platform: Filter to a specific platform (e.g., "linkedin", "x"). If omitted, fetches from all connected platforms.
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

    accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
    if platform:
        accounts = [a for a in accounts if a.get("platform") == platform]

    if not accounts:
        if platform:
            return {"error": f"No connected {platform} account found."}
        return {"error": "No social accounts connected."}

    target_platforms = list({a["platform"] for a in accounts})
    fetched = await _fetch_recent_posts_for_platforms(
        wid, accounts, target_platforms, max_posts_per_account=max_posts
    )

    platforms_result = {}
    total = 0
    for account in accounts:
        p = account["platform"]
        posts = fetched.get(p, [])
        platforms_result[p] = {
            "accountName": account.get("accountName", ""),
            "accountHandle": account.get("accountHandle", ""),
            "posts": posts,
            "postCount": len(posts),
        }
        total += len(posts)

    return {"platforms": platforms_result, "totalPosts": total}


@mcp.tool(name="get_workspace_settings", annotations=_annot("Get workspace settings", read_only=True))
@requires("read")
async def get_workspace_settings_tool(workspace_id: str | None = None) -> dict:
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


@mcp.tool(annotations=_annot("Get voice profiles", read_only=True))
@requires("read")
async def get_voice_profiles(workspace_id: str | None = None) -> dict:
    """Get the per-platform voice profiles extracted from the user's historical posts.

    Each profile captures tone, recurring phrases, post structure, and
    typical hashtag/emoji usage for one platform. Use these to ground
    AI generation so new posts sound like the user — generate_post and
    generate_campaign already pull voice profiles automatically; call
    this tool directly to inspect what was extracted or to surface
    voice characteristics in conversation.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    profiles = await asyncio.to_thread(get_workspace_voice_profiles, wid)
    return {"profiles": profiles, "totalCount": len(profiles)}


@mcp.tool(annotations=_annot("Get voice profile (refresh if stale)"))
@requires("write")
async def get_voice_profile(
    platform: str,
    refresh_if_stale: bool = True,
    max_age_days: int = 30,
    account_id: str | None = None,
    workspace_id: str | None = None,
) -> dict:
    """Get the voice profile for one platform, refreshing it from recent posts if stale.

    Call this BEFORE generating or scheduling a post for a specific platform —
    it ensures the voice profile reflects the user's current writing style.
    If `voiceAnalysis` is missing or `lastVoiceSyncAt` is older than `max_age_days`
    and `refresh_if_stale` is True, this tool will synchronously fetch recent
    posts from the platform and re-run voice analysis (10–30s). Otherwise it
    returns the cached profile immediately.

    Args:
        platform: Platform key (e.g. "linkedin", "x", "facebook", "instagram",
            "threads", "tiktok", "youtube", "pinterest").
        refresh_if_stale: When True, re-analyze if the profile is missing or stale.
            When False, return whatever is cached (or null) without refreshing.
        max_age_days: Profile is considered stale after this many days. Default 30.
        account_id: Specific social account ID. Optional — if omitted, picks the
            most recently connected active account for the platform in this workspace.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    from datetime import datetime, timedelta, timezone

    from app.firestore.client import get_db
    from app.firestore.social_accounts import get_social_account
    from app.tasks.voice_profile import run_voice_profile_for_account
    from google.cloud.firestore_v1.base_query import FieldFilter

    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    def _resolve_account() -> dict | None:
        if account_id:
            acc = get_social_account(account_id)
            if not acc or acc.get("workspaceId") != wid or acc.get("platform") != platform:
                return None
            return acc
        docs = (
            get_db().collection("social_accounts")
            .where(filter=FieldFilter("workspaceId", "==", wid))
            .where(filter=FieldFilter("platform", "==", platform))
            .where(filter=FieldFilter("isActive", "==", True))
            .stream()
        )
        candidates = []
        for doc in docs:
            data = doc.to_dict() or {}
            data["id"] = doc.id
            candidates.append(data)
        if not candidates:
            return None
        candidates.sort(
            key=lambda a: a.get("connectedAt").timestamp() if a.get("connectedAt") and hasattr(a.get("connectedAt"), "timestamp") else 0,
            reverse=True,
        )
        return candidates[0]

    account = await asyncio.to_thread(_resolve_account)
    if not account:
        return {"error": f"No active {platform} account in this workspace"}

    sid = account["id"]
    last_sync = account.get("lastVoiceSyncAt")
    last_sync_dt = last_sync if hasattr(last_sync, "timestamp") else None
    is_stale = (
        account.get("voiceProfileStatus") != "completed"
        or last_sync_dt is None
        or last_sync_dt < datetime.now(timezone.utc) - timedelta(days=max_age_days)
    )

    if is_stale and refresh_if_stale:
        result = await run_voice_profile_for_account(wid, sid, platform)
        if not result.get("success"):
            return {
                "error": result.get("error", "Refresh failed"),
                "platform": platform,
                "accountId": sid,
                "refreshed": False,
            }
        return {
            "platform": platform,
            "accountId": sid,
            "accountHandle": account.get("accountHandle", ""),
            "analysis": result.get("analysis"),
            "postCount": result.get("postCount", 0),
            "lastSyncedAt": datetime.now(timezone.utc).isoformat(),
            "refreshed": True,
        }

    return {
        "platform": platform,
        "accountId": sid,
        "accountHandle": account.get("accountHandle", ""),
        "analysis": account.get("voiceAnalysis"),
        "postCount": account.get("voicePostCount", 0),
        "lastSyncedAt": last_sync_dt.isoformat() if last_sync_dt else None,
        "refreshed": False,
        "stale": is_stale,
    }


@mcp.tool(annotations=_annot("Get performance summary", read_only=True))
@requires("read")
async def get_performance(limit: int = 30, workspace_id: str | None = None) -> dict:
    """Get engagement performance data for published posts.

    Returns lifetime metrics on each published post (total likes, comments,
    shares, impressions accumulated since publish). For per-day historical
    engagement (e.g. "what happened in the last 7 days"), use
    get_engagement_history instead.

    Args:
        limit: Max posts to return (default 30, max 50).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped = min(max(1, limit), 50)
    posts = await asyncio.to_thread(get_published_posts_with_metrics, wid, limit=clamped)
    if not posts:
        return {"posts": [], "summary": None, "message": "No published posts with metrics yet."}
    summary = {"likes": 0, "comments": 0, "shares": 0, "impressions": 0, "postCount": len(posts)}
    for p in posts:
        m = p.get("metrics", {})
        for k in ("likes", "comments", "shares", "impressions"):
            summary[k] += m.get(k, 0)
    return {"posts": posts, "summary": summary}


@mcp.tool(annotations=_annot("Get engagement history", read_only=True), meta=_ANALYTICS_UI_META)
@requires("read")
async def get_engagement_history(
    days: int = 30,
    workspace_id: str | None = None,
) -> dict:
    """Get historical per-day engagement for a workspace over the trailing N days.

    Returns the *real* day-by-day engagement that occurred during the window —
    not lifetime totals on posts published in the window. Each day in the
    returned series shows likes, comments, shares, and impressions that were
    earned on THAT day across all platforms, computed by diffing daily
    cumulative snapshots stored in metrics_history.

    Use this to answer questions like:
      - "How many impressions did I get last week?"
      - "Compare this week's likes vs last week's."
      - "Which day of the last 30 days had the highest engagement?"
      - "Show me the time evolution of my LinkedIn engagement."

    For per-post lifetime metrics (totals since publish), use get_performance
    instead.

    Args:
        days: Trailing window in days (1–365, default 30). Includes today.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    try:
        data = await asyncio.to_thread(get_workspace_daily_metrics, wid, days=days)
    except Exception as e:
        logger.error("[MCP get_engagement_history] Error: %s", e)
        return {"error": f"Failed to fetch engagement history (days={days}): {type(e).__name__}: {e}"}

    series = data.get("series", [])
    if not series or not data.get("platforms"):
        return {
            **data,
            "workspaceId": wid,
            "message": (
                "No daily engagement data available yet for this workspace. "
                "The daily rollup runs once per day — historical data accumulates from when "
                "your posts started being tracked. Use get_performance for lifetime totals."
            ),
        }
    return {**data, "workspaceId": wid}


@mcp.tool(annotations=_annot("Get post by ID", read_only=True), meta=_POST_UI_META)
@requires("read")
async def get_post(post_id: str, workspace_id: str | None = None) -> dict:
    """Get a single post by ID, including aggregated and per-platform metrics.

    Returns the post content, target platforms, status, and the latest
    LIFETIME engagement metrics:
      - `metrics`: aggregated totals across all platforms
        ({likes, comments, shares, impressions})
      - `platformMetrics`: per-platform breakdown
        ({linkedin: {likes, comments, shares, impressions, ...}, x: {...}})
      - `metricsUpdatedAt`: when these numbers were last refreshed

    For per-day historical engagement on this specific post (e.g.
    "what did this post earn each day for the last 14 days"),
    use get_post_history instead.

    Args:
        post_id: The post ID.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    # Verify user has access to the post's workspace
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    return post


@mcp.tool(annotations=_annot("Get post metric history", read_only=True), meta=_ANALYTICS_UI_META)
@requires("read")
async def get_post_history(
    post_id: str,
    days: int | None = None,
    workspace_id: str | None = None,
) -> dict:
    """Get the per-day historical metrics for a single post.

    Returns one row per day the post was tracked, each containing:
      - `cumulative`: lifetime totals as of that day, per platform
      - `deltas`: engagement EARNED on that specific day, per platform
        ({linkedin: {likes, comments, shares, impressions, ...}, x: {...}})

    Use this to answer questions like:
      - "How did this post grow over time?"
      - "Which day did this post peak?"
      - "How many likes did this post get yesterday vs today?"
      - "Did this post stop getting engagement after a few days?"

    Historical data accumulates from when the metrics_history snapshot
    pipeline started tracking the post — older posts may have a shorter
    history than the requested window.

    Args:
        post_id: The post ID to fetch history for.
        days: Optional trailing window (1–365). If omitted, returns the full history.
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
        history = await asyncio.to_thread(get_post_metrics_history, post_id, days=days)
    except Exception as e:
        logger.error("[MCP get_post_history] Error: %s", e)
        return {"error": f"Failed to load history for post {post_id}: {type(e).__name__}: {e}"}

    if history is None:
        return {"error": "Post not found."}

    return {
        "postId": post_id,
        "workspaceId": wid,
        "days": days,
        "rowCount": len(history),
        "history": history,
        "message": (
            None
            if history
            else "No daily metrics history available yet for this post. "
                 "Snapshots accumulate from when the cron starts tracking the post — "
                 "use get_post for the latest lifetime metrics in the meantime."
        ),
    }


@mcp.tool(annotations=_annot("Get optimal posting times", read_only=True))
@requires("read")
async def get_optimal_posting_times(workspace_id: str | None = None) -> dict:
    """Get the workspace's preferred posting times, timezone, and selected accounts per platform.

    Returns the schedule the user configured (e.g. ["09:00", "18:00"] in
    their timezone) plus the per-platform account selections. Use this
    when scheduling a post to pick a time that aligns with the user's
    posting cadence rather than guessing.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    settings = await asyncio.to_thread(get_workspace_settings, wid)
    return {
        "postingSchedule": settings.get("defaultPostingSchedule"),
        "connectedPlatforms": settings.get("connectedPlatforms", []),
        "selectedAccounts": settings.get("selectedAccounts", {}),
    }


# ---------------------------------------------------------------------------
# Write tools
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("Create draft post"), meta=_POST_UI_META)
@requires("write")
async def create_post(
    text: str,
    platforms: list[str] | None = None,
    hashtags: list[str] | None = None,
    goal: str | None = None,
    scheduled_for: str | None = None,
    platform_texts: dict[str, str] | None = None,
    user_tags: list[dict] | None = None,
    workspace_id: str | None = None,
) -> dict:
    """Create a draft post in a workspace. The post is saved as a DRAFT only. To actually schedule or publish it, you MUST call schedule_post or publish_post with the returned postId as a second step.

    Args:
        text: The base post text. Include @mentions directly in text for X, Threads, TikTok, and Facebook — they auto-link. For LinkedIn rich mentions and Instagram photo tags, use the user_tags parameter.
        platforms: Target platforms, e.g. ["linkedin", "x", "facebook"].
        hashtags: Hashtags without the # prefix.
        goal: Post goal, e.g. "Educate", "Engage", "Promote", "Entertain".
        scheduled_for: ISO 8601 datetime to pre-fill the scheduled date on the draft. Does NOT actually schedule the post — you must call schedule_post separately.
        platform_texts: Optional per-platform text overrides, e.g. {"linkedin": "...", "x": "..."}. When provided, the post is saved with platform-optimized variants (one post, multiple texts) instead of using the base `text` everywhere.
        user_tags: Structured tags for platform-specific tagging. Each tag is an object with: username (required), platform (e.g. "linkedin", "instagram"), platformId (LinkedIn URN like "urn:li:organization:12345"), type ("mention" for text mentions, "photo_tag" for Instagram image tags), x and y (0.0-1.0 coordinates for Instagram photo tags). Example: [{"username": "Acme Corp", "platform": "linkedin", "platformId": "urn:li:organization:12345", "type": "mention"}, {"username": "johndoe", "platform": "instagram", "type": "photo_tag", "x": 0.5, "y": 0.5}].
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    platform_err = _validate_platforms(platforms)
    if platform_err:
        return {"error": platform_err}
    parsed_schedule = None
    if scheduled_for:
        try:
            parsed_schedule = datetime.fromisoformat(scheduled_for)
        except ValueError:
            return {"error": "Invalid scheduled_for format. Use ISO 8601."}

    # Check for unconnected platforms
    warning = None
    if platforms:
        accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
        connected = {a["platform"] for a in accounts}
        unconnected = [p for p in platforms if p not in connected]
        if unconnected:
            warning = (
                f"No connected accounts for: {', '.join(unconnected)}. "
                "Publishing to these platforms will fail until accounts are connected."
            )

    # Sanitize platform_texts: keep only entries for targeted platforms with non-empty strings
    sanitized_platform_texts: dict[str, str] | None = None
    if platform_texts and isinstance(platform_texts, dict):
        targeted = set(platforms or [])
        sanitized_platform_texts = {
            p: t for p, t in platform_texts.items()
            if (not targeted or p in targeted) and isinstance(t, str) and t.strip()
        } or None

    try:
        post_id = await asyncio.to_thread(
            create_draft_post,
            workspace_id=wid,
            owner_id=get_user_id(),
            text=text,
            platforms=platforms,
            hashtags=hashtags,
            goal=goal,
            scheduled_for=parsed_schedule,
            platform_texts=sanitized_platform_texts,
            user_tags=user_tags,
        )
        result: dict[str, Any] = {
            "success": True,
            "postId": post_id,
            "id": post_id,
            "workspaceId": wid,
            "text": text,
            "platforms": platforms or [],
            "hashtags": hashtags or [],
            "status": "draft",
        }
        if sanitized_platform_texts:
            result["platformTexts"] = sanitized_platform_texts
        if user_tags:
            result["userTags"] = user_tags
        if goal:
            result["goal"] = goal
        if scheduled_for:
            result["scheduledFor"] = scheduled_for
        if warning:
            result["warning"] = warning
        return result
    except Exception as e:
        logger.error("[MCP create_post] Error: %s", e)
        return {"error": f"Failed to create post: {type(e).__name__}: {e}"}


@mcp.tool(name="update_post", annotations=_annot("Update post"), meta=_POST_UI_META)
@requires("write")
async def update_post_tool(
    post_id: str,
    text: str | None = None,
    platforms: list[str] | None = None,
    hashtags: list[str] | None = None,
    goal: str | None = None,
    status: str | None = None,
    scheduled_for: str | None = None,
    platform_texts: dict[str, str] | None = None,
    workspace_id: str | None = None,
) -> dict:
    """Update an existing post.

    Args:
        post_id: The post ID to update.
        text: New base post text.
        platforms: Updated platform list.
        hashtags: Updated hashtags without # prefix.
        goal: Updated goal.
        status: "draft" or "scheduled".
        scheduled_for: ISO 8601 datetime for scheduling.
        platform_texts: Optional per-platform text overrides, e.g. {"linkedin": "...", "x": "..."}. Pass an empty dict ({}) to clear variants and revert the post to using `text` for every platform.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    # Resolve workspace from the post itself
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid
    if status and status not in VALID_STATUSES:
        return {"error": f"Invalid status. Must be one of: {sorted(VALID_STATUSES)}"}
    platform_err = _validate_platforms(platforms)
    if platform_err:
        return {"error": platform_err}
    # Sanitize platform_texts: keep only entries for targeted platforms (or all
    # if platforms not changed) with non-empty strings. An empty dict is preserved
    # so callers can explicitly clear variants.
    sanitized_platform_texts: dict[str, str] | None = None
    if platform_texts is not None and isinstance(platform_texts, dict):
        targeted = set(platforms or [])
        sanitized_platform_texts = {
            p: t for p, t in platform_texts.items()
            if (not targeted or p in targeted) and isinstance(t, str) and t.strip()
        }

    try:
        # First, write all field updates EXCEPT scheduled_for. We delegate the
        # schedule change to the Next.js endpoint below so it can correctly
        # recreate Cloud Tasks and flip status to "scheduled". Otherwise the
        # post would publish at the old scheduled time (or never).
        await asyncio.to_thread(
            update_post,
            post_id=post_id,
            updated_by=get_user_id(),
            text=text,
            platforms=platforms,
            hashtags=hashtags,
            goal=goal,
            status=status if scheduled_for is None else None,
            scheduled_for=None,
            platform_texts=sanitized_platform_texts,
        )

        # If scheduled_for changed, route through the Next.js schedule endpoint
        # so Cloud Tasks gets updated and status flips to "scheduled".
        if scheduled_for is not None:
            try:
                await asyncio.to_thread(
                    nextjs_client.schedule_post, wid, post_id, scheduled_for
                )
            except Exception as task_err:
                logger.error("[MCP update_post] Reschedule failed: %s", task_err)
                return {
                    "error": (
                        f"Updated other fields but failed to reschedule: {task_err}"
                    )
                }

        updated_fields = [
            k for k, v in {
                "text": text, "platforms": platforms, "hashtags": hashtags,
                "goal": goal, "status": status, "scheduled_for": scheduled_for,
                "platform_texts": sanitized_platform_texts,
            }.items() if v is not None
        ]
        return {"success": True, "postId": post_id, "updatedFields": updated_fields}
    except Exception as e:
        logger.error("[MCP update_post] Error: %s", e)
        return {"error": f"Failed to update post: {type(e).__name__}: {e}"}


@mcp.tool(name="delete_post", annotations=_annot("Delete post", destructive=True, open_world=True))
@requires("write")
async def delete_post_tool(
    post_id: str,
    delete_from_platforms: bool | list[str] | None = None,
    preserve_analytics: bool | None = None,
    workspace_id: str | None = None,
) -> dict:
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
        return {"success": True, "postId": post_id, **result}
    except Exception as e:
        logger.error("[MCP delete_post] Error: %s", e)
        return {"error": f"Failed to delete post {post_id}: {type(e).__name__}: {e}"}


async def _wait_for_publish_completion(
    post_id: str,
    target_platforms: list[str],
    *,
    timeout_seconds: float = 60.0,
    poll_interval: float = 1.5,
) -> dict[str, Any]:
    """Poll Firestore until every target platform's `platformStatus` entry
    reaches a terminal `status` (`success` or `failed`). Returns the raw
    per-platform status dicts so the caller can extract `publishedUrl` (or
    per-account URLs from `accountResults`).

    Times out gracefully so the agent gets at least a partial answer when a
    publish is genuinely slow — the caller surfaces a `pending` flag.
    """
    from app.firestore.client import get_db
    from time import monotonic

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
    collect every live URL surfaced by the publish flow (top-level
    `publishedUrl` plus any per-account URLs in `accountResults`).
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
            urls: list[str] = []
            top_url = entry.get("publishedUrl")
            if top_url:
                urls.append(top_url)
            for acc_id, ar in (entry.get("accountResults") or {}).items():
                if not isinstance(ar, dict):
                    continue
                u = ar.get("publishedUrl")
                if u and u not in urls:
                    urls.append(u)
            if urls:
                out["url"] = urls[0]
                if len(urls) > 1:
                    out["urls"] = urls
                for u in urls:
                    if u not in all_urls:
                        all_urls.append(u)
        elif status == "failed":
            if entry.get("errorMessage"):
                out["error"] = entry["errorMessage"]
            if entry.get("actionableAdvice"):
                out["advice"] = entry["actionableAdvice"]

        formatted[p] = out

    return formatted, all_urls


@mcp.tool(annotations=_annot("Publish post now", destructive=True, open_world=True))
@requires("publish")
async def publish_post(post_id: str, workspace_id: str | None = None) -> dict:
    """Publish a draft post immediately to all its configured platforms. Call this after create_post to publish right away instead of scheduling for later.

    Waits for the publish to complete on every target platform (up to ~60s)
    and returns the live post URLs in `url` / `urls` / per-platform entries.

    Args:
        post_id: The post ID returned by create_post.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid

    target_platforms = [p for p in (post.get("platforms") or []) if isinstance(p, str)]

    try:
        queue_result = await asyncio.to_thread(nextjs_client.publish_post, wid, post_id)
    except Exception as e:
        logger.error("[MCP publish_post] Error: %s", e)
        return {"error": f"Failed to publish post {post_id}: {type(e).__name__}: {e}"}

    if not target_platforms:
        return {"postId": post_id, **queue_result}

    completion = await _wait_for_publish_completion(post_id, target_platforms)
    per_platform, all_urls = _format_publish_results(
        completion["platformStatus"], target_platforms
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

    return response


@mcp.tool(annotations=_annot("Schedule post", destructive=True, open_world=True))
@requires("publish")
async def schedule_post(
    post_id: str,
    scheduled_for: str,
    workspace_id: str | None = None,
) -> dict:
    """Schedule a draft post for automatic publishing at a specific time. Call this after create_post to actually schedule the post. The post must exist and have platforms assigned.

    Args:
        post_id: The post ID returned by create_post.
        scheduled_for: ISO 8601 datetime (e.g. "2026-04-01T10:00:00Z"). Must be in the future.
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
        return await asyncio.to_thread(nextjs_client.schedule_post, wid, post_id, scheduled_for)
    except Exception as e:
        logger.error("[MCP schedule_post] Error: %s", e)
        return {"error": f"Failed to schedule post {post_id} for {scheduled_for}: {type(e).__name__}: {e}"}


@mcp.tool(annotations=_annot("Retry failed publish", destructive=True, open_world=True))
@requires("publish")
async def retry_failed_post(post_id: str, workspace_id: str | None = None) -> dict:
    """Retry a post that failed to publish.

    Args:
        post_id: The failed post ID to retry.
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
        return await asyncio.to_thread(nextjs_client.retry_post, wid, post_id)
    except Exception as e:
        logger.error("[MCP retry_failed_post] Error: %s", e)
        return {"error": f"Failed to retry post {post_id}: {type(e).__name__}: {e}"}


@mcp.tool(annotations=_annot("Duplicate post"), meta=_POST_UI_META)
@requires("write")
async def duplicate_post(
    post_id: str,
    platforms: list[str] | None = None,
    text: str | None = None,
    platform_texts: dict[str, str] | None = None,
    workspace_id: str | None = None,
) -> dict:
    """Duplicate an existing post, optionally changing platforms, base text, or platform variants.

    Args:
        post_id: The source post ID to duplicate.
        platforms: Override platforms for the new post.
        text: Override base text for the new post.
        platform_texts: Override per-platform variants. If omitted, the source post's variants are preserved.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    source = await asyncio.to_thread(get_post_by_id, post_id)
    if not source:
        return {"error": "Source post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or source.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid

    # Preserve source variants unless caller overrides them
    new_platforms = platforms or source.get("platforms", [])
    if platform_texts is not None:
        new_platform_texts = platform_texts
    else:
        source_variants = source.get("platformTexts") or {}
        new_platform_texts = {
            p: t for p, t in source_variants.items()
            if p in set(new_platforms) and isinstance(t, str) and t.strip()
        }

    try:
        new_id = await asyncio.to_thread(
            create_draft_post,
            workspace_id=wid,
            owner_id=get_user_id(),
            text=text or source.get("text", ""),
            platforms=new_platforms,
            hashtags=source.get("hashtags"),
            goal=source.get("goal"),
            platform_texts=new_platform_texts or None,
        )
        return {"success": True, "postId": new_id, "duplicatedFrom": post_id}
    except Exception as e:
        logger.error("[MCP duplicate_post] Error: %s", e)
        return {"error": f"Failed to duplicate post {post_id}: {type(e).__name__}: {e}"}


# ---------------------------------------------------------------------------
# Media tools
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("List media library", read_only=True), meta=_MEDIA_UI_META)
@requires("read")
async def list_media(
    media_type: str | None = None,
    limit: int = 30,
    workspace_id: str | None = None,
) -> dict:
    """List media files in the workspace media library.

    Returns uploaded images, videos, and PDF documents with URLs that can be
    attached to posts. Use this to find existing media before creating posts
    for visual platforms like Instagram, TikTok, or Pinterest, or for
    LinkedIn document posts.

    Args:
        media_type: Filter by type: "image", "video", "document" (PDFs), or None for all.
        limit: Max items to return (default 30, max 50).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped = min(max(1, limit), 50)
    # Normalize aliases: PDFs are stored as "document" in the DB
    normalized_type = "document" if media_type and media_type.lower() in ("pdf", "document") else media_type
    items = await asyncio.to_thread(
        get_workspace_media, wid, media_type=normalized_type, limit=clamped
    )
    return {"media": items, "totalCount": len(items), "workspaceId": wid}


@mcp.tool(annotations=_annot("Attach media to post"))
@requires("write")
async def attach_media(
    post_id: str,
    media_urls: list[str],
    workspace_id: str | None = None,
) -> dict:
    """Attach media (images, videos, or PDFs) to an existing post.

    Sets the media URLs on the post. Use URLs from list_media or any
    Firebase Storage URL from the workspace. This replaces any existing
    media on the post.

    Required for publishing to visual platforms like Instagram, TikTok,
    and Pinterest which require at least one media file. PDFs are only
    rendered natively by LinkedIn (as document posts); other platforms
    will skip PDF attachments at publish time.

    Args:
        post_id: The post ID to attach media to.
        media_urls: List of media URLs (from list_media or Firebase Storage).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    if not media_urls:
        return {"error": "At least one media URL is required."}
    try:
        await asyncio.to_thread(
            attach_media_to_post, post_id, media_urls, get_user_id()
        )
        return {"success": True, "postId": post_id, "mediaCount": len(media_urls)}
    except Exception as e:
        logger.error("[MCP attach_media] Error: %s", e)
        return {"error": f"Failed to attach media to post {post_id}: {type(e).__name__}: {e}"}


@mcp.tool(annotations=_annot("Start a media upload"), meta=_UPLOAD_ZONE_UI_META)
@requires("media")
async def start_media_upload(workspace_id: str | None = None) -> dict:
    """Open a drop-zone in chat so the user can upload a file directly.

    USE THIS — not upload_media — whenever the user attached a file to the
    chat and asked you to put it in their workspace. base64-encoding their
    file into upload_media's arguments burns conversation tokens at ~4
    bytes per input byte and blows the context window on typical phone
    photos.

    Multi-workspace handling: you do NOT need to ask which workspace the
    user wants. If you don't know yet, call this tool without
    `workspace_id` — when the user has multiple workspaces the drop-zone
    renders an inline picker the user clicks before uploading. Asking in
    chat just adds a turn the iframe already handles for you.

    What happens after you call this tool:
      - In MCP-App-aware clients (Claude.ai), an in-chat drop-zone iframe
        appears next to your reply. The user drops/picks a file and the
        iframe uploads it directly — no separate browser tab needed.
      - In other clients, the user opens the returned `uploadUrl` in their
        browser instead. Either way the result is the same.

    What to tell the user:
      "Drop your file in the panel below to upload it." (Don't paraphrase
      to "click this link" unless `uploadUrl` is the only option in their
      client. Don't ask which workspace — the panel asks for you.)

    What to do next:
      - Wait for the user to confirm the upload finished, then call
        list_media to find it — files uploaded this way are tagged
        `mcp-upload` and surface at the top of the list.

    Limits: images / PDFs ≤ 25 MB, videos ≤ 100 MB.

    Args:
        workspace_id: Workspace ID or name. Optional — pass it when you
            already know which workspace, otherwise the iframe renders a
            picker.
    """
    from app.config import NEXTJS_PUBLIC_URL
    from app.mcp.connect_token import mint_media_upload_token, MEDIA_UPLOAD_TTL

    workspaces = await get_user_workspaces()
    if not workspaces:
        return {"error": NO_ACCOUNT_MSG}

    # Try to resolve, but never bail out: a multi-workspace user gets a
    # picker rendered inline, not a chat-level "which workspace?" detour.
    resolved_wid: str | None = None
    if workspace_id is not None:
        resolved_wid = await resolve_workspace_id(workspace_id)
        if resolved_wid is None:
            return {"error": "Workspace not found or access denied."}
    elif len(workspaces) == 1:
        resolved_wid = workspaces[0]["id"]

    user_id = get_user_id()
    base = (NEXTJS_PUBLIC_URL or "https://antwork.io").rstrip("/")
    expires_at = int(time.time()) + MEDIA_UPLOAD_TTL

    payload: dict[str, Any] = {
        "expiresAt": expires_at,
        "expiresIn": MEDIA_UPLOAD_TTL,
    }

    if resolved_wid is not None:
        try:
            token = mint_media_upload_token(user_id, resolved_wid)
        except RuntimeError as e:
            logger.error("[MCP start_media_upload] mint failed: %s", e)
            return {"error": "Server not configured to mint upload tokens. Contact support."}
        payload["workspaceId"] = resolved_wid
        payload["uploadUrl"] = f"{base}/upload-media/{token}"
        payload["instruction"] = (
            "An upload drop-zone is rendered next to this reply. Tell the user "
            "to drop their file in the panel. Once they confirm, call "
            "list_media to find the new file (look for the 'mcp-upload' tag). "
            "If their client doesn't render the panel, share the uploadUrl as "
            "a clickable link instead."
        )
    else:
        # Multi-workspace user, no preselection. The iframe shows a picker
        # and re-calls start_media_upload with the chosen workspace_id to
        # mint a token bound to it.
        payload["workspaces"] = [{"id": w["id"], "name": w["name"]} for w in workspaces]
        payload["instruction"] = (
            "An upload drop-zone is rendered next to this reply. The user has "
            "multiple workspaces, so the panel will ask them to pick one before "
            "uploading. Don't ask in chat — just tell them: 'Pick the workspace "
            "and drop the file in the panel.' Once the upload finishes, call "
            "list_media (with the same workspace_id the user picked, which "
            "you'll see in their next message or in list_workspaces output) "
            "to find the new file."
        )

    return payload


@mcp.tool(annotations=_annot("Upload media file"))
@requires("media")
async def upload_media(
    image_url: str | None = None,
    image_base64: str | None = None,
    mime_type: str = "image/png",
    workspace_id: str | None = None,
) -> dict:
    """Upload a media file (image, video, or PDF) to the workspace media library.

    IMPORTANT — for user-attached chat files, call `start_media_upload`
    instead. This tool's `image_base64` parameter is intended for small
    AI-generated bytes only; base64-encoding a user's photo here will eat
    the conversation context window and likely fail.

    Supported types:
      - Images: image/png, image/jpeg, image/gif
      - Videos: video/mp4, video/quicktime, video/webm
      - Documents: application/pdf (LinkedIn document posts only)

    Args:
        image_url: Public URL of the file to upload. Antwork will download and store it. PREFERRED method. Despite the name, accepts images, videos, and PDFs.
        image_base64: Base64-encoded file data. Use only for small (<200 KB) AI-generated content. For user-attached files, call start_media_upload instead.
        mime_type: MIME type (e.g. "image/png", "application/pdf", "video/mp4"). Used to determine media type and file extension for base64 uploads.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    if not image_url and not image_base64:
        return {"error": "Provide either image_url or image_base64."}
    try:
        logger.info(
            "[MCP upload_media] workspace=%s, has_url=%s, has_base64=%s (len=%d), mime=%s",
            wid, bool(image_url), bool(image_base64),
            len(image_base64) if image_base64 else 0, mime_type,
        )
        if image_url:
            url = await asyncio.to_thread(upload_from_url, wid, image_url, prefix="upload")
            if not url:
                return {"error": "Failed to download file from URL. Check the URL is valid, accessible, and within size limits (100MB for PDFs/videos, 10MB for images)."}
        else:
            url = await asyncio.to_thread(
                upload_image_to_storage, wid, image_base64, mime_type
            )
        logger.info("[MCP upload_media] Uploaded to: %s", url)

        # Derive the stored media type from URL extension (for url uploads)
        # or mime_type (for base64 uploads), matching the app's schema.
        def _derive_type(url_hint: str | None, mime: str) -> str:
            lowered_url = (url_hint or "").lower().split("?")[0]
            if lowered_url.endswith(".pdf") or mime == "application/pdf":
                return "document"
            if mime.startswith("video/") or lowered_url.endswith((".mp4", ".mov", ".webm", ".avi", ".m4v")):
                return "video"
            return "image"

        media_type = _derive_type(image_url, mime_type)

        # Derive a clean file name
        if image_url:
            media_name = image_url.split("/")[-1].split("?")[0] or f"upload.{mime_type.split('/')[-1]}"
        else:
            ext = mime_type.split("/")[-1] if "/" in mime_type else "bin"
            media_name = f"upload.{ext}"

        # Add to media library
        from google.cloud.firestore_v1 import SERVER_TIMESTAMP
        from app.firestore.client import get_db
        db = get_db()
        _, doc_ref = await asyncio.to_thread(
            lambda: db.collection("media").add({
                "workspaceId": wid,
                "url": url,
                "name": media_name,
                "type": media_type,
                "uploadedAt": SERVER_TIMESTAMP,
            })
        )
        logger.info("[MCP upload_media] Media doc created: %s (type=%s)", doc_ref.id, media_type)
        return {"success": True, "url": url, "mediaId": doc_ref.id, "type": media_type}
    except Exception as e:
        logger.error("[MCP upload_media] Error: %s", e, exc_info=True)
        return {"error": f"Failed to upload media: {type(e).__name__}: {e}"}


@mcp.tool(annotations=_annot("Get media item", read_only=True), meta=_MEDIA_UI_META)
@requires("read")
async def get_media(media_id: str, workspace_id: str | None = None) -> dict:
    """Get a single media item by ID.

    Returns the media URL, name, type, size, and upload date.

    Args:
        media_id: The media item ID.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    item = await asyncio.to_thread(get_media_by_id, media_id)
    if not item:
        return {"error": "Media not found."}
    # Verify the user has access to the workspace this media belongs to
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or item.get("workspaceId") != user_wid:
        return {"error": "Media not found."}
    return item


@mcp.tool(annotations=_annot("Delete media item", destructive=True))
@requires("media")
async def delete_media(media_id: str, workspace_id: str | None = None) -> dict:
    """Delete a media item from the workspace media library.

    This removes the Firestore record. The file in storage may still exist
    but will no longer appear in the media library.

    Args:
        media_id: The media item ID to delete.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    item = await asyncio.to_thread(get_media_by_id, media_id)
    if not item:
        return {"error": "Media not found."}
    # Verify the user has access to the workspace this media belongs to
    user_wid = await resolve_workspace_id(workspace_id)
    if not user_wid or item.get("workspaceId") != user_wid:
        return {"error": "Media not found."}
    try:
        await asyncio.to_thread(delete_media_item, media_id)
        return {"success": True, "deletedMediaId": media_id}
    except Exception as e:
        logger.error("[MCP delete_media] Error: %s", e)
        return {"error": f"Failed to delete media {media_id}: {type(e).__name__}: {e}"}


# ---------------------------------------------------------------------------
# AI generation tools
# ---------------------------------------------------------------------------


async def _ensure_voice_profiles_fresh(
    workspace_id: str,
    accounts: list[dict],
    target_platforms: list[str],
    max_age_days: int = 30,
) -> int:
    """For each target platform, refresh the voice profile if stale or missing.

    Picks the most recently connected active account per platform, queries its
    freshness directly from Firestore, and runs all needed refreshes in parallel.
    Returns the number of refreshes attempted; failures are logged and skipped
    so generation proceeds with whatever profile exists.
    """
    from datetime import datetime, timedelta, timezone

    from app.firestore.client import get_db
    from app.tasks.voice_profile import run_voice_profile_for_account

    threshold = datetime.now(timezone.utc) - timedelta(days=max_age_days)

    by_platform: dict[str, dict] = {}
    for acc in accounts:
        plat = acc.get("platform")
        if plat not in target_platforms:
            continue
        if acc.get("tokenHealthStatus") not in ("healthy", None):
            continue
        existing = by_platform.get(plat)
        if existing is None or (acc.get("connectedAt") or "") > (existing.get("connectedAt") or ""):
            by_platform[plat] = acc

    if not by_platform:
        return 0

    def _read_freshness(account_id: str) -> tuple[str | None, datetime | None]:
        doc = get_db().collection("social_accounts").document(account_id).get()
        if not doc.exists:
            return None, None
        data = doc.to_dict() or {}
        last_sync = data.get("lastVoiceSyncAt")
        sync_dt = last_sync if hasattr(last_sync, "timestamp") else None
        return data.get("voiceProfileStatus"), sync_dt

    async def _maybe_refresh(plat: str, acc: dict) -> int:
        try:
            status, sync_dt = await asyncio.to_thread(_read_freshness, acc["id"])
            is_stale = status != "completed" or sync_dt is None or sync_dt < threshold
            if not is_stale:
                return 0
            await run_voice_profile_for_account(workspace_id, acc["id"], plat)
            return 1
        except Exception as e:
            logger.warning("[MCP] Voice profile refresh failed for %s: %s", plat, e)
            return 0

    results = await asyncio.gather(*[_maybe_refresh(p, a) for p, a in by_platform.items()])
    return sum(results)


async def _fetch_recent_posts_for_platforms(
    workspace_id: str,
    accounts: list[dict],
    target_platforms: list[str],
    max_posts_per_account: int = 5,
) -> dict[str, list[dict]]:
    """Fetch recent posts from connected accounts matching target platforms.

    Returns {platform: [posts]}. Failures are logged and skipped.
    """
    from app.mcp import post_cache

    matching = [
        a for a in accounts
        if a.get("platform") in target_platforms
        and a.get("id")
        and a.get("tokenHealthStatus") in ("healthy", None)
    ]
    if not matching:
        return {}

    result: dict[str, list[dict]] = {}

    async def _fetch_one(account: dict) -> None:
        platform = account["platform"]
        account_id = account["id"]

        cached = post_cache.get(workspace_id, account_id)
        if cached is not None:
            result[platform] = cached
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
            result[platform] = posts
        except Exception as e:
            logger.warning(
                "[MCP] Failed to fetch recent %s posts for account %s: %s",
                platform, account_id, e,
            )

    await asyncio.gather(*[_fetch_one(a) for a in matching])
    return result


@mcp.tool(annotations=_annot("Generate AI post draft", open_world=True), meta=_POST_UI_META)
@requires("write")
async def generate_post(
    topic: str,
    platforms: list[str] | None = None,
    goal: str | None = None,
    language: str | None = None,
    num_variants: int = 1,
    auto_create_draft: bool = True,
    workspace_id: str | None = None,
) -> dict:
    """Generate on-brand post content using AI, based on the workspace and voice profiles.

    This tool uses AI to create post text that matches the brand's voice,
    derived from the workspace identity and per-platform voice profiles.
    Optionally creates a draft post automatically.

    Args:
        topic: What the post should be about (e.g., "product launch", "industry tips").
        platforms: Target platforms. If omitted, uses all connected platforms.
        goal: Post goal: "Educate", "Engage", "Promote", or "Entertain".
        language: Language for the content (e.g., "English", "Spanish"). Defaults to "English".
        num_variants: Number of text variants to generate (1-3, default 1).
        auto_create_draft: If true, automatically creates a draft post with the first variant (default true).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    platform_err = _validate_platforms(platforms)
    if platform_err:
        return {"error": platform_err}
    num_variants = min(max(1, num_variants), 3)

    workspace, voice_profiles, accounts = await asyncio.gather(
        asyncio.to_thread(get_workspace, wid),
        asyncio.to_thread(get_workspace_voice_profiles, wid),
        asyncio.to_thread(get_workspace_social_accounts, wid),
    )
    if not workspace:
        return {"error": "Workspace not found."}

    # Default to connected platforms if none specified
    if not platforms:
        platforms = list({a["platform"] for a in accounts if a.get("platform")})
    if not platforms:
        return {"error": "No platforms specified and no social accounts connected."}

    # Lazy-refresh voice profiles for target platforms if stale or missing
    refreshed = await _ensure_voice_profiles_fresh(wid, accounts, platforms)
    if refreshed:
        voice_profiles = await asyncio.to_thread(get_workspace_voice_profiles, wid)

    variants = await asyncio.to_thread(
        generate_post_content,
        topic=topic,
        platforms=platforms,
        workspace=workspace,
        voice_profiles=voice_profiles,
        goal=goal,
        language=language or "English",
        num_variants=num_variants,
    )
    if not variants:
        return {"error": f"Content generation returned no variants for topic '{topic}'. Try a more specific topic, fewer platforms, or check that the workspace has voice profiles."}

    result: dict[str, Any] = {"variants": variants}

    # Auto-create draft from first variant — single post with per-platform texts
    if auto_create_draft and variants:
        first = variants[0]
        variant_platforms = first.get("platforms", platforms)
        platform_texts_raw = first.get("platformTexts") or {}
        # Normalize and only keep entries for the targeted platforms
        platform_texts = {
            p: t for p, t in platform_texts_raw.items()
            if p in variant_platforms and isinstance(t, str) and t.strip()
        } if isinstance(platform_texts_raw, dict) else {}

        # Pick a canonical base text — prefer the model's "text" field, fall back to
        # the longest platform-specific text so the post always has a base.
        base_text = first.get("text") or ""
        if not base_text and platform_texts:
            base_text = max(platform_texts.values(), key=len)

        try:
            post_id = await asyncio.to_thread(
                create_draft_post,
                workspace_id=wid,
                owner_id=get_user_id(),
                text=base_text,
                platforms=variant_platforms,
                hashtags=first.get("hashtags"),
                goal=goal,
                platform_texts=platform_texts or None,
            )
            result["draftCreated"] = True
            result["postId"] = post_id
        except Exception as e:
            logger.error("[MCP generate_post] Draft creation failed: %s", e)
            result["draftCreated"] = False

    return result


@mcp.tool(annotations=_annot("Create AI content campaign", open_world=True))
@requires("write")
async def create_campaign(
    topic: str,
    num_posts: int = 5,
    platforms: list[str] | None = None,
    goal: str | None = None,
    language: str | None = None,
    auto_create_drafts: bool = True,
    workspace_id: str | None = None,
) -> dict:
    """Generate a multi-post content campaign using AI.

    Creates a series of posts around a theme, each with a different angle
    (announcement, how-to, behind-the-scenes, testimonial, CTA, etc.).
    Optionally creates all posts as drafts ready for scheduling.

    Args:
        topic: Campaign theme (e.g., "product launch week", "holiday promotion").
        num_posts: Number of posts to generate (2-10, default 5).
        platforms: Target platforms. If omitted, uses all connected platforms.
        goal: Campaign goal: "Educate", "Engage", "Promote", or "Entertain".
        language: Language for content. Defaults to brand language.
        auto_create_drafts: If true, creates draft posts for all generated content (default true).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    platform_err = _validate_platforms(platforms)
    if platform_err:
        return {"error": platform_err}
    num_posts = min(max(2, num_posts), 10)

    workspace, voice_profiles, accounts = await asyncio.gather(
        asyncio.to_thread(get_workspace, wid),
        asyncio.to_thread(get_workspace_voice_profiles, wid),
        asyncio.to_thread(get_workspace_social_accounts, wid),
    )
    if not workspace:
        return {"error": "Workspace not found."}

    if not platforms:
        platforms = list({a["platform"] for a in accounts if a.get("platform")})
    if not platforms:
        return {"error": "No platforms specified and no social accounts connected."}

    refreshed = await _ensure_voice_profiles_fresh(wid, accounts, platforms)
    if refreshed:
        voice_profiles = await asyncio.to_thread(get_workspace_voice_profiles, wid)

    posts = await asyncio.to_thread(
        generate_campaign_posts,
        topic=topic,
        num_posts=num_posts,
        platforms=platforms,
        workspace=workspace,
        voice_profiles=voice_profiles,
        goal=goal,
        language=language or "English",
    )
    if not posts:
        return {"error": f"Campaign generation returned no posts for theme '{theme}'. Try refining the theme or reducing post_count."}

    result: dict[str, Any] = {"campaign": posts, "postCount": len(posts)}

    if auto_create_drafts:
        draft_ids = []
        for post_data in posts:
            post_platforms = post_data.get("platforms", platforms)
            raw_platform_texts = post_data.get("platformTexts") or {}
            sanitized_platform_texts = {
                p: t for p, t in raw_platform_texts.items()
                if p in set(post_platforms) and isinstance(t, str) and t.strip()
            } if isinstance(raw_platform_texts, dict) else {}

            base_text = post_data.get("text") or ""
            if not base_text and sanitized_platform_texts:
                base_text = max(sanitized_platform_texts.values(), key=len)

            try:
                post_id = await asyncio.to_thread(
                    create_draft_post,
                    workspace_id=wid,
                    owner_id=get_user_id(),
                    text=base_text,
                    platforms=post_platforms,
                    hashtags=post_data.get("hashtags"),
                    goal=goal,
                    platform_texts=sanitized_platform_texts or None,
                )
                draft_ids.append(post_id)
            except Exception as e:
                logger.error("[MCP create_campaign] Draft failed: %s", e)
        result["draftsCreated"] = len(draft_ids)
        result["postIds"] = draft_ids

    return result


# ---------------------------------------------------------------------------
# Search & calendar tools
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("Search posts", read_only=True), meta=_POSTS_TABLE_UI_META)
@requires("read")
async def search_posts(
    query: str,
    status: str | None = None,
    platform: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    limit: int = 20,
    workspace_id: str | None = None,
) -> dict:
    """Search posts by keyword, status, platform, or date range.

    Args:
        query: Search keyword to match against post text (case-insensitive).
        status: Filter by status: "draft", "scheduled", "published", or "failed".
        platform: Filter by platform (e.g., "linkedin", "x").
        date_from: Filter posts from this date (ISO 8601, e.g., "2026-03-01").
        date_to: Filter posts until this date (ISO 8601, e.g., "2026-03-31").
        limit: Max posts to return (default 20, max 50).
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped = min(max(1, limit), 50)

    # Fetch posts (Firestore doesn't support full-text search, so we filter in memory)
    all_posts = await asyncio.to_thread(
        get_workspace_posts, wid, limit=200, status=status
    )

    results = []
    query_lower = query.lower()
    for post in all_posts:
        # Text search
        text = (post.get("text") or "").lower()
        if query_lower and query_lower not in text:
            continue

        # Platform filter
        if platform and platform not in post.get("platforms", []):
            continue

        # Date range filter
        scheduled = post.get("scheduledFor")
        if scheduled and date_from:
            try:
                if scheduled < date_from:
                    continue
            except (TypeError, ValueError):
                pass
        if scheduled and date_to:
            try:
                if scheduled > date_to + "T23:59:59":
                    continue
            except (TypeError, ValueError):
                pass

        results.append(post)
        if len(results) >= clamped:
            break

    return {"posts": results, "totalCount": len(results), "query": query}


@mcp.tool(
    annotations=_annot("View content calendar", read_only=True),
    meta={"ui": {"resourceUri": "ui://antwork/calendar.html"}},
)
@requires("read")
async def get_calendar(
    date_from: str | None = None,
    date_to: str | None = None,
    workspace_id: str | None = None,
) -> dict:
    """Get scheduled and published posts as an interactive calendar view.

    Returns posts grouped by date, useful for seeing what's coming up
    and finding gaps in the content schedule. On supported clients this
    renders an interactive calendar UI.

    Args:
        date_from: Start date (ISO 8601, e.g., "2026-03-24"). Defaults to today.
        date_to: End date (ISO 8601, e.g., "2026-03-31"). Defaults to 7 days from start.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    # Fetch scheduled + published posts
    posts = await asyncio.to_thread(get_workspace_posts, wid, limit=200)

    # Determine date range
    if not date_from:
        date_from = datetime.now(timezone.utc).strftime("%Y-%m-%d")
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
        calendar[post_date].append({
            "id": post["id"],
            "text": (post.get("text") or "")[:100],
            "platforms": post.get("platforms", []),
            "status": post.get("status", ""),
            "time": scheduled[11:16] if len(scheduled) > 11 else "",
        })

    # Sort each day's posts by time
    for day in calendar:
        calendar[day].sort(key=lambda p: p.get("time", ""))

    return {
        "calendar": calendar,
        "dateRange": {"from": date_from, "to": date_to},
        "totalPosts": sum(len(v) for v in calendar.values()),
        "workspaceId": wid,
    }


# ---------------------------------------------------------------------------
# Workspace identity tools
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("Update workspace identity", destructive=True))
@requires("write")
async def update_workspace_identity(
    name: str | None = None,
    website: str | None = None,
    logo_url: str | None = None,
    workspace_id: str | None = None,
) -> dict:
    """Update the workspace's identity (name, website, logo).

    Only the provided fields are updated; others remain unchanged.

    Args:
        name: The workspace / brand name.
        website: Brand website URL.
        logo_url: URL to the brand logo image.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    updates: dict[str, Any] = {}
    updated_fields: list[str] = []

    if name is not None:
        trimmed = name.strip()
        if not trimmed:
            return {"error": "Workspace name cannot be empty."}
        if len(trimmed) > 50:
            return {"error": "Workspace name must be 50 characters or fewer."}
        updates["name"] = trimmed
        updated_fields.append("name")
    if website is not None:
        updates["website"] = website
        updated_fields.append("website")
    if logo_url is not None:
        updates["logoUrl"] = logo_url
        updated_fields.append("logoUrl")

    if not updates:
        return {"error": "No fields to update. Provide at least one parameter."}

    try:
        await asyncio.to_thread(_update_workspace, wid, updates)
        return {"success": True, "updatedFields": updated_fields}
    except Exception as e:
        logger.error("[MCP update_workspace_identity] Error: %s", e)
        return {"error": f"Failed to update workspace identity: {type(e).__name__}: {e}"}


@mcp.tool(annotations=_annot("Update workspace settings", destructive=True))
@requires("write")
async def update_workspace_settings(
    timezone: str | None = None,
    preferred_times: list[str] | None = None,
    workspace_id: str | None = None,
) -> dict:
    """Update workspace settings such as the default posting schedule.

    Only the provided fields are updated; others remain unchanged.

    Args:
        timezone: IANA timezone for scheduling, e.g. "Europe/Madrid", "America/New_York".
        preferred_times: List of preferred posting times in HH:MM format, e.g. ["09:00", "18:00"].
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid

    updates: dict[str, Any] = {}
    updated_fields: list[str] = []

    if timezone is not None:
        updates["settings.defaultPostingSchedule.timezone"] = timezone
        updated_fields.append("timezone")

    if preferred_times is not None:
        # Validate time format
        import re
        time_pattern = re.compile(r"^\d{2}:\d{2}$")
        for t in preferred_times:
            if not time_pattern.match(t):
                return {"error": f"Invalid time format '{t}'. Use HH:MM (e.g. '09:00')."}
        updates["settings.defaultPostingSchedule.preferredTimes"] = preferred_times
        updated_fields.append("preferredTimes")

    if not updates:
        return {"error": "No fields to update. Provide at least one parameter."}

    try:
        await asyncio.to_thread(_update_workspace, wid, updates)
        return {"success": True, "workspaceId": wid, "updatedFields": updated_fields}
    except Exception as e:
        logger.error("[MCP update_workspace_settings] Error: %s", e)
        return {"error": f"Failed to update workspace settings: {type(e).__name__}: {e}"}




