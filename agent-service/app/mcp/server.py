"""MCP server exposing Antwork workspace tools and resources.

Runs as a Streamable HTTP transport mounted on the FastAPI app at /mcp.
Authenticates via X-API-Key header. Workspace and user are auto-resolved
from the API key — tools never require workspace_id or user_id parameters.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any

from mcp.server.fastmcp import FastMCP

from app.firestore.brand_dna import get_workspace_brand_dna
from app.firestore.posts import (
    create_draft_post,
    delete_post,
    get_post_by_id,
    get_published_posts_with_metrics,
    get_workspace_posts,
    update_post,
)
from app.firestore.social_accounts import get_workspace_social_accounts
from app.firestore.voice_profiles import get_workspace_voice_profiles
from app.firestore.workspace import get_workspace_post_stats, get_workspace_settings
from app.mcp.context import get_workspace_id, get_user_id
from app.mcp import nextjs_client

logger = logging.getLogger(__name__)

VALID_PLATFORMS = {"linkedin", "x", "facebook", "instagram", "threads", "youtube", "tiktok", "pinterest"}
VALID_STATUSES = {"draft", "scheduled"}


async def _verify_post_ownership(post_id: str) -> dict | None:
    """Verify a post exists and belongs to the current workspace.

    Returns the post dict if valid, or an error dict if not.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    if post.get("workspaceId") != get_workspace_id():
        return {"error": "Post not found."}  # Don't reveal it exists in another workspace
    return None


def _validate_platforms(platforms: list[str] | None) -> str | None:
    """Return an error message if platforms list contains invalid values."""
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
        "analytics for a workspace. The workspace is automatically determined from "
        "your API key — you don't need to specify it."
    ),
    stateless_http=True,
    json_response=True,
    # Disable DNS rebinding protection — Cloud Run handles security at infra level,
    # and the Host header is the Cloud Run service URL, not localhost.
    transport_security={"enable_dns_rebinding_protection": False},
)


# ---------------------------------------------------------------------------
# Read-only tools
# ---------------------------------------------------------------------------


