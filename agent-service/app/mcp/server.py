"""MCP server exposing Antwork workspace tools and resources.

Runs as a Streamable HTTP transport mounted on the FastAPI app at /mcp.
Authenticates via X-API-Key header. API key is user-scoped — a single key
grants access to all workspaces the user belongs to.

If the user has one workspace, it's auto-selected. If multiple, the agent
should call list_workspaces first and pass workspace_id to other tools.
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
    attach_media_to_post,
    create_draft_post,
    delete_post,
    get_post_by_id,
    get_published_posts_with_metrics,
    get_workspace_media,
    get_workspace_posts,
    update_post,
)
from app.firestore.social_accounts import get_workspace_social_accounts
from app.firestore.voice_profiles import get_workspace_voice_profiles
from app.firestore.workspace import get_workspace_post_stats, get_workspace_settings
from app.mcp.context import get_user_id, get_user_workspaces, resolve_workspace_id
from app.mcp import nextjs_client

logger = logging.getLogger(__name__)

VALID_PLATFORMS = {"linkedin", "x", "facebook", "instagram", "threads", "youtube", "tiktok", "pinterest"}
VALID_STATUSES = {"draft", "scheduled"}

NO_WORKSPACE_MSG = (
    "You have multiple workspaces. Call list_workspaces to see them, "
    "then pass the workspace name or ID to this tool."
)


async def _resolve_wid(workspace_id: str | None) -> str | dict:
    """Resolve workspace ID. Returns the ID string or an error dict."""
    wid = await resolve_workspace_id(workspace_id)
    if not wid:
        if workspace_id:
            return {"error": "Workspace not found or access denied."}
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
        "analytics for a workspace.\n\n"
        "Workspace selection:\n"
        "- If the user has one workspace, it is auto-selected.\n"
        "- If they have multiple, call list_workspaces and ask which one to use.\n"
        "- Once the user picks a workspace, remember it for the rest of the conversation "
        "and pass it to all subsequent tool calls. Don't ask again unless they say "
        "'switch workspace' or mention a different workspace by name.\n"
        "- The workspace_id parameter accepts both workspace IDs and names.\n\n"
        "Post workflow (IMPORTANT):\n"
        "- create_post only creates a DRAFT. It does NOT publish or schedule.\n"
        "- To schedule: call create_post first, then call schedule_post with the returned postId.\n"
        "- To publish now: call create_post first, then call publish_post with the returned postId.\n"
        "- Always complete both steps when the user asks to schedule or publish a post."
    ),
    stateless_http=True,
    json_response=True,
    transport_security={"enable_dns_rebinding_protection": False},
)


# ---------------------------------------------------------------------------
# Workspace discovery
# ---------------------------------------------------------------------------


@mcp.tool()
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


@mcp.tool()
async def list_workspaces() -> dict:
    """List all workspaces the authenticated user belongs to.

    Call this first if you need to know which workspaces are available.
    If the user has only one workspace, other tools auto-select it.
    """
    workspaces = await get_user_workspaces()
    return {"workspaces": workspaces, "totalCount": len(workspaces)}


# ---------------------------------------------------------------------------
# Read-only tools
# ---------------------------------------------------------------------------


@mcp.tool()
async def get_workspace_context(workspace_id: str | None = None) -> dict:
    """Get an overview of a workspace.

    Returns workspace name, brand identity, connected platforms, voice profiles
    summary, and post stats. Call this to understand the workspace before acting.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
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


@mcp.tool()
async def get_brand_dna(workspace_id: str | None = None) -> dict:
    """Retrieve the brand strategy for a workspace.

    Returns brand identity (name, website, colors, logo) and content guidelines
    (target audience, goals, tone of voice, key messages).

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    result = await asyncio.to_thread(get_workspace_brand_dna, wid)
    if not result:
        return {"error": "No brand DNA found for this workspace."}
    return result


@mcp.tool()
async def list_posts(
    workspace_id: str | None = None,
    status: str | None = None,
    limit: int = 50,
) -> dict:
    """Retrieve recent posts from a workspace.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        status: Filter by status: "draft", "scheduled", "published", or "failed".
        limit: Max posts to return (default 50, max 50).
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped_limit = min(max(1, limit), 50)
    posts = await asyncio.to_thread(get_workspace_posts, wid, limit=clamped_limit, status=status)
    return {"posts": posts, "totalCount": len(posts)}


