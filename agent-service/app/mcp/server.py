"""MCP server exposing Antwork workspace tools and resources.

Runs as a Streamable HTTP transport mounted on the FastAPI app at /mcp.
Authenticates via API key in the Authorization header.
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
    get_workspace_posts,
    update_post,
)
from app.firestore.social_accounts import get_workspace_social_accounts
from app.firestore.voice_profiles import get_workspace_voice_profiles
from app.firestore.workspace import get_workspace_post_stats, get_workspace_settings

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# MCP Server instance
# ---------------------------------------------------------------------------

mcp = FastMCP(
    "Antwork",
    instructions=(
        "Antwork is a social media management platform. Use these tools to manage "
        "posts, read brand strategy, view connected social accounts, and access "
        "analytics for a workspace. Every tool requires a workspace_id parameter."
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
async def get_brand_dna(workspace_id: str) -> dict:
    """Retrieve the brand strategy for a workspace.

    Returns brand identity (name, website, colors, logo) and content guidelines
    (target audience, goals, tone of voice, key messages). This defines WHAT to
    communicate. For HOW to write, use get_voice_profiles.

    Args:
        workspace_id: The workspace ID to retrieve brand DNA for.
    """
    result = await asyncio.to_thread(get_workspace_brand_dna, workspace_id)
    if not result:
        return {"error": "No brand DNA found for this workspace."}
    return result


@mcp.tool()
async def list_posts(
    workspace_id: str,
    status: str | None = None,
    limit: int = 50,
) -> dict:
    """Retrieve recent posts from a workspace.

    Returns posts with content, platforms, status, scheduled date, and
    engagement metrics (likes, comments, shares, impressions) for published posts.

    Args:
        workspace_id: The workspace ID.
        status: Filter by status: "draft", "scheduled", "published", or "failed".
        limit: Max posts to return (default 50, max 50).
    """
    clamped_limit = min(max(1, limit), 50)
    posts = await asyncio.to_thread(
        get_workspace_posts, workspace_id, limit=clamped_limit, status=status
    )
    return {"posts": posts, "totalCount": len(posts)}


@mcp.tool()
async def list_social_accounts(workspace_id: str) -> dict:
    """Retrieve active social media accounts connected to a workspace.

    Returns platform, account name, handle, type, and token health status
    for each connected account.

    Args:
        workspace_id: The workspace ID.
    """
    accounts = await asyncio.to_thread(get_workspace_social_accounts, workspace_id)
    return {"accounts": accounts, "totalCount": len(accounts)}


@mcp.tool()
async def get_post_stats(workspace_id: str) -> dict:
    """Retrieve aggregated post statistics for a workspace.

    Returns total count, breakdown by status (draft/scheduled/published/failed),
    and breakdown by platform.

    Args:
        workspace_id: The workspace ID.
    """
    return await asyncio.to_thread(get_workspace_post_stats, workspace_id)


@mcp.tool()
async def get_workspace_settings_tool(workspace_id: str) -> dict:
    """Retrieve workspace settings.

    Returns workspace name, default posting schedule (timezone, preferred times),
    connected platforms, and selected social accounts.

    Args:
        workspace_id: The workspace ID.
    """
    return await asyncio.to_thread(get_workspace_settings, workspace_id)


@mcp.tool()
async def get_voice_profiles(workspace_id: str) -> dict:
    """Retrieve per-platform voice profiles derived from historical posts.

    Returns writing style, tone, emoji usage, hashtag patterns, content themes,
    and mannerisms for each platform. This defines HOW to write and complements
    brand DNA (which defines WHAT to communicate).

    Args:
        workspace_id: The workspace ID.
    """
    profiles = await asyncio.to_thread(get_workspace_voice_profiles, workspace_id)
    return {"profiles": profiles, "totalCount": len(profiles)}


# ---------------------------------------------------------------------------
# Write tools
# ---------------------------------------------------------------------------


@mcp.tool()
async def create_post(
    workspace_id: str,
    user_id: str,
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
        workspace_id: The workspace ID.
        user_id: The user creating the post.
        text: The post text content.
        platforms: Target platforms, e.g. ["linkedin", "x", "facebook"].
        hashtags: Hashtags without the # prefix.
        goal: Post goal, e.g. "Educate", "Engage", "Promote", "Entertain".
        scheduled_for: ISO 8601 datetime for scheduling (e.g. "2026-04-01T10:00:00Z").
    """
    parsed_schedule = None
    if scheduled_for:
        try:
            parsed_schedule = datetime.fromisoformat(scheduled_for)
        except ValueError:
            return {"error": f"Invalid scheduled_for format: {scheduled_for}"}

    try:
        post_id = await asyncio.to_thread(
            create_draft_post,
            workspace_id=workspace_id,
            owner_id=user_id,
            text=text,
            platforms=platforms,
            hashtags=hashtags,
            goal=goal,
            scheduled_for=parsed_schedule,
        )
        return {"success": True, "postId": post_id}
    except Exception as e:
        logger.error("[MCP create_post] Error: %s", e)
        return {"error": f"Failed to create post: {e}"}


