"""MCP server exposing Antwork tools and resources.

Runs as a Streamable HTTP transport mounted on the FastAPI app at /mcp.
Authenticates via OAuth Bearer token. Each user is single-tenant — workspace
selection is implicit; the LLM never sees a workspace_id parameter.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from mcp.server.fastmcp import FastMCP

from app.firestore.brand_dna import get_workspace_brand_dna, update_brand_dna
from mcp.types import ImageContent, TextContent, ToolAnnotations

from app.mcp.auth import require_scope

from app.mcp.generate import generate_post_content, generate_campaign_posts, PLATFORM_LIMITS
from app.mcp.image_gen import generate_image as _generate_image_vertex
from app.mcp.video_gen import generate_video as _generate_video_vertex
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
    get_workspace_daily_metrics,
    get_workspace_post_stats,
    get_workspace_settings,
)
from app.mcp.context import get_user_id, resolve_workspace_id
from app.mcp import nextjs_client
from app.storage.firebase_storage import (
    upload_from_url,
    upload_image_to_storage,
    upload_video_to_storage,
)

logger = logging.getLogger(__name__)

VALID_PLATFORMS = {"linkedin", "x", "facebook", "instagram", "threads", "youtube", "tiktok", "pinterest"}
VALID_STATUSES = {"draft", "scheduled"}

# Image generation limits per plan (must match src/lib/plan-limits.ts)
IMAGE_GEN_LIMITS: dict[str, int | None] = {
    "free": 5,
    "solo": 50,
    "grow": 200,
    "scale": 500,
}

# Video generation limits per plan. Veo Lite is significantly more expensive
# per call than image generation, so the per-plan caps are much lower.
# Must mirror src/lib/plan-limits.ts videoGenerations.
VIDEO_GEN_LIMITS: dict[str, int | None] = {
    "free": 0,
    "solo": 5,
    "grow": 20,
    "scale": 50,
}

NO_WORKSPACE_MSG = (
    "No Antwork account found for this user. Sign up at https://antwork.io to get started."
)


async def _check_image_gen_quota(user_id: str) -> dict | None:
    """Check if user has remaining image generation quota.

    Returns an error dict if limit reached, or None if OK.
    """
    from app.firestore.client import get_db

    db = get_db()
    user_doc = await asyncio.to_thread(lambda: db.collection("users").document(user_id).get())
    user_data = user_doc.to_dict() or {}
    plan = user_data.get("plan", "free")
    limit = IMAGE_GEN_LIMITS.get(plan, 5)

    if limit is None:
        return None

    # Resolve billing cycle start
    cycle_start = None
    for field in ("currentPeriodStart", "trialStartDate", "createdAt"):
        val = user_data.get(field)
        if val is not None:
            cycle_start = val if isinstance(val, datetime) else val
            break
    if cycle_start is None:
        from datetime import date
        today = date.today()
        cycle_start = datetime(today.year, today.month, 1, tzinfo=timezone.utc)

    media_query = (
        db.collection("media")
        .where("ownerId", "==", user_id)
        .where("source", "==", "ai")
        .where("uploadedAt", ">=", cycle_start)
    )
    docs = await asyncio.to_thread(lambda: media_query.get())
    current = len(docs)

    if current >= limit:
        return {
            "error": f"Monthly image generation limit reached ({current}/{limit}). "
                     f"Upgrade your plan for more AI-generated images.",
            "current": current,
            "limit": limit,
        }
    return None


async def _check_video_gen_quota(user_id: str) -> dict | None:
    """Check if user has remaining video generation quota.

    Returns an error dict if limit reached, or None if OK.
    """
    from app.firestore.client import get_db

    db = get_db()
    user_doc = await asyncio.to_thread(lambda: db.collection("users").document(user_id).get())
    user_data = user_doc.to_dict() or {}

    # Validate plan against known list. Unknown/legacy plan strings (e.g.
    # "starter", "pro") fall back to "free" — never a more permissive default.
    raw_plan = user_data.get("plan")
    plan = raw_plan if raw_plan in VIDEO_GEN_LIMITS else "free"
    limit = VIDEO_GEN_LIMITS.get(plan, 0)

    if limit is None:
        return None

    # Plan with 0 quota → video generation isn't part of this plan at all.
    if limit == 0:
        return {
            "error": (
                "Video generation isn't included in your current plan. "
                "Upgrade to Solo, Grow, or Scale to generate AI videos with Veo 3.1."
            ),
            "current": 0,
            "limit": 0,
            "plan": plan,
        }

    cycle_start = None
    for field in ("currentPeriodStart", "trialStartDate", "createdAt"):
        val = user_data.get(field)
        if val is not None:
            cycle_start = val if isinstance(val, datetime) else val
            break
    if cycle_start is None:
        from datetime import date
        today = date.today()
        cycle_start = datetime(today.year, today.month, 1, tzinfo=timezone.utc)

    media_query = (
        db.collection("media")
        .where("ownerId", "==", user_id)
        .where("source", "==", "ai-video")
        .where("uploadedAt", ">=", cycle_start)
    )
    docs = await asyncio.to_thread(lambda: media_query.get())
    current = len(docs)

    if current >= limit:
        return {
            "error": f"Monthly video generation limit reached ({current}/{limit}). "
                     f"Upgrade your plan for more AI-generated videos.",
            "current": current,
            "limit": limit,
        }
    return None


async def _resolve_wid() -> str | dict:
    """Resolve the current user's workspace. Returns the ID string or an error dict."""
    wid = await resolve_workspace_id()
    if not wid:
        return {"error": NO_WORKSPACE_MSG}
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
        "posts, read brand strategy, view connected social accounts, and access "
        "analytics for the authenticated user.\n\n"
        "Post workflow (IMPORTANT):\n"
        "- create_post only creates a DRAFT. It does NOT publish or schedule.\n"
        "- To schedule: call create_post first, then call schedule_post with the returned postId.\n"
        "- To publish now: call create_post first, then call publish_post with the returned postId.\n"
        "- Always complete both steps when the user asks to schedule or publish a post.\n\n"
        "AI content generation:\n"
        "- Use generate_post to create on-brand content from a topic. It uses Brand DNA and voice profiles.\n"
        "- Use create_campaign to generate a multi-post content plan around a theme.\n"
        "- Both tools auto-create drafts by default — follow up with schedule_post or publish_post.\n"
        "- Use fetch_platform_posts to get recent posts from connected social accounts. "
        "Call it before generate_post or create_campaign when you need context about what was recently posted "
        "(e.g., to avoid repetition or to understand recent themes). Not every generation needs it.\n\n"
        "Image generation:\n"
        "- Use generate_image to create images with AI. Images are auto-saved to the media library — do NOT call upload_media after generate_image.\n"
        "- To iterate on an image, pass the URL from a previous generate_image result as reference_image_url.\n"
        "- Use attach_media to add a generated image to a post.\n"
        "- For upload_media, always prefer image_url over image_base64 to avoid timeouts with large payloads."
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