@mcp.tool()
async def list_social_accounts(workspace_id: str | None = None) -> dict:
    """Retrieve active social media accounts connected to a workspace.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    accounts = await asyncio.to_thread(get_workspace_social_accounts, wid)
    return {"accounts": accounts, "totalCount": len(accounts)}


@mcp.tool()
async def get_post_stats(workspace_id: str | None = None) -> dict:
    """Retrieve aggregated post statistics for a workspace.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    return await asyncio.to_thread(get_workspace_post_stats, wid)


@mcp.tool()
async def get_workspace_settings_tool(workspace_id: str | None = None) -> dict:
    """Retrieve workspace settings.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    return await asyncio.to_thread(get_workspace_settings, wid)


@mcp.tool()
async def get_voice_profiles(workspace_id: str | None = None) -> dict:
    """Retrieve per-platform voice profiles derived from historical posts.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    profiles = await asyncio.to_thread(get_workspace_voice_profiles, wid)
    return {"profiles": profiles, "totalCount": len(profiles)}


@mcp.tool()
async def get_performance(workspace_id: str | None = None, limit: int = 30) -> dict:
    """Get engagement performance data for published posts.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        limit: Max posts to return (default 30, max 50).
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


@mcp.tool()
async def get_post(post_id: str) -> dict:
    """Get a single post by ID.

    Args:
        post_id: The post ID.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    # Verify user has access to the post's workspace
    wid = await resolve_workspace_id(post.get("workspaceId"))
    if not wid:
        return {"error": "Post not found."}
    return post


@mcp.tool()
async def get_optimal_posting_times(workspace_id: str | None = None) -> dict:
    """Get the workspace's configured posting schedule and connected platforms.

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


@mcp.tool()
async def create_post(
    text: str,
    workspace_id: str | None = None,
    platforms: list[str] | None = None,
    hashtags: list[str] | None = None,
    goal: str | None = None,
    scheduled_for: str | None = None,
) -> dict:
    """Create a draft post in a workspace. The post is saved as a DRAFT only. To actually schedule or publish it, you MUST call schedule_post or publish_post with the returned postId as a second step.

    Args:
        text: The post text content.
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        platforms: Target platforms, e.g. ["linkedin", "x", "facebook"].
        hashtags: Hashtags without the # prefix.
        goal: Post goal, e.g. "Educate", "Engage", "Promote", "Entertain".
        scheduled_for: ISO 8601 datetime to pre-fill the scheduled date on the draft. Does NOT actually schedule the post — you must call schedule_post separately.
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

    Args:
        post_id: The post ID to update.
        text: New post text.
        platforms: Updated platform list.
        hashtags: Updated hashtags without # prefix.
        goal: Updated goal.
        status: "draft" or "scheduled".
        scheduled_for: ISO 8601 datetime for scheduling.
    """
    # Resolve workspace from the post itself
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    wid = await resolve_workspace_id(post.get("workspaceId"))
    if not wid:
        return {"error": "Post not found."}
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
            k for k, v in {
                "text": text, "platforms": platforms, "hashtags": hashtags,
                "goal": goal, "status": status, "scheduled_for": scheduled_for,
            }.items() if v is not None
        ]
        return {"success": True, "postId": post_id, "updatedFields": updated_fields}
    except Exception as e:
        logger.error("[MCP update_post] Error: %s", e)
        return {"error": "Failed to update post. Please try again."}


@mcp.tool()
async def delete_post_tool(post_id: str) -> dict:
    """Delete a post from the workspace.

    Args:
        post_id: The post ID to delete.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    wid = await resolve_workspace_id(post.get("workspaceId"))
    if not wid:
        return {"error": "Post not found."}
    try:
        await asyncio.to_thread(delete_post, post_id)
        return {"success": True, "postId": post_id}
    except Exception as e:
        logger.error("[MCP delete_post] Error: %s", e)
        return {"error": "Failed to delete post. Please try again."}