@mcp.tool()
async def get_workspace_context() -> dict:
    """Get an overview of the current workspace.

    Returns workspace name, brand identity, connected platforms, voice profiles
    summary, and post stats — everything an agent needs to understand the
    workspace before taking action. Call this first.
    """
    wid = get_workspace_id()
    settings, brand, accounts, stats, profiles = await asyncio.gather(
        asyncio.to_thread(get_workspace_settings, wid),
        asyncio.to_thread(get_workspace_brand_dna, wid),
        asyncio.to_thread(get_workspace_social_accounts, wid),
        asyncio.to_thread(get_workspace_post_stats, wid),
        asyncio.to_thread(get_workspace_voice_profiles, wid),
    )

    identity = (brand or {}).get("brandIdentity", {})
    return {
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


@mcp.tool()
async def get_brand_dna() -> dict:
    """Retrieve the brand strategy for this workspace.

    Returns brand identity (name, website, colors, logo) and content guidelines
    (target audience, goals, tone of voice, key messages). This defines WHAT to
    communicate. For HOW to write, use get_voice_profiles.
    """
    result = await asyncio.to_thread(get_workspace_brand_dna, get_workspace_id())
    if not result:
        return {"error": "No brand DNA found for this workspace."}
    return result


@mcp.tool()
async def list_posts(
    status: str | None = None,
    limit: int = 50,
) -> dict:
    """Retrieve recent posts from this workspace.

    Returns posts with content, platforms, status, scheduled date, and
    engagement metrics (likes, comments, shares, impressions) for published posts.

    Args:
        status: Filter by status: "draft", "scheduled", "published", or "failed".
        limit: Max posts to return (default 50, max 50).
    """
    clamped_limit = min(max(1, limit), 50)
    posts = await asyncio.to_thread(
        get_workspace_posts, get_workspace_id(), limit=clamped_limit, status=status
    )
    return {"posts": posts, "totalCount": len(posts)}


@mcp.tool()
async def list_social_accounts() -> dict:
    """Retrieve active social media accounts connected to this workspace.

    Returns platform, account name, handle, type, and token health status
    for each connected account.
    """
    accounts = await asyncio.to_thread(get_workspace_social_accounts, get_workspace_id())
    return {"accounts": accounts, "totalCount": len(accounts)}


@mcp.tool()
async def get_post_stats() -> dict:
    """Retrieve aggregated post statistics for this workspace.

    Returns total count, breakdown by status (draft/scheduled/published/failed),
    and breakdown by platform.
    """
    return await asyncio.to_thread(get_workspace_post_stats, get_workspace_id())


@mcp.tool()
async def get_workspace_settings_tool() -> dict:
    """Retrieve workspace settings.

    Returns workspace name, default posting schedule (timezone, preferred times),
    connected platforms, and selected social accounts.
    """
    return await asyncio.to_thread(get_workspace_settings, get_workspace_id())


@mcp.tool()
async def get_voice_profiles() -> dict:
    """Retrieve per-platform voice profiles derived from historical posts.

    Returns writing style, tone, emoji usage, hashtag patterns, content themes,
    and mannerisms for each platform. This defines HOW to write and complements
    brand DNA (which defines WHAT to communicate).
    """
    profiles = await asyncio.to_thread(get_workspace_voice_profiles, get_workspace_id())
    return {"profiles": profiles, "totalCount": len(profiles)}


# ---------------------------------------------------------------------------
# Write tools
# ---------------------------------------------------------------------------


@mcp.tool()
async def create_post(
    text: str,
    platforms: list[str] | None = None,
    hashtags: list[str] | None = None,
    goal: str | None = None,
    scheduled_for: str | None = None,
) -> dict:
    """Create a draft post in the workspace.

    The post is created as a draft. To schedule it, set scheduled_for to an
    ISO 8601 datetime string.

    Args:
        text: The post text content.
        platforms: Target platforms, e.g. ["linkedin", "x", "facebook"].
        hashtags: Hashtags without the # prefix.
        goal: Post goal, e.g. "Educate", "Engage", "Promote", "Entertain".
        scheduled_for: ISO 8601 datetime for scheduling (e.g. "2026-04-01T10:00:00Z").
    """
    platform_err = _validate_platforms(platforms)
    if platform_err:
        return {"error": platform_err}

    parsed_schedule = None
    if scheduled_for:
        try:
            parsed_schedule = datetime.fromisoformat(scheduled_for)
        except ValueError:
            return {"error": "Invalid scheduled_for format. Use ISO 8601 (e.g. 2026-04-01T10:00:00Z)."}

    try:
        post_id = await asyncio.to_thread(
            create_draft_post,
            workspace_id=get_workspace_id(),
            owner_id=get_user_id(),
            text=text,
            platforms=platforms,
            hashtags=hashtags,
            goal=goal,
            scheduled_for=parsed_schedule,
        )
        return {"success": True, "postId": post_id}
    except Exception as e:
        logger.error("[MCP create_post] Error: %s", e)
        return {"error": "Failed to create post. Please try again."}


@mcp.tool()
async def update_post_tool(
    post_id: str,
    text: str | None = None,
    platforms: list[str] | None = None,
    hashtags: list[str] | None = None,
    goal: str | None = None,
    status: str | None = None,
    scheduled_for: str | None = None,
) -> dict:
    """Update an existing post.

    Only provided fields are updated; others remain unchanged.

    Args:
        post_id: The post ID to update.
        text: New post text.
        platforms: Updated platform list.
        hashtags: Updated hashtags without # prefix.
        goal: Updated goal.
        status: "draft" or "scheduled".
        scheduled_for: ISO 8601 datetime for scheduling.
    """
    err = await _verify_post_ownership(post_id)
    if err:
        return err
    if status and status not in VALID_STATUSES:
        return {"error": f"Invalid status. Must be one of: {sorted(VALID_STATUSES)}"}
    platform_err = _validate_platforms(platforms)
    if platform_err:
        return {"error": platform_err}
    try:
        await asyncio.to_thread(
            update_post,
            post_id=post_id,
            updated_by=get_user_id(),
            text=text,
            platforms=platforms,
            hashtags=hashtags,
            goal=goal,
            status=status,
            scheduled_for=scheduled_for,
        )
        updated_fields = [
            k
            for k, v in {
                "text": text,
                "platforms": platforms,
                "hashtags": hashtags,
                "goal": goal,
                "status": status,
                "scheduled_for": scheduled_for,
            }.items()
            if v is not None
        ]
        return {"success": True, "postId": post_id, "updatedFields": updated_fields}
    except Exception as e:
        logger.error("[MCP update_post] Error: %s", e)
        return {"error": "Failed to update post. Please try again."}


@mcp.tool()
async def delete_post_tool(post_id: str) -> dict:
    """Delete a post from the workspace.

    This permanently removes the post. Use with caution.

    Args:
        post_id: The post ID to delete.
    """
    err = await _verify_post_ownership(post_id)
    if err:
        return err
    try:
        await asyncio.to_thread(delete_post, post_id)
        return {"success": True, "postId": post_id}
    except Exception as e:
        logger.error("[MCP delete_post] Error: %s", e)
        return {"error": "Failed to delete post. Please try again."}


@mcp.tool()
async def get_performance(limit: int = 30) -> dict:
    """Get engagement performance data for published posts.

    Returns published posts with per-platform metrics (likes, comments,
    shares, impressions) and aggregated totals. Useful for analyzing
    what content performs best.

    Args:
        limit: Max posts to return (default 30, max 50).
    """
    clamped = min(max(1, limit), 50)
    posts = await asyncio.to_thread(
        get_published_posts_with_metrics, get_workspace_id(), limit=clamped
    )
    if not posts:
        return {"posts": [], "summary": None, "message": "No published posts with metrics yet."}

    # Aggregate summary across all returned posts
    summary = {"likes": 0, "comments": 0, "shares": 0, "impressions": 0, "postCount": len(posts)}
    for p in posts:
        m = p.get("metrics", {})
        for k in ("likes", "comments", "shares", "impressions"):
            summary[k] += m.get(k, 0)

    return {"posts": posts, "summary": summary}


@mcp.tool()
async def get_post(post_id: str) -> dict:
    """Get a single post by ID.

    Returns full post details including text, platforms, status, schedule,
    engagement metrics, and per-platform publish status.

    Args:
        post_id: The post ID.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    if post.get("workspaceId") != get_workspace_id():
        return {"error": "Post does not belong to this workspace."}
    return post


@mcp.tool()
async def publish_post(post_id: str) -> dict:
    """Publish a post immediately to all its configured platforms.

    The post must be a draft or scheduled post with at least one platform.
    Publishing happens asynchronously — the post is queued and published
    within seconds.

    Args:
        post_id: The post ID to publish.
    """
    err = await _verify_post_ownership(post_id)
    if err:
        return err
    try:
        result = await asyncio.to_thread(
            nextjs_client.publish_post, get_workspace_id(), post_id
        )
        return result
    except Exception as e:
        logger.error("[MCP publish_post] Error: %s", e)
        return {"error": "Failed to publish post. Please try again."}


@mcp.tool()
async def schedule_post(post_id: str, scheduled_for: str) -> dict:
    """Schedule a post for publishing at a specific time.

    The post must be a draft or failed post with at least one platform.
    The scheduled time must be in the future (max 30 days).

    Args:
        post_id: The post ID to schedule.
        scheduled_for: ISO 8601 datetime (e.g. "2026-04-01T10:00:00Z").
    """
    err = await _verify_post_ownership(post_id)
    if err:
        return err
    try:
        result = await asyncio.to_thread(
            nextjs_client.schedule_post, get_workspace_id(), post_id, scheduled_for
        )
        return result
    except Exception as e:
        logger.error("[MCP schedule_post] Error: %s", e)
        return {"error": "Failed to schedule post. Please try again."}


@mcp.tool()
async def retry_failed_post(post_id: str) -> dict:
    """Retry a post that failed to publish.

    Clears all platform errors and reschedules the post for immediate
    re-publishing (1 minute from now). Only works on posts with status "failed".

    Args:
        post_id: The failed post ID to retry.
    """
    err = await _verify_post_ownership(post_id)
    if err:
        return err
    try:
        result = await asyncio.to_thread(
            nextjs_client.retry_post, get_workspace_id(), post_id
        )
        return result
    except Exception as e:
        logger.error("[MCP retry_failed_post] Error: %s", e)
        return {"error": "Failed to retry post. Please try again."}


@mcp.tool()
async def duplicate_post(
    post_id: str,
    platforms: list[str] | None = None,
    text: str | None = None,
) -> dict:
    """Duplicate an existing post, optionally changing platforms or text.

    Creates a new draft post based on an existing one. Useful for repurposing
    content across different platforms or creating variations.

    Args:
        post_id: The source post ID to duplicate.
        platforms: Override platforms for the new post. If not provided, uses the original platforms.
        text: Override text for the new post. If not provided, uses the original text.
    """
    source = await asyncio.to_thread(get_post_by_id, post_id)
    if not source:
        return {"error": "Source post not found."}
    if source.get("workspaceId") != get_workspace_id():
        return {"error": "Post does not belong to this workspace."}

    try:
        new_id = await asyncio.to_thread(
            create_draft_post,
            workspace_id=get_workspace_id(),
            owner_id=get_user_id(),
            text=text or source.get("text", ""),
            platforms=platforms or source.get("platforms", []),
            hashtags=source.get("hashtags"),
            goal=source.get("goal"),
        )
        return {"success": True, "postId": new_id, "duplicatedFrom": post_id}
    except Exception as e:
        logger.error("[MCP duplicate_post] Error: %s", e)
        return {"error": f"Failed to duplicate post: {e}"}


@mcp.tool()
async def get_optimal_posting_times() -> dict:
    """Get the workspace's configured posting schedule and connected platforms.

    Returns the default posting schedule (timezone, preferred times per day),
    which platforms are connected, and which accounts are selected. Useful for
    deciding when to schedule posts.
    """
    settings = await asyncio.to_thread(get_workspace_settings, get_workspace_id())
    schedule = settings.get("defaultPostingSchedule")
    return {
        "postingSchedule": schedule,
        "connectedPlatforms": settings.get("connectedPlatforms", []),
        "selectedAccounts": settings.get("selectedAccounts", {}),
    }


# ---------------------------------------------------------------------------
# Resources (read-only context for LLMs)
# ---------------------------------------------------------------------------
# Note: Resources use URI templates and still need workspace_id in the URI.
# These are accessed by the LLM client providing the workspace_id in the URI.
# For simplicity, we keep them as-is — tools are the primary interface.


@mcp.resource("workspace://brand")
async def brand_resource() -> str:
    """Brand strategy and content guidelines for this workspace."""
    result = await asyncio.to_thread(get_workspace_brand_dna, get_workspace_id())
    if not result:
        return json.dumps({"error": "No brand DNA found."})
    return json.dumps(result, default=str)


@mcp.resource("workspace://posts")
async def posts_resource() -> str:
    """Recent posts in this workspace."""
    posts = await asyncio.to_thread(get_workspace_posts, get_workspace_id(), limit=25)
    return json.dumps({"posts": posts, "totalCount": len(posts)}, default=str)


@mcp.resource("workspace://social-accounts")
async def social_accounts_resource() -> str:
    """Connected social media accounts for this workspace."""
    accounts = await asyncio.to_thread(get_workspace_social_accounts, get_workspace_id())
    return json.dumps({"accounts": accounts, "totalCount": len(accounts)}, default=str)


@mcp.resource("workspace://voice-profiles")
async def voice_profiles_resource() -> str:
    """Per-platform voice profiles for this workspace."""
    profiles = await asyncio.to_thread(get_workspace_voice_profiles, get_workspace_id())
    return json.dumps({"profiles": profiles, "totalCount": len(profiles)}, default=str)


@mcp.resource("workspace://analytics")
async def analytics_resource() -> str:
    """Post statistics and analytics for this workspace."""
    stats = await asyncio.to_thread(get_workspace_post_stats, get_workspace_id())
    return json.dumps(stats, default=str)