# Tools that return post-shaped payloads light up the same preview app via
# `_meta["ui/resourceUri"]`. Centralized so all post tools stay in sync.
_POST_UI_META = {"ui/resourceUri": "ui://antwork/post-preview.html"}

# list_media / get_media / generate_image / generate_video all share one gallery.
_MEDIA_UI_META = {"ui/resourceUri": "ui://antwork/media-gallery.html"}

# Time-series metric tools share one line chart.
_ANALYTICS_UI_META = {"ui/resourceUri": "ui://antwork/analytics-chart.html"}

# list_posts / search_posts share one compact table.
_POSTS_TABLE_UI_META = {"ui/resourceUri": "ui://antwork/posts-table.html"}


# ---------------------------------------------------------------------------
# Workspace discovery
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("Who am I?", read_only=True))
async def whoami() -> dict:
    """Get the current authenticated user's profile.

    Returns user ID, email, display name, and subscription status.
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
    }


# ---------------------------------------------------------------------------
# Read-only tools
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("Get workspace context", read_only=True))
async def get_workspace_context() -> dict:
    """Get an overview of a workspace.

    Returns workspace name, brand identity, connected platforms, voice profiles
    summary, and post stats. Call this to understand the workspace before acting.

    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid

    settings, brand, accounts, stats, profiles = await asyncio.gather(
        asyncio.to_thread(get_workspace_settings, wid),
        asyncio.to_thread(get_workspace_brand_dna, wid),
        asyncio.to_thread(get_workspace_social_accounts, wid),
        asyncio.to_thread(get_workspace_post_stats, wid),
        asyncio.to_thread(get_workspace_voice_profiles, wid),
    )

    identity = (brand or {}).get("brandIdentity", {})
    return {
        "workspaceId": wid,
        "workspace": {
            "name": settings.get("name", ""),
            "postingSchedule": settings.get("defaultPostingSchedule"),
        },
        "brand": {
            "name": identity.get("brandName", ""),
            "website": identity.get("website", ""),
        },
        "connectedAccounts": [
            {"platform": a["platform"], "name": a["accountName"], "handle": a["accountHandle"]}
            for a in accounts
        ],
        "voiceProfiles": [
            {"platform": p["platform"], "accountName": p["accountName"]}
            for p in profiles
        ],
        "postStats": stats,
    }


@mcp.tool(annotations=_annot("Get brand DNA", read_only=True))
async def get_brand_dna() -> dict:
    """Retrieve the brand strategy for a workspace.

    Returns brand identity (name, website, colors, logo) and content guidelines
    (target audience, goals, tone of voice, key messages).

    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid
    result = await asyncio.to_thread(get_workspace_brand_dna, wid)
    if not result:
        return {"error": "No brand DNA found for this workspace."}
    return result


@mcp.tool(annotations=_annot("List posts", read_only=True), meta=_POSTS_TABLE_UI_META)
async def list_posts(
    status: str | None = None,
    limit: int = 50,
) -> dict:
    """Retrieve recent posts from a workspace.

    Args:
        status: Filter by status: "draft", "scheduled", "published", or "failed".
        limit: Max posts to return (default 50, max 50).
    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid
    clamped_limit = min(max(1, limit), 50)
    posts = await asyncio.to_thread(get_workspace_posts, wid, limit=clamped_limit, status=status)
    return {"posts": posts, "totalCount": len(posts)}