@mcp.tool()
async def update_post_tool(
    workspace_id: str,
    user_id: str,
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
        workspace_id: The workspace ID (for authorization).
        user_id: The user making the update.
        post_id: The post ID to update.
        text: New post text.
        platforms: Updated platform list.
        hashtags: Updated hashtags without # prefix.
        goal: Updated goal.
        status: "draft" or "scheduled".
        scheduled_for: ISO 8601 datetime for scheduling.
    """
    try:
        await asyncio.to_thread(
            update_post,
            post_id=post_id,
            updated_by=user_id,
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
        return {"error": f"Failed to update post: {e}"}


@mcp.tool()
async def delete_post_tool(workspace_id: str, post_id: str) -> dict:
    """Delete a post from the workspace.

    This permanently removes the post. Use with caution.

    Args:
        workspace_id: The workspace ID (for authorization).
        post_id: The post ID to delete.
    """
    try:
        await asyncio.to_thread(delete_post, post_id)
        return {"success": True, "postId": post_id}
    except Exception as e:
        logger.error("[MCP delete_post] Error: %s", e)
        return {"error": f"Failed to delete post: {e}"}


# ---------------------------------------------------------------------------
# Resources (read-only context for LLMs)
# ---------------------------------------------------------------------------


@mcp.resource("workspace://{workspace_id}/brand")
async def brand_resource(workspace_id: str) -> str:
    """Brand strategy and content guidelines for a workspace."""
    result = await asyncio.to_thread(get_workspace_brand_dna, workspace_id)
    if not result:
        return json.dumps({"error": "No brand DNA found."})
    return json.dumps(result, default=str)


@mcp.resource("workspace://{workspace_id}/posts")
async def posts_resource(workspace_id: str) -> str:
    """Recent posts in a workspace."""
    posts = await asyncio.to_thread(get_workspace_posts, workspace_id, limit=25)
    return json.dumps({"posts": posts, "totalCount": len(posts)}, default=str)


@mcp.resource("workspace://{workspace_id}/social-accounts")
async def social_accounts_resource(workspace_id: str) -> str:
    """Connected social media accounts for a workspace."""
    accounts = await asyncio.to_thread(get_workspace_social_accounts, workspace_id)
    return json.dumps({"accounts": accounts, "totalCount": len(accounts)}, default=str)


@mcp.resource("workspace://{workspace_id}/voice-profiles")
async def voice_profiles_resource(workspace_id: str) -> str:
    """Per-platform voice profiles for a workspace."""
    profiles = await asyncio.to_thread(get_workspace_voice_profiles, workspace_id)
    return json.dumps({"profiles": profiles, "totalCount": len(profiles)}, default=str)


@mcp.resource("workspace://{workspace_id}/analytics")
async def analytics_resource(workspace_id: str) -> str:
    """Post statistics and analytics for a workspace."""
    stats = await asyncio.to_thread(get_workspace_post_stats, workspace_id)
    return json.dumps(stats, default=str)
