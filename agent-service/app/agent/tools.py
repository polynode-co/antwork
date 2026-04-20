"""Tool functions for the workspace assistant agent.

All tools read workspace_id/user_id from ToolContext.state
instead of closures (Python ADK pattern).

Tools are async to avoid blocking the event loop with synchronous
Firestore I/O — sync calls are offloaded via asyncio.to_thread().
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

from google.adk.tools import ToolContext

from app.firestore.brand_dna import get_workspace_brand_dna
from app.firestore.posts import (
    create_draft_post,
    get_workspace_posts,
    update_post,
)
from app.firestore.social_accounts import get_workspace_social_accounts
from app.firestore.voice_profiles import get_workspace_voice_profiles
from app.firestore.workspace import get_workspace_post_stats, get_workspace_settings
from app.mcp import nextjs_client

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Read-only tools
# ---------------------------------------------------------------------------


async def get_brand_dna(tool_context: ToolContext) -> dict:
    """Retrieves the brand strategy for this workspace — brand identity (name, website, colors, logo) and strategic content guidelines (target audience, goals, key messages). This defines WHAT to communicate. For HOW to write (tone, style, mannerisms), prefer voice profiles from getVoiceProfiles when available."""
    workspace_id = tool_context.state["workspace_id"]
    try:
        result = await asyncio.to_thread(get_workspace_brand_dna, workspace_id)
        if not result:
            return {"error": "No brand DNA found for this workspace."}
        return result
    except Exception as e:
        logger.error("[getBrandDNA] Error: %s", e)
        return {"error": "Failed to retrieve brand DNA. Please try again."}


async def get_posts(tool_context: ToolContext) -> dict:
    """Retrieves recent posts from this workspace. Returns up to 50 posts with their content, platforms, status, scheduled date, and performance metrics (likes, comments, shares, impressions) for published posts."""
    workspace_id = tool_context.state["workspace_id"]
    try:
        posts = await asyncio.to_thread(get_workspace_posts, workspace_id, limit=50)
        if not posts:
            return {"posts": [], "message": "No posts found in this workspace."}
        return {"posts": posts, "totalCount": len(posts)}
    except Exception as e:
        logger.error("[getPosts] Error: %s", e)
        return {"error": "Failed to retrieve posts. Please try again."}


async def get_social_accounts(tool_context: ToolContext) -> dict:
    """Retrieves the active social media accounts connected to this workspace, including platform, account name, handle, type, and connection health status."""
    workspace_id = tool_context.state["workspace_id"]
    try:
        accounts = await asyncio.to_thread(get_workspace_social_accounts, workspace_id)
        if not accounts:
            return {"accounts": [], "message": "No social accounts connected."}
        return {"accounts": accounts, "totalCount": len(accounts)}
    except Exception as e:
        logger.error("[getSocialAccounts] Error: %s", e)
        return {"error": "Failed to retrieve social accounts. Please try again."}


async def get_post_stats(tool_context: ToolContext) -> dict:
    """Retrieves aggregated post statistics for this workspace: total count, breakdown by status (draft/scheduled/published/failed), and breakdown by platform."""
    workspace_id = tool_context.state["workspace_id"]
    try:
        return await asyncio.to_thread(get_workspace_post_stats, workspace_id)
    except Exception as e:
        logger.error("[getPostStats] Error: %s", e)
        return {"error": "Failed to retrieve post statistics. Please try again."}


async def get_workspace_settings_tool(tool_context: ToolContext) -> dict:
    """Retrieves workspace settings including name, default posting schedule (timezone and preferred times), enabled social platforms, and selected social account IDs."""
    workspace_id = tool_context.state["workspace_id"]
    try:
        return await asyncio.to_thread(get_workspace_settings, workspace_id)
    except Exception as e:
        logger.error("[getWorkspaceSettings] Error: %s", e)
        return {"error": "Failed to retrieve workspace settings. Please try again."}


async def get_voice_profiles(tool_context: ToolContext) -> dict:
    """Retrieves per-platform voice profiles derived from the user's actual historical posts. Returns writing style, tone, emoji usage, hashtag patterns, content themes, and unique mannerisms per platform. This defines HOW to write and takes precedence over brand DNA tone/themes for platform-specific content. Use alongside getBrandDNA (which provides strategic WHAT: audience, goals, key messages)."""
    workspace_id = tool_context.state["workspace_id"]
    try:
        profiles = await asyncio.to_thread(get_workspace_voice_profiles, workspace_id)
        if not profiles:
            return {
                "profiles": [],
                "message": "No voice profiles available yet. Posts will be created using brand DNA guidelines.",
            }
        return {"profiles": profiles}
    except Exception as e:
        logger.error("[getVoiceProfiles] Error: %s", e)
        return {"error": "Failed to retrieve voice profiles. Please try again."}