@mcp.tool()
async def publish_post(post_id: str) -> dict:
    """Publish a draft post immediately to all its configured platforms. Call this after create_post to publish right away instead of scheduling for later.

    Args:
        post_id: The post ID returned by create_post.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    wid = await resolve_workspace_id(post.get("workspaceId"))
    if not wid:
        return {"error": "Post not found."}
    try:
        return await asyncio.to_thread(nextjs_client.publish_post, wid, post_id)
    except Exception as e:
        logger.error("[MCP publish_post] Error: %s", e)
        return {"error": "Failed to publish post. Please try again."}


@mcp.tool()
async def schedule_post(post_id: str, scheduled_for: str) -> dict:
    """Schedule a draft post for automatic publishing at a specific time. Call this after create_post to actually schedule the post. The post must exist and have platforms assigned.

    Args:
        post_id: The post ID returned by create_post.
        scheduled_for: ISO 8601 datetime (e.g. "2026-04-01T10:00:00Z"). Must be in the future.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    wid = await resolve_workspace_id(post.get("workspaceId"))
    if not wid:
        return {"error": "Post not found."}
    try:
        return await asyncio.to_thread(nextjs_client.schedule_post, wid, post_id, scheduled_for)
    except Exception as e:
        logger.error("[MCP schedule_post] Error: %s", e)
        return {"error": "Failed to schedule post. Please try again."}


@mcp.tool()
async def retry_failed_post(post_id: str) -> dict:
    """Retry a post that failed to publish.

    Args:
        post_id: The failed post ID to retry.
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    wid = await resolve_workspace_id(post.get("workspaceId"))
    if not wid:
        return {"error": "Post not found."}
    try:
        return await asyncio.to_thread(nextjs_client.retry_post, wid, post_id)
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

    Args:
        post_id: The source post ID to duplicate.
        platforms: Override platforms for the new post.
        text: Override text for the new post.
    """
    source = await asyncio.to_thread(get_post_by_id, post_id)
    if not source:
        return {"error": "Source post not found."}
    wid = await resolve_workspace_id(source.get("workspaceId"))
    if not wid:
        return {"error": "Post not found."}
    try:
        new_id = await asyncio.to_thread(
            create_draft_post,
            workspace_id=wid,
            owner_id=get_user_id(),
            text=text or source.get("text", ""),
            platforms=platforms or source.get("platforms", []),
            hashtags=source.get("hashtags"),
            goal=source.get("goal"),
        )
        return {"success": True, "postId": new_id, "duplicatedFrom": post_id}
    except Exception as e:
        logger.error("[MCP duplicate_post] Error: %s", e)
        return {"error": "Failed to duplicate post. Please try again."}


# ---------------------------------------------------------------------------
# Media tools
# ---------------------------------------------------------------------------


@mcp.tool()
async def list_media(
    workspace_id: str | None = None,
    media_type: str | None = None,
    limit: int = 30,
) -> dict:
    """List media files in the workspace media library.

    Returns uploaded images and videos with URLs that can be attached to posts.
    Use this to find existing media before creating posts for visual platforms
    like Instagram, TikTok, or Pinterest.

    Args:
        workspace_id: Workspace ID or name. Optional if user has only one workspace.
        media_type: Filter by type: "image", "video", "pdf", or None for all.
        limit: Max items to return (default 30, max 50).
    """
    wid = await _resolve_wid(workspace_id)
    if isinstance(wid, dict):
        return wid
    clamped = min(max(1, limit), 50)
    items = await asyncio.to_thread(
        get_workspace_media, wid, media_type=media_type, limit=clamped
    )
    return {"media": items, "totalCount": len(items)}


@mcp.tool()
async def attach_media(post_id: str, media_urls: list[str]) -> dict:
    """Attach media (images or videos) to an existing post.

    Sets the media URLs on the post. Use URLs from list_media or any
    Firebase Storage URL from the workspace. This replaces any existing
    media on the post.

    Required for publishing to visual platforms like Instagram, TikTok,
    and Pinterest which require at least one media file.

    Args:
        post_id: The post ID to attach media to.
        media_urls: List of media URLs (from list_media or Firebase Storage).
    """
    post = await asyncio.to_thread(get_post_by_id, post_id)
    if not post:
        return {"error": "Post not found."}
    wid = await resolve_workspace_id(post.get("workspaceId"))
    if not wid:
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
        return {"error": "Failed to attach media. Please try again."}
