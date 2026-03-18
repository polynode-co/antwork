"""Fallback plan executor — used when the agent fails to call executeContentPlan."""

from __future__ import annotations

import json
import logging
from datetime import datetime
from typing import Any

from google.cloud import aiplatform
from google.genai import types as genai_types

from app.config import GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION
from app.firestore.brand_dna import get_workspace_brand_dna, _get_string_array_value, _get_string_value
from app.firestore.posts import create_draft_post
from app.firestore.voice_profiles import get_workspace_voice_profiles

logger = logging.getLogger(__name__)


def _build_brand_context(
    workspace_id: str,
    plan_platforms: set[str],
) -> str:
    """Build brand context string for post text generation."""
    brand_dna = get_workspace_brand_dna(workspace_id)
    voice_profiles = get_workspace_voice_profiles(workspace_id)

    identity = (brand_dna or {}).get("brandIdentity") or {}
    guidelines = (brand_dna or {}).get("contentGuidelines") or {}

    brand_name = identity.get("brandName", "")
    audience = ", ".join(_get_string_array_value(guidelines.get("targetAudience")))
    goals = ", ".join(_get_string_array_value(guidelines.get("mainGoals")))

    parts = [
        "=== BRAND STRATEGY ===",
        f"Brand: {brand_name}" if brand_name else "",
        f"Website: {identity.get('website', '')}" if identity.get("website") else "",
        f"Target audience: {audience}" if audience else "",
        f"Main goals: {goals}" if goals else "",
        f"Key messages: {guidelines.get('keyMessages', '')}" if guidelines.get("keyMessages") else "",
        f"Additional guidance: {_get_string_value(guidelines.get('additionalGuidance'))}"
        if _get_string_value(guidelines.get("additionalGuidance"))
        else "",
        f"Include hashtags: {guidelines.get('includeHashtags', 'no')}",
        f"Include emojis: {guidelines.get('includeEmojis', 'no')}",
    ]
    brand_context = "\n".join(p for p in parts if p)

    matched_vp = [vp for vp in (voice_profiles or []) if vp.get("platform") in plan_platforms]
    if matched_vp:
        brand_context += "\n\n=== VOICE & STYLE (from actual posts — takes precedence) ==="
        for vp in matched_vp:
            brand_context += f"\nVoice profile for {vp['platform']} (@{vp.get('accountHandle', '')}): {json.dumps(vp.get('analysis', {}))}"
    else:
        tone = ", ".join(_get_string_array_value(guidelines.get("toneOfVoice")))
        themes = guidelines.get("contentThemes", "")
        if tone or themes:
            brand_context += "\n\n=== VOICE & STYLE (from brand guidelines) ==="
            if tone:
                brand_context += f"\nTone of voice: {tone}"
            if themes:
                brand_context += f"\nContent themes: {themes}"

    if not brand_name and not audience and not goals and not matched_vp:
        brand_context = "=== BRAND STRATEGY ===\nNo specific brand strategy provided. Write general-purpose, engaging social media content."

    return brand_context


async def _generate_post_text(item: dict, brand_context: str) -> str:
    """Generate post text using Vertex AI directly."""
    from google import genai

    client = genai.Client(vertexai=True, project=GOOGLE_CLOUD_PROJECT, location=GOOGLE_CLOUD_LOCATION)

    platform = (item.get("platforms") or ["linkedin"])[0]
    platform_guidelines = {
        "x": "Max 280 characters. Punchy, conversational, hook-first. Hashtags sparingly (1-3).",
        "linkedin": "Professional but human. Hook in first 2 lines. Use line breaks. Strategic hashtags (3-5).",
        "instagram": "Visual-first caption. Engaging opening. Emojis welcome. Hashtags at the end (up to 30).",
        "facebook": "Conversational, community-oriented. Questions drive engagement. Minimal hashtags (0-2).",
        "tiktok": "Ultra-casual, trend-aware. Short and punchy. Hook in first line. Emoji-heavy OK.",
        "threads": "Conversational, opinion-driven. Similar to X but can be longer. Minimal hashtags.",
        "pinterest": "Descriptive, keyword-rich for search. Actionable (how-to, tips). No hashtags needed.",
        "youtube": "Title-optimized, keyword-rich description. Call-to-action for subscribe/like.",
    }
    guidelines = platform_guidelines.get(platform.lower(), "Write engaging, platform-appropriate content.")

    prompt = f"""Write a social media post for {platform}.

{brand_context}

Topic: {item.get('topic', 'General')}
Focus: {item.get('postFocus', item.get('topic', 'General content'))}
Goal: {item.get('goal', 'Engage')}

PLATFORM GUIDELINES for {platform}: {guidelines}

PRIORITY RULES:
- BRAND STRATEGY defines WHAT to communicate — always follow these.
- VOICE & STYLE defines HOW to write — match the user's authentic style if a voice profile exists for {platform}.
- PLATFORM GUIDELINES define the FORMAT — respect character limits, tone, and conventions.

Write ONLY the post text — no titles, labels, explanations. Ready to publish as-is.
IMPORTANT: Do NOT use any markdown formatting. Use plain text only."""

    response = await client.aio.models.generate_content(
        model="gemini-3-flash-preview",
        contents=prompt,
    )
    return (response.text or "").strip()


async def execute_plan_fallback(
    workspace_id: str,
    user_id: str,
    plan_items: list[dict],
) -> dict[str, Any]:
    """Execute a content plan directly, generating text where missing."""
    plan_platforms = {p for item in plan_items for p in (item.get("platforms") or [])}
    brand_context = _build_brand_context(workspace_id, plan_platforms)

    created_posts: list[dict] = []
    errors: list[str] = []

    for item in plan_items:
        text = (item.get("text") or "").strip()

        if not text:
            try:
                text = await _generate_post_text(item, brand_context)
            except Exception as e:
                logger.error('[Fallback] Failed to generate text for "%s": %s', item.get("topic"), e)
                errors.append(f'Failed to generate text for "{item.get("topic", "untitled")}".')
                continue

        if not text:
            errors.append(f'Skipped "{item.get("topic", "untitled")}" — no text generated.')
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
            create_draft_post(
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
            created_posts.append({
                "topic": item.get("topic", "Untitled"),
                "date": item.get("date", ""),
                "platforms": item.get("platforms", []),
            })
        except Exception as e:
            logger.error('[Fallback] Failed to create post for "%s": %s', item.get("topic"), e)
            errors.append(f'Failed to create post for "{item.get("topic", "untitled")}".')

    return {
        "success": len(created_posts) > 0,
        "created": len(created_posts),
        "createdPosts": created_posts,
        "errors": errors,
    }
