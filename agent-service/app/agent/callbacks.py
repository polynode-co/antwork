"""Callback functions for the workspace assistant agent.

Uses a shared CallbackState dataclass that is passed into the agent factory
and mutated by callbacks during execution.
"""

from __future__ import annotations

import base64
import logging
import re
from dataclasses import dataclass, field

from google.adk.agents.callback_context import CallbackContext
from google.adk.models.llm_request import LlmRequest
from google.adk.models.llm_response import LlmResponse
from google.adk.tools.base_tool import BaseTool
from google.adk.tools.tool_context import ToolContext
from google.genai import types as genai_types

from .types import ContentPlan, ContentPlanPost, DraftPreview, ImageData, ImagePreview

logger = logging.getLogger(__name__)


@dataclass
class CallbackState:
    """Mutable shared state for callbacks — one instance per request."""

    pending_drafts: list[DraftPreview] = field(default_factory=list)
    pending_images: list[ImagePreview] = field(default_factory=list)
    pending_plans: list[ContentPlan] = field(default_factory=list)
    last_created_plan: list[dict] | None = None  # For fallback plan execution
    reference_image: ImageData | None = None


def _decode_unicode_surrogates(text: str) -> str:
    """Decode escaped Unicode surrogate pairs that Gemini sometimes outputs as literal strings."""
    text = re.sub(
        r"\\u([dD][89abAB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})",
        lambda m: chr(((int(m.group(1), 16) - 0xD800) * 0x400) + (int(m.group(2), 16) - 0xDC00) + 0x10000),
        text,
    )
    text = re.sub(
        r"\\u([0-9a-fA-F]{4})",
        lambda m: chr(int(m.group(1), 16)),
        text,
    )
    return text


# ---------------------------------------------------------------------------
# Main agent callbacks
# ---------------------------------------------------------------------------


def make_main_before_tool_callback(state: CallbackState):
    """Create the before_tool_callback for the main workspace_assistant agent."""

    async def before_tool_callback(
        tool: BaseTool,
        args: dict,
        tool_context: ToolContext,
    ) -> dict | None:
        if tool.name == "create_draft_post_tool":
            text = _decode_unicode_surrogates((args.get("text") or "").strip())

            # Parse alternative versions
            from .types import DraftVersion
            versions: list[DraftVersion] = []
            for v in args.get("versions") or []:
                if isinstance(v, dict) and v.get("text"):
                    versions.append(DraftVersion(
                        label=v.get("label", ""),
                        text=_decode_unicode_surrogates(v["text"].strip()),
                    ))

            # Platform character limits for validation
            platform_limits = {
                "x": 280, "threads": 500, "pinterest": 500,
                "instagram": 2200, "linkedin": 3000, "tiktok": 4000,
            }
            platforms = args.get("platforms") or []
            limit_warnings: list[str] = []
            for platform in platforms:
                limit = platform_limits.get(platform.lower())
                if limit:
                    # Check primary text
                    if len(text) > limit:
                        limit_warnings.append(
                            f"⚠ Primary text is {len(text)} chars but {platform} limit is {limit}. "
                            f"MUST be shortened by {len(text) - limit} chars."
                        )
                    # Check versions
                    for v in versions:
                        if len(v.text) > limit:
                            limit_warnings.append(
                                f"⚠ Version '{v.label}' is {len(v.text)} chars but {platform} limit is {limit}. "
                                f"MUST be shortened by {len(v.text) - limit} chars."
                            )

            if limit_warnings:
                # Don't show the draft — send back for rewrite
                logger.warning("[Callback] Draft exceeds platform limits: %s", limit_warnings)
                return {
                    "error": True,
                    "message": "CONTENT EXCEEDS PLATFORM CHARACTER LIMITS. You MUST rewrite the text to fit within the limit. "
                    + " ".join(limit_warnings)
                    + " Rewrite ALL versions to be within the character limit, then call createDraftPost again.",
                }

            draft = DraftPreview(
                text=text,
                platforms=args.get("platforms") or [],
                hashtags=args.get("hashtags") or [],
                goal=args.get("goal"),
                action=args.get("action") or "draft",
                scheduledFor=args.get("scheduledFor"),
                versions=versions,
            )
            state.pending_drafts.append(draft)
            return {
                "preview": True,
                "text": text,
                "message": "Draft shown to user for review with version alternatives. They will choose one and either save it or ask for changes.",
            }
        return None

    return before_tool_callback


# ---------------------------------------------------------------------------
# Content planner callbacks
# ---------------------------------------------------------------------------