@mcp.tool(annotations=_annot("List connected social accounts", read_only=True))
async def list_social_accounts() -> dict:
    """Retrieve active social media accounts connected to a workspace.

    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid
    accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
    return {"accounts": accounts, "totalCount": len(accounts)}


@mcp.tool(annotations=_annot("Get social-account connection URLs", read_only=True))
async def get_connection_urls() -> dict:
    """Get OAuth connection URLs for each social platform.

    Returns URLs the user can open in a browser to connect their social
    accounts. The MCP client should present these as clickable links.

    """
    from app.config import NEXTJS_PUBLIC_URL

    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid

    user_id = get_user_id()
    base = NEXTJS_PUBLIC_URL.rstrip("/")

    platforms = ["linkedin", "x", "facebook", "instagram", "threads", "youtube", "tiktok", "pinterest"]
    urls = {}
    for platform in platforms:
        urls[platform] = f"{base}/api/socials/{platform}/connect?workspaceId={wid}&userId={user_id}"

    # Check which are already connected
    accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
    connected = {a["platform"] for a in accounts}

    return {
        "connectionUrls": urls,
        "alreadyConnected": sorted(connected),
        "notConnected": sorted(set(platforms) - connected),
    }


@mcp.tool(annotations=_annot("Fetch recent posts from social platforms", read_only=True, open_world=True))
async def fetch_platform_posts(
    platform: str | None = None,
    max_posts: int = 10,
) -> dict:
    """Fetch recent posts from connected social media platforms.

    Retrieves actual published posts from your social accounts (not just
    Antwork drafts), including text, engagement metrics, publish date,
    and permalink. Useful for understanding what you've been posting
    and what's performing well.

    Args:
        platform: Filter to a specific platform (e.g., "linkedin", "x"). If omitted, fetches from all connected platforms.
        max_posts: Maximum posts per account (1-25, default 10).
    """
    wid = await _resolve_wid()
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


@mcp.tool(annotations=_annot("Get post counts by status", read_only=True))
async def get_post_stats() -> dict:
    """Retrieve aggregated post statistics for a workspace.

    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid
    return await asyncio.to_thread(get_workspace_post_stats, wid)


@mcp.tool(annotations=_annot("Get workspace settings", read_only=True))
async def get_workspace_settings_tool() -> dict:
    """Retrieve workspace settings.

    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid
    return await asyncio.to_thread(get_workspace_settings, wid)


@mcp.tool(annotations=_annot("Get voice profiles", read_only=True))
async def get_voice_profiles() -> dict:
    """Retrieve per-platform voice profiles derived from historical posts.

    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid
    profiles = await asyncio.to_thread(get_workspace_voice_profiles, wid)
    return {"profiles": profiles, "totalCount": len(profiles)}