# ---------------------------------------------------------------------------
# Write tools (createDraftPost is a no-op — intercepted by beforeToolCallback)
# ---------------------------------------------------------------------------


async def create_draft_post_tool(
    text: str,
    platforms: list[str] | None,
    hashtags: list[str] | None,
    goal: str | None,
    action: str | None,
    scheduledFor: str | None,  # noqa: N803
    versions: list[dict] | None,
    tool_context: ToolContext,
) -> dict:
    """Creates a draft post in the workspace. Use this when the user asks you to write, create, draft, schedule, or publish a post. The post is shown as a preview card so the user can review before saving. ALWAYS provide 2-3 alternative versions with different styles so the user can choose their preferred one.

    Args:
        text: The primary post text content (required).
        platforms: Target platforms e.g. ["linkedin","x"].
        hashtags: Hashtags without # prefix.
        goal: Post goal e.g. "Educate", "Entertain", "Promote".
        action: One of "draft", "schedule", or "publish_now". Defaults to "draft".
        scheduledFor: ISO date string, required when action is "schedule".
        versions: Array of 2-3 alternative versions, each with "label" (style name like "Concise", "Storytelling", "Bold") and "text" (the full post text). The primary text should also be included as the first version.
    """
    # No-op — intercepted by before_tool_callback in callbacks.py
    return {
        "preview": True,
        "text": text,
        "message": "Draft shown to user for review. They will either save it or ask for changes.",
    }


async def update_post_tool(
    postId: str,  # noqa: N803
    text: str | None,
    platforms: list[str] | None,
    hashtags: list[str] | None,
    goal: str | None,
    status: str | None,
    scheduledFor: str | None,  # noqa: N803
    tool_context: ToolContext,
) -> dict:
    """Updates an existing post in the workspace. Use this when the user asks to edit, modify, or update a specific post. You must know the post ID (get it from getPosts first).

    Args:
        postId: The post ID to update (required).
        text: New post text.
        platforms: Updated platform list.
        hashtags: Updated hashtags without # prefix.
        goal: Updated goal string.
        status: "draft" or "scheduled".
        scheduledFor: ISO date string for scheduling.
    """
    user_id = tool_context.state["user_id"]
    workspace_id = tool_context.state["workspace_id"]
    if not postId or not postId.strip():
        return {"error": "Post ID is required."}
    post_id_clean = postId.strip()

    try:
        # Write all field updates EXCEPT scheduled_for. When the schedule
        # changes we delegate to the Next.js schedule-post endpoint so it can
        # cancel/recreate Cloud Tasks atomically with the Firestore write.
        # Writing scheduledFor directly here would desync Firestore from the
        # queue and cause the post to fire at the OLD scheduled time.
        await asyncio.to_thread(
            update_post,
            post_id=post_id_clean,
            updated_by=user_id,
            text=text,
            platforms=platforms,
            hashtags=hashtags,
            goal=goal,
            status=status if scheduledFor is None else None,
            scheduled_for=None,
        )

        if scheduledFor is not None:
            try:
                await asyncio.to_thread(
                    nextjs_client.schedule_post, workspace_id, post_id_clean, scheduledFor
                )
            except Exception as task_err:
                logger.error("[updatePost] Reschedule failed: %s", task_err)
                return {
                    "error": (
                        "Failed to reschedule post — Cloud Tasks update failed. "
                        "Other fields may have been updated."
                    )
                }

        updated_fields = [
            k for k, v in {"text": text, "platforms": platforms, "hashtags": hashtags, "goal": goal, "status": status, "scheduledFor": scheduledFor}.items() if v is not None
        ]
        return {"success": True, "postId": postId, "updatedFields": updated_fields}
    except Exception as e:
        logger.error("[updatePost] Error: %s", e)
        return {"error": f"Failed to update post: {e}"}