def make_planner_before_tool_callback(state: CallbackState):
    """Create the before_tool_callback for the content planner sub-agent."""

    async def before_tool_callback(
        tool: BaseTool,
        args: dict,
        tool_context: ToolContext,
    ) -> dict | None:
        if tool.name == "create_content_plan_tool":
            plan_items = []
            raw_plan = args.get("plan") or []
            for item in raw_plan:
                plan_items.append(
                    ContentPlanPost(
                        date=item.get("date", ""),
                        time=item.get("time", ""),
                        topic=item.get("topic", ""),
                        postFocus=item.get("postFocus", ""),
                        goal=item.get("goal", ""),
                        voice=item.get("voice", ""),
                        platforms=item.get("platforms", []),
                    )
                )

            content_plan = ContentPlan(
                days=args.get("days") or 7,
                startDate=args.get("startDate") or "",
                theme=args.get("theme"),
                platforms=args.get("platforms") or [],
                plan=plan_items,
            )
            state.pending_plans.append(content_plan)

            # Store raw plan for fallback execution
            state.last_created_plan = raw_plan

            return {
                "preview": True,
                "message": "Content plan shown to user for review. Wait for their approval before calling executeContentPlan.",
            }
        return None

    return before_tool_callback


# ---------------------------------------------------------------------------
# Image generation callbacks
# ---------------------------------------------------------------------------


def make_image_before_model_callback(state: CallbackState):
    """Create the before_model_callback that injects a reference image."""

    async def before_model_callback(
        callback_context: CallbackContext,
        llm_request: LlmRequest,
    ) -> LlmResponse | None:
        if state.reference_image and llm_request.contents:
            # Find the last user message and prepend the reference image
            for i in range(len(llm_request.contents) - 1, -1, -1):
                if llm_request.contents[i].role == "user":
                    image_part = genai_types.Part(
                        inline_data=genai_types.Blob(
                            data=state.reference_image.base64,
                            mime_type=state.reference_image.mimeType,
                        )
                    )
                    text_part = genai_types.Part(
                        text="Reference image from the previous conversation — modify it based on the request:"
                    )
                    llm_request.contents[i].parts = [image_part, text_part] + list(llm_request.contents[i].parts or [])
                    logger.info("[Image Agent] Injected reference image into model request")
                    break
        return None

    return before_model_callback


def make_image_after_model_callback(state: CallbackState):
    """Create the after_model_callback that captures generated images."""

    async def after_model_callback(
        callback_context: CallbackContext,
        llm_response: LlmResponse,
    ) -> LlmResponse | None:
        try:
            # Check for error responses
            if hasattr(llm_response, "error_code") and llm_response.error_code:
                error_msg = str(getattr(llm_response, "error_message", "") or llm_response.error_code).lower()
                logger.error("[Image Agent] Image generation failed: %s", error_msg)

                is_rate_limited = any(
                    kw in error_msg
                    for kw in ("429", "resource exhausted", "rate limit", "quota", "too many requests")
                )
                user_message = (
                    "The image generation service is temporarily busy. Please try again in a moment."
                    if is_rate_limited
                    else "I wasn't able to generate the image. Please try again with a different description."
                )
                return LlmResponse(
                    content=genai_types.Content(
                        role="model",
                        parts=[genai_types.Part(text=user_message)],
                    )
                )

            # Extract images from candidates
            found = False
            candidates = getattr(llm_response, "candidates", None) or []
            for candidate in candidates:
                content = getattr(candidate, "content", None)
                if not content:
                    continue
                for part in content.parts or []:
                    inline_data = getattr(part, "inline_data", None)
                    if inline_data and inline_data.data:
                        mime_type = inline_data.mime_type or "image/png"
                        if mime_type.startswith("image/"):
                            data = inline_data.data
                            if isinstance(data, bytes):
                                data = base64.b64encode(data).decode("utf-8")
                            logger.info(
                                "[Image Agent] Captured image, mimeType: %s, data length: %d",
                                mime_type,
                                len(data),
                            )
                            state.pending_images.append(ImagePreview(base64Data=data, mimeType=mime_type))
                            found = True

            # Also check content.parts directly (ADK may normalize)
            if not found and hasattr(llm_response, "content") and llm_response.content:
                for part in llm_response.content.parts or []:
                    inline_data = getattr(part, "inline_data", None)
                    if inline_data and inline_data.data:
                        mime_type = inline_data.mime_type or "image/png"
                        if mime_type.startswith("image/"):
                            data = inline_data.data
                            if isinstance(data, bytes):
                                data = base64.b64encode(data).decode("utf-8")
                            state.pending_images.append(ImagePreview(base64Data=data, mimeType=mime_type))
                            found = True

            if found:
                latest = state.pending_images[-1]
                state.reference_image = ImageData(base64=latest.base64Data, mimeType=latest.mimeType)
            else:
                logger.warning("[Image Agent] No image found in model response")

        except Exception as e:
            logger.error("[Image Agent] Error extracting image: %s", e)

        return None

    return after_model_callback