@mcp.tool(annotations=_annot("Get performance summary", read_only=True))
async def get_performance(limit: int = 30) -> dict:
    """Get engagement performance data for published posts.

    Returns lifetime metrics on each published post (total likes, comments,
    shares, impressions accumulated since publish). For per-day historical
    engagement (e.g. "what happened in the last 7 days"), use
    get_engagement_history instead.

    Args:
        limit: Max posts to return (default 30, max 50).
    """
    wid = await _resolve_wid()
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
async def get_engagement_history(
    days: int = 30,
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
    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid

    try:
        data = await asyncio.to_thread(get_workspace_daily_metrics, wid, days=days)
    except Exception as e:
        logger.error("[MCP get_engagement_history] Error: %s", e)
        return {"error": "Failed to fetch engagement history. Please try again."}

    series = data.get("series", [])
    if not series or not data.get("platforms"):
        return {
            **data,
            "message": (
                "No daily engagement data available yet for this workspace. "
                "The daily rollup runs once per day — historical data accumulates from when "
                "your posts started being tracked. Use get_performance for lifetime totals."
            ),
        }
    return data


@mcp.tool(annotations=_annot("Get post by ID", read_only=True), meta=_POST_UI_META)
async def get_post(post_id: str) -> dict:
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
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    # Verify user has access to the post's workspace
    user_wid = await resolve_workspace_id()
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid
    return post


@mcp.tool(annotations=_annot("Get post metric history", read_only=True), meta=_ANALYTICS_UI_META)
async def get_post_history(post_id: str, days: int | None = None) -> dict:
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
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id()
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid

    try:
        history = await asyncio.to_thread(get_post_metrics_history, post_id, days=days)
    except Exception as e:
        logger.error("[MCP get_post_history] Error: %s", e)
        return {"error": "Failed to load post history. Please try again."}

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
async def get_optimal_posting_times() -> dict:
    """Get the workspace's configured posting schedule and connected platforms.

    """
    wid = await _resolve_wid()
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
    """
    wid = await _resolve_wid()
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
            "text": text,
            "platforms": platforms or [],
            "hashtags": hashtags or [],
        }
        if goal:
            result["goal"] = goal
        if scheduled_for:
            result["scheduledFor"] = scheduled_for
        if warning:
            result["warning"] = warning
        return result
    except Exception as e:
        logger.error("[MCP create_post] Error: %s", e)
        return {"error": "Failed to create post. Please try again."}


@mcp.tool(annotations=_annot("Update post", destructive=True), meta=_POST_UI_META)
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
    """
    # Resolve workspace from the post itself
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id()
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
        return {"error": "Failed to update post. Please try again."}


@mcp.tool(annotations=_annot("Delete post", destructive=True, open_world=True))
@requires("write")
async def delete_post_tool(
    post_id: str,
    delete_from_platforms: bool | list[str] | None = None,
    preserve_analytics: bool | None = None,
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
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id()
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
        return {"error": "Failed to delete post. Please try again."}


@mcp.tool(annotations=_annot("Publish post now", destructive=True, open_world=True))
@requires("publish")
async def publish_post(post_id: str) -> dict:
    """Publish a draft post immediately to all its configured platforms. Call this after create_post to publish right away instead of scheduling for later.

    Args:
        post_id: The post ID returned by create_post.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id()
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid
    try:
        return await asyncio.to_thread(nextjs_client.publish_post, wid, post_id)
    except Exception as e:
        logger.error("[MCP publish_post] Error: %s", e)
        return {"error": "Failed to publish post. Please try again."}


@mcp.tool(annotations=_annot("Schedule post", destructive=True, open_world=True))
@requires("publish")
async def schedule_post(post_id: str, scheduled_for: str) -> dict:
    """Schedule a draft post for automatic publishing at a specific time. Call this after create_post to actually schedule the post. The post must exist and have platforms assigned.

    Args:
        post_id: The post ID returned by create_post.
        scheduled_for: ISO 8601 datetime (e.g. "2026-04-01T10:00:00Z"). Must be in the future.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id()
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid
    try:
        return await asyncio.to_thread(nextjs_client.schedule_post, wid, post_id, scheduled_for)
    except Exception as e:
        logger.error("[MCP schedule_post] Error: %s", e)
        return {"error": "Failed to schedule post. Please try again."}


@mcp.tool(annotations=_annot("Retry failed publish", destructive=True, open_world=True))
@requires("publish")
async def retry_failed_post(post_id: str) -> dict:
    """Retry a post that failed to publish.

    Args:
        post_id: The failed post ID to retry.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id()
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid
    try:
        return await asyncio.to_thread(nextjs_client.retry_post, wid, post_id)
    except Exception as e:
        logger.error("[MCP retry_failed_post] Error: %s", e)
        return {"error": "Failed to retry post. Please try again."}


@mcp.tool(annotations=_annot("Duplicate post"), meta=_POST_UI_META)
@requires("write")
async def duplicate_post(
    post_id: str,
    platforms: list[str] | None = None,
    text: str | None = None,
    platform_texts: dict[str, str] | None = None,
) -> dict:
    """Duplicate an existing post, optionally changing platforms, base text, or platform variants.

    Args:
        post_id: The source post ID to duplicate.
        platforms: Override platforms for the new post.
        text: Override base text for the new post.
        platform_texts: Override per-platform variants. If omitted, the source post's variants are preserved.
    """
    source = await asyncio.to_thread(get_post_by_id, post_id)
    if not source:
        return {"error": "Source post not found."}
    user_wid = await resolve_workspace_id()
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
        return {"error": "Failed to duplicate post. Please try again."}


# ---------------------------------------------------------------------------
# Media tools
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("List media library", read_only=True), meta=_MEDIA_UI_META)
async def list_media(
    media_type: str | None = None,
    limit: int = 30,
) -> dict:
    """List media files in the workspace media library.

    Returns uploaded images, videos, and PDF documents with URLs that can be
    attached to posts. Use this to find existing media before creating posts
    for visual platforms like Instagram, TikTok, or Pinterest, or for
    LinkedIn document posts.

    Args:
        media_type: Filter by type: "image", "video", "document" (PDFs), or None for all.
        limit: Max items to return (default 30, max 50).
    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid
    clamped = min(max(1, limit), 50)
    # Normalize aliases: PDFs are stored as "document" in the DB
    normalized_type = "document" if media_type and media_type.lower() in ("pdf", "document") else media_type
    items = await asyncio.to_thread(
        get_workspace_media, wid, media_type=normalized_type, limit=clamped
    )
    return {"media": items, "totalCount": len(items)}


@mcp.tool(annotations=_annot("Attach media to post", destructive=True))
@requires("write")
async def attach_media(post_id: str, media_urls: list[str]) -> dict:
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
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    user_wid = await resolve_workspace_id()
    if not user_wid or post.get("workspaceId") != user_wid:
        return {"error": "Post not found."}
    wid = user_wid
    if not media_urls:
        return {"error": "At least one media URL is required."}
    try:
        await asyncio.to_thread(
            attach_media_to_post, post_id, media_urls, get_user_id()
        )
        return {"success": True, "postId": post_id, "mediaCount": len(media_urls)}
    except Exception as e:
        logger.error("[MCP attach_media] Error: %s", e)
        return {"error": "Failed to attach media. Please try again."}


@mcp.tool(annotations=_annot("Upload media file"))
@requires("media")
async def upload_media(
    image_url: str | None = None,
    image_base64: str | None = None,
    mime_type: str = "image/png",
) -> dict:
    """Upload a media file (image, video, or PDF) to the workspace media library.

    IMPORTANT: Prefer image_url over image_base64 whenever possible.
    Base64 uploads with large payloads may time out. If you have a URL
    (e.g., from generate_image), use image_url instead.

    Supported types:
      - Images: image/png, image/jpeg, image/gif
      - Videos: video/mp4, video/quicktime, video/webm
      - Documents: application/pdf (LinkedIn document posts only)

    Note: generate_image already saves to the media library automatically —
    do NOT call upload_media after generate_image.

    Args:
        image_url: Public URL of the file to upload. Antwork will download and store it. PREFERRED method. Despite the name, accepts images, videos, and PDFs.
        image_base64: Base64-encoded file data. Only use for small files when no URL is available.
        mime_type: MIME type (e.g. "image/png", "application/pdf", "video/mp4"). Used to determine media type and file extension for base64 uploads.
    """
    wid = await _resolve_wid()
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
        return {"error": "Failed to upload media. Please try again."}


@mcp.tool(annotations=_annot("Get media item", read_only=True), meta=_MEDIA_UI_META)
async def get_media(media_id: str) -> dict:
    """Get a single media item by ID.

    Returns the media URL, name, type, size, and upload date.

    Args:
        media_id: The media item ID.
    """
    item = await asyncio.to_thread(get_media_by_id, media_id)
    if not item:
        return {"error": "Media not found."}
    # Verify the user has access to the workspace this media belongs to
    user_wid = await resolve_workspace_id()
    if not user_wid or item.get("workspaceId") != user_wid:
        return {"error": "Media not found."}
    wid = user_wid
    return item


@mcp.tool(annotations=_annot("Delete media item", destructive=True))
@requires("media")
async def delete_media(media_id: str) -> dict:
    """Delete a media item from the workspace media library.

    This removes the Firestore record. The file in storage may still exist
    but will no longer appear in the media library.

    Args:
        media_id: The media item ID to delete.
    """
    item = await asyncio.to_thread(get_media_by_id, media_id)
    if not item:
        return {"error": "Media not found."}
    # Verify the user has access to the workspace this media belongs to
    user_wid = await resolve_workspace_id()
    if not user_wid or item.get("workspaceId") != user_wid:
        return {"error": "Media not found."}
    wid = user_wid
    try:
        await asyncio.to_thread(delete_media_item, media_id)
        return {"success": True, "deletedMediaId": media_id}
    except Exception as e:
        logger.error("[MCP delete_media] Error: %s", e)
        return {"error": "Failed to delete media. Please try again."}


# ---------------------------------------------------------------------------
# AI generation tools
# ---------------------------------------------------------------------------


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
) -> dict:
    """Generate on-brand post content using AI, based on the workspace's Brand DNA and voice profiles.

    This tool uses AI to create post text that matches the brand's tone,
    audience, and guidelines. Optionally creates a draft post automatically.

    Args:
        topic: What the post should be about (e.g., "product launch", "industry tips").
        platforms: Target platforms. If omitted, uses all connected platforms.
        goal: Post goal: "Educate", "Engage", "Promote", or "Entertain".
        language: Language for the content (e.g., "English", "Spanish"). Defaults to brand language.
        num_variants: Number of text variants to generate (1-3, default 1).
        auto_create_draft: If true, automatically creates a draft post with the first variant (default true).
    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid
    platform_err = _validate_platforms(platforms)
    if platform_err:
        return {"error": platform_err}
    num_variants = min(max(1, num_variants), 3)

    # Load brand context
    brand, voice_profiles, accounts = await asyncio.gather(
        asyncio.to_thread(get_workspace_brand_dna, wid),
        asyncio.to_thread(get_workspace_voice_profiles, wid),
        asyncio.to_thread(get_workspace_social_accounts, wid),
    )
    if not brand:
        return {"error": "No Brand DNA found. Set up your brand first at antwork.io."}

    # Default to connected platforms if none specified
    if not platforms:
        platforms = list({a["platform"] for a in accounts if a.get("platform")})
    if not platforms:
        return {"error": "No platforms specified and no social accounts connected."}

    # Determine language from brand settings
    lang = language
    if not lang:
        guidelines = (brand or {}).get("contentGuidelines", {})
        lang = guidelines.get("language") or "English"

    variants = await asyncio.to_thread(
        generate_post_content,
        topic=topic,
        platforms=platforms,
        brand=brand,
        voice_profiles=voice_profiles,
        goal=goal,
        language=lang,
        num_variants=num_variants,
    )
    if not variants:
        return {"error": "Failed to generate content. Please try again."}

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
                topic_title=topic,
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
    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid
    platform_err = _validate_platforms(platforms)
    if platform_err:
        return {"error": platform_err}
    num_posts = min(max(2, num_posts), 10)

    brand, voice_profiles, accounts = await asyncio.gather(
        asyncio.to_thread(get_workspace_brand_dna, wid),
        asyncio.to_thread(get_workspace_voice_profiles, wid),
        asyncio.to_thread(get_workspace_social_accounts, wid),
    )
    if not brand:
        return {"error": "No Brand DNA found. Set up your brand first at antwork.io."}

    if not platforms:
        platforms = list({a["platform"] for a in accounts if a.get("platform")})
    if not platforms:
        return {"error": "No platforms specified and no social accounts connected."}

    lang = language
    if not lang:
        guidelines = (brand or {}).get("contentGuidelines", {})
        lang = guidelines.get("language") or "English"

    posts = await asyncio.to_thread(
        generate_campaign_posts,
        topic=topic,
        num_posts=num_posts,
        platforms=platforms,
        brand=brand,
        voice_profiles=voice_profiles,
        goal=goal,
        language=lang,
    )
    if not posts:
        return {"error": "Failed to generate campaign. Please try again."}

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
                    topic_title=topic,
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
async def search_posts(
    query: str,
    status: str | None = None,
    platform: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    limit: int = 20,
) -> dict:
    """Search posts by keyword, status, platform, or date range.

    Args:
        query: Search keyword to match against post text (case-insensitive).
        status: Filter by status: "draft", "scheduled", "published", or "failed".
        platform: Filter by platform (e.g., "linkedin", "x").
        date_from: Filter posts from this date (ISO 8601, e.g., "2026-03-01").
        date_to: Filter posts until this date (ISO 8601, e.g., "2026-03-31").
        limit: Max posts to return (default 20, max 50).
    """
    wid = await _resolve_wid()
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
        topic = (post.get("topicTitle") or "").lower()
        if query_lower and query_lower not in text and query_lower not in topic:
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
    # MCP Apps spec (2026-01-26): the `_meta` key is the FLAT slash-delimited
    # key `"ui/resourceUri"`, not a nested `{"ui": {"resourceUri": …}}` object.
    # Hosts (Claude.ai) match on the literal key — get this wrong and the UI
    # never renders.
    meta={"ui/resourceUri": "ui://antwork/calendar.html"},
)
async def get_calendar(
    date_from: str | None = None,
    date_to: str | None = None,
) -> dict:
    """Get scheduled and published posts as an interactive calendar view.

    Returns posts grouped by date, useful for seeing what's coming up
    and finding gaps in the content schedule. On supported clients this
    renders an interactive calendar UI.

    Args:
        date_from: Start date (ISO 8601, e.g., "2026-03-24"). Defaults to today.
        date_to: End date (ISO 8601, e.g., "2026-03-31"). Defaults to 7 days from start.
    """
    wid = await _resolve_wid()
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
    }


# ---------------------------------------------------------------------------
# Brand management tools
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("Update brand guidelines", destructive=True))
@requires("write")
async def update_brand_guidelines(
    tone_of_voice: list[str] | None = None,
    target_audience: list[str] | None = None,
    main_goals: list[str] | None = None,
    additional_guidance: str | None = None,
    language: str | None = None,
    include_hashtags: str | None = None,
    include_emojis: str | None = None,
) -> dict:
    """Update the workspace's brand content guidelines.

    Only the provided fields are updated; others remain unchanged.

    Args:
        tone_of_voice: Brand tone descriptors, e.g. ["professional", "friendly"].
        target_audience: Target audience segments, e.g. ["startup founders", "developers"].
        main_goals: Content goals, e.g. ["build authority", "drive signups"].
        additional_guidance: Free-text guidance for content generation.
        language: Preferred content language (e.g., "English", "Spanish").
        include_hashtags: Hashtag preference: "yes", "no", or "sometimes".
        include_emojis: Emoji preference: "yes", "no", or "sometimes".
    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid

    updates: dict[str, Any] = {}
    updated_fields = []

    if tone_of_voice is not None:
        updates["contentGuidelines.toneOfVoice"] = {"en": tone_of_voice, "es": tone_of_voice}
        updated_fields.append("toneOfVoice")
    if target_audience is not None:
        updates["contentGuidelines.targetAudience"] = {"en": target_audience, "es": target_audience}
        updated_fields.append("targetAudience")
    if main_goals is not None:
        updates["contentGuidelines.mainGoals"] = {"en": main_goals, "es": main_goals}
        updated_fields.append("mainGoals")
    if additional_guidance is not None:
        updates["contentGuidelines.additionalGuidance"] = {"en": additional_guidance, "es": additional_guidance}
        updated_fields.append("additionalGuidance")
    if language is not None:
        updates["contentGuidelines.language"] = language
        updated_fields.append("language")
    if include_hashtags is not None:
        updates["contentGuidelines.includeHashtags"] = include_hashtags
        updated_fields.append("includeHashtags")
    if include_emojis is not None:
        updates["contentGuidelines.includeEmojis"] = include_emojis
        updated_fields.append("includeEmojis")

    if not updates:
        return {"error": "No fields to update. Provide at least one parameter."}

    try:
        await asyncio.to_thread(update_brand_dna, wid, updates)
        return {"success": True, "updatedFields": updated_fields}
    except Exception as e:
        logger.error("[MCP update_brand_guidelines] Error: %s", e)
        return {"error": "Failed to update brand guidelines. Please try again."}


@mcp.tool(annotations=_annot("Update brand identity", destructive=True))
@requires("write")
async def update_brand_identity(
    brand_name: str | None = None,
    website: str | None = None,
    logo_url: str | None = None,
    color_primary: str | None = None,
    color_secondary: str | None = None,
    color_accent: str | None = None,
    color_background: str | None = None,
) -> dict:
    """Update the workspace's brand identity (name, website, logo, colors).

    Only the provided fields are updated; others remain unchanged.
    Use update_brand_guidelines for content guidelines (tone, audience, goals).

    Args:
        brand_name: The brand or company name.
        website: Brand website URL.
        logo_url: URL to the brand logo image.
        color_primary: Primary brand color (hex, e.g. "#FF5733").
        color_secondary: Secondary brand color (hex).
        color_accent: Accent brand color (hex).
        color_background: Background brand color (hex).
    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return wid

    updates: dict[str, Any] = {}
    updated_fields: list[str] = []

    if brand_name is not None:
        updates["brandIdentity.brandName"] = brand_name
        updated_fields.append("brandName")
    if website is not None:
        updates["brandIdentity.website"] = website
        updated_fields.append("website")
    if logo_url is not None:
        updates["brandIdentity.branding.logo"] = logo_url
        updated_fields.append("logo")

    color_updates: dict[str, str] = {}
    if color_primary is not None:
        color_updates["primary"] = color_primary
    if color_secondary is not None:
        color_updates["secondary"] = color_secondary
    if color_accent is not None:
        color_updates["accent"] = color_accent
    if color_background is not None:
        color_updates["background"] = color_background

    if color_updates:
        for key, value in color_updates.items():
            updates[f"brandIdentity.branding.colors.{key}"] = value
        updated_fields.append("colors")

    if not updates:
        return {"error": "No fields to update. Provide at least one parameter."}

    try:
        await asyncio.to_thread(update_brand_dna, wid, updates)
        return {"success": True, "updatedFields": updated_fields}
    except Exception as e:
        logger.error("[MCP update_brand_identity] Error: %s", e)
        return {"error": "Failed to update brand identity. Please try again."}


@mcp.tool(annotations=_annot("Update workspace settings", destructive=True))
@requires("write")
async def update_workspace_settings(
    timezone: str | None = None,
    preferred_times: list[str] | None = None,
) -> dict:
    """Update workspace settings such as the default posting schedule.

    Only the provided fields are updated; others remain unchanged.

    Args:
        timezone: IANA timezone for scheduling, e.g. "Europe/Madrid", "America/New_York".
        preferred_times: List of preferred posting times in HH:MM format, e.g. ["09:00", "18:00"].
    """
    wid = await _resolve_wid()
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
        return {"error": "Failed to update workspace settings. Please try again."}


@mcp.tool(annotations=_annot("Get platform character limits", read_only=True))
async def get_platform_limits() -> dict:
    """Get character limits, supported media types, and content specs for all platforms.

    Use this to understand platform constraints before creating or generating posts.
    """
    specs = {
        "linkedin": {"maxChars": 3000, "postTypes": ["text", "image", "video", "document"], "maxImages": 20, "videoFormats": ["MP4"], "maxVideoSize": "5 GB"},
        "x": {"maxChars": 280, "postTypes": ["text", "image", "video"], "maxImages": 4, "videoFormats": ["MP4", "MOV"], "maxVideoSize": "512 MB"},
        "facebook": {"maxChars": 63206, "postTypes": ["text", "image", "video"], "maxImages": 10, "videoFormats": ["MP4", "MOV"], "maxVideoSize": "10 GB"},
        "instagram": {"maxChars": 2200, "postTypes": ["image", "video", "carousel"], "maxImages": 10, "videoFormats": ["MP4", "MOV"], "maxVideoSize": "4 GB", "requiresMedia": True},
        "threads": {"maxChars": 500, "postTypes": ["text", "image", "video"], "maxImages": 10, "videoFormats": ["MP4", "MOV"], "maxVideoSize": "1 GB"},
        "youtube": {"maxChars": 5000, "postTypes": ["text", "image", "video"], "maxImages": 1, "videoFormats": ["MP4", "MOV", "AVI", "WMV", "WebM"], "maxVideoSize": "256 GB", "requirements": "500+ subscribers for community posts"},
        "tiktok": {"maxChars": 4000, "postTypes": ["video"], "videoFormats": ["MP4", "MOV", "WebM"], "maxVideoSize": "4 GB", "requiresMedia": True},
        "pinterest": {"maxChars": 500, "postTypes": ["image", "video"], "maxImages": 1, "videoFormats": ["MP4", "MOV"], "maxVideoSize": "2 GB", "requiresMedia": True},
    }
    return {"platforms": specs}


# ---------------------------------------------------------------------------
# Image generation tools
# ---------------------------------------------------------------------------


@mcp.tool(annotations=_annot("Generate image with AI", open_world=True), meta=_MEDIA_UI_META)
@requires("media")
async def generate_image(
    prompt: str,
    reference_image_url: str | None = None,
    aspect_ratio: str | None = None,
    style: str | None = None,
) -> list:
    """Generate an image using AI and save it to the workspace media library.

    The image is AUTOMATICALLY uploaded to the media library. Do NOT call
    upload_media after this — the returned URL is already stored. Use
    attach_media with the returned URL to add the image to a post.

    For iteration: pass reference_image_url (a URL from a previous
    generate_image call or from the media library) to modify an existing image.

    Args:
        prompt: Detailed description of the image to generate (e.g., "minimalist social media banner with gradient background and bold typography saying 'Launch Day'").
        reference_image_url: URL of an existing image to use as reference for iteration. Pass a URL from a previous generate_image result or from the media library.
        aspect_ratio: Desired aspect ratio (e.g., "1:1", "16:9", "9:16", "4:5"). Defaults to "1:1".
        style: Visual style hint (e.g., "photorealistic", "illustration", "flat design", "3d render", "watercolor"). Added to the prompt automatically.
    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return [TextContent(type="text", text=json.dumps(wid))]

    # Check image generation quota
    user_id = get_user_id()
    quota_err = await _check_image_gen_quota(user_id)
    if quota_err:
        return [TextContent(type="text", text=json.dumps(quota_err))]

    # Build the full prompt with optional style
    full_prompt = prompt
    if style:
        full_prompt = f"{prompt}. Style: {style}."
    if aspect_ratio:
        full_prompt = f"{full_prompt} Aspect ratio: {aspect_ratio}."

    # Download reference image if provided
    ref_base64 = None
    ref_mime = None
    if reference_image_url:
        try:
            import base64 as b64
            import httpx
            resp = await asyncio.to_thread(
                lambda: httpx.get(reference_image_url, timeout=15, follow_redirects=True)
            )
            resp.raise_for_status()
            ref_base64 = b64.b64encode(resp.content).decode("utf-8")
            ref_mime = resp.headers.get("content-type", "image/png").split(";")[0].strip()
        except Exception as e:
            logger.warning("[MCP generate_image] Failed to download reference image: %s", e)

    # Generate the image
    result = await asyncio.to_thread(
        _generate_image_vertex,
        prompt=full_prompt,
        reference_image_base64=ref_base64,
        reference_mime_type=ref_mime,
        aspect_ratio=aspect_ratio,
    )

    if not result:
        return [TextContent(type="text", text=json.dumps({
            "error": "Failed to generate image. Try a different prompt or try again."
        }))]

    image_base64, mime_type = result

    # Upload to media library
    try:
        url = await asyncio.to_thread(
            upload_image_to_storage, wid, image_base64, mime_type
        )
        from google.cloud.firestore_v1 import SERVER_TIMESTAMP
        from app.firestore.client import get_db
        db = get_db()
        ext = mime_type.split("/")[-1] if "/" in mime_type else "png"
        _, doc_ref = await asyncio.to_thread(
            lambda: db.collection("media").add({
                "workspaceId": wid,
                "ownerId": user_id,
                "url": url,
                "name": f"ai-generated.{ext}",
                "type": "image",
                "source": "ai",
                "uploadedAt": SERVER_TIMESTAMP,
            })
        )
        media_info = {"url": url, "mediaId": doc_ref.id}
    except Exception as e:
        logger.error("[MCP generate_image] Failed to save to media library: %s", e)
        media_info = {"error": "Image generated but failed to save to media library."}

    return [
        ImageContent(type="image", data=image_base64, mimeType=mime_type),
        TextContent(type="text", text=json.dumps(media_info)),
    ]


@mcp.tool(annotations=_annot("Generate video with AI", open_world=True), meta=_MEDIA_UI_META)
@requires("media")
async def generate_video(
    prompt: str,
    aspect_ratio: str | None = None,
    duration_seconds: int | None = None,
    resolution: str | None = None,
    generate_audio: bool | None = None,
    negative_prompt: str | None = None,
) -> list:
    """Generate a short video using Veo 3.1 Lite and save it to the workspace media library.

    The video is AUTOMATICALLY uploaded to the media library. Do NOT call
    upload_media after this — the returned URL is already stored. Use
    attach_media with the returned media URL to add the video to a post.

    Veo 3.1 Lite supports 4–8 second clips at 16:9 (landscape) or 9:16 (portrait).
    Generation typically takes 30–120 seconds — this tool blocks until the
    video is ready and uploaded.

    Args:
        prompt: Detailed description of the video to generate (camera, motion,
            subject, scene, mood). Be specific — Veo rewards detailed prompts.
        aspect_ratio: "16:9" (landscape, default) or "9:16" (portrait — Reels/Shorts/TikTok).
        duration_seconds: Clip duration. Veo 3.1 Lite supports 4–8s. Defaults to model default.
        resolution: "720p" (default) or "1080p".
        generate_audio: Whether to generate an audio track. Defaults to True.
        negative_prompt: Things to avoid in the video (e.g., "blurry, low quality, watermarks").
    """
    wid = await _resolve_wid()
    if isinstance(wid, dict):
        return [TextContent(type="text", text=json.dumps(wid))]

    user_id = get_user_id()
    quota_err = await _check_video_gen_quota(user_id)
    if quota_err:
        return [TextContent(type="text", text=json.dumps(quota_err))]

    # Generate the video (long-running, ~30–120s)
    result = await asyncio.to_thread(
        _generate_video_vertex,
        prompt=prompt,
        aspect_ratio=aspect_ratio,
        duration_seconds=duration_seconds,
        resolution=resolution,
        generate_audio=generate_audio,
        negative_prompt=negative_prompt,
    )

    if not result:
        return [TextContent(type="text", text=json.dumps({
            "error": "Failed to generate video. Try a different prompt or try again."
        }))]

    video_bytes, mime_type = result

    # Upload to media library
    try:
        url = await asyncio.to_thread(
            upload_video_to_storage, wid, video_bytes, mime_type
        )
        from google.cloud.firestore_v1 import SERVER_TIMESTAMP
        from app.firestore.client import get_db
        db = get_db()
        ext = mime_type.split("/")[-1] if "/" in mime_type else "mp4"
        _, doc_ref = await asyncio.to_thread(
            lambda: db.collection("media").add({
                "workspaceId": wid,
                "ownerId": user_id,
                "url": url,
                "name": f"ai-generated.{ext}",
                "type": "video",
                "source": "ai-video",
                "model": "veo-3.1-lite",
                "prompt": prompt,
                "aspectRatio": aspect_ratio or "16:9",
                "durationSeconds": duration_seconds,
                "resolution": resolution or "720p",
                "hasAudio": True if generate_audio is None else bool(generate_audio),
                "uploadedAt": SERVER_TIMESTAMP,
            })
        )
        media_info = {
            "url": url,
            "mediaId": doc_ref.id,
            "type": "video",
            "mimeType": mime_type,
            "model": "veo-3.1-lite",
        }
    except Exception as e:
        logger.error("[MCP generate_video] Failed to save to media library: %s", e)
        media_info = {"error": "Video generated but failed to save to media library."}

    return [TextContent(type="text", text=json.dumps(media_info))]