async def delete_post_tool(postId: str, tool_context: ToolContext) -> dict:  # noqa: N803
    """Deletes a post from the workspace. Use this ONLY when the user explicitly asks to delete a specific post. You must know the post ID (get it from getPosts first). Always confirm with the user before deleting.

    Args:
        postId: The post ID to delete (required).
    """
    if not postId or not postId.strip():
        return {"error": "Post ID is required."}
    workspace_id = tool_context.state["workspace_id"]

    try:
        # Route through the Next.js delete-post endpoint so any pending
        # Cloud Tasks for this post are cancelled before the Firestore doc
        # is removed. Deleting Firestore directly would leave orphan tasks
        # in the queue that fire publish requests for a non-existent post.
        await asyncio.to_thread(nextjs_client.delete_post, workspace_id, postId.strip())
        return {"success": True, "postId": postId, "message": "Post deleted successfully."}
    except Exception as e:
        logger.error("[deletePost] Error: %s", e)
        return {"error": f"Failed to delete post: {e}"}


# ---------------------------------------------------------------------------
# Content plan tools (createContentPlan is a no-op — intercepted by callback)
# ---------------------------------------------------------------------------


async def create_content_plan_tool(
    days: int,
    startDate: str,  # noqa: N803
    platforms: list[str],
    plan: list[dict],
    theme: str | None,
    tool_context: ToolContext,
) -> dict:
    """Creates a content plan for multiple days. Use this when the user asks to plan content, create a content calendar, or plan a week/month of posts.

    Args:
        days: Number of days to plan.
        startDate: ISO date string for the plan start.
        platforms: Array of platform names.
        plan: Array of plan items, each with: date, time, topic, postFocus, goal, voice, platforms.
        theme: Optional overall theme for the plan.
    """
    # No-op — intercepted by before_tool_callback in callbacks.py
    return {
        "preview": True,
        "message": "Content plan shown to user for review. Wait for their approval before executing.",
    }


async def execute_content_plan_tool(
    plan: list[dict],
    tool_context: ToolContext,
) -> dict:
    """Executes an approved content plan by creating draft posts for each plan item. Use this ONLY after the user has approved the plan from createContentPlan.

    Args:
        plan: Array of plan items, each with: date, time, topic, postFocus, goal, voice, platforms, text (the full post text).
    """
    workspace_id = tool_context.state["workspace_id"]
    user_id = tool_context.state["user_id"]

    if not plan:
        return {"error": "Plan array is empty. Nothing to execute."}

    post_ids: list[str] = []
    errors: list[str] = []
    created_posts: list[dict[str, Any]] = []

    for item in plan:
        text = (item.get("text") or "").strip()
        if not text:
            errors.append(f'Skipped item "{item.get("topic", "untitled")}" — no text provided.')
            continue

        scheduled_for = None
        if item.get("date"):
            try:
                d = datetime.fromisoformat(item["date"])
                if item.get("time"):
                    parts = item["time"].split(":")
                    d = d.replace(hour=int(parts[0]), minute=int(parts[1]) if len(parts) > 1 else 0)
                scheduled_for = d
            except (ValueError, IndexError):
                pass

        try:
            post_id = await asyncio.to_thread(
                create_draft_post,
                workspace_id=workspace_id,
                owner_id=user_id,
                text=text,
                platforms=item.get("platforms"),
                goal=item.get("goal"),
                voice=item.get("voice"),
                post_focus=item.get("postFocus"),
                topic_title=item.get("topic"),
                scheduled_for=scheduled_for,
            )
            post_ids.append(post_id)
            created_posts.append({
                "topic": item.get("topic", "Untitled"),
                "date": item.get("date", ""),
                "platforms": item.get("platforms", []),
            })
        except Exception as e:
            logger.error('[executeContentPlan] Failed to create post for "%s": %s', item.get("topic"), e)
            errors.append(f'Failed to create post for "{item.get("topic", "untitled")}".')

    result: dict[str, Any] = {
        "success": True,
        "created": len(post_ids),
        "postIds": post_ids,
        "createdPosts": created_posts,
    }
    if errors:
        result["errors"] = errors
    return result
