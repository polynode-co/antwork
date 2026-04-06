"""AI content generation for MCP tools using Vertex AI."""

from __future__ import annotations

import json
import logging
from typing import Any

from google import genai
from google.genai import types

from app.config import GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION, TEXT_MODEL

logger = logging.getLogger(__name__)

# Platform-specific character limits and context
PLATFORM_LIMITS = {
    "linkedin": {"maxChars": 3000, "style": "professional, thought-leadership tone"},
    "x": {"maxChars": 280, "style": "concise, punchy, conversational"},
    "facebook": {"maxChars": 63206, "style": "conversational, community-oriented"},
    "instagram": {"maxChars": 2200, "style": "visual-first, casual, hashtag-friendly"},
    "threads": {"maxChars": 500, "style": "conversational, brief, authentic"},
    "youtube": {"maxChars": 5000, "style": "community post, engaging, subscriber-focused"},
    "tiktok": {"maxChars": 4000, "style": "trendy, casual, gen-z friendly"},
    "pinterest": {"maxChars": 500, "style": "descriptive, keyword-rich, aspirational"},
}


def _build_brand_context(brand: dict, voice_profiles: list[dict], platforms: list[str] | None) -> str:
    """Build a brand context block from brand DNA and voice profiles."""
    parts = []

    identity = brand.get("brandIdentity", {})
    guidelines = brand.get("contentGuidelines", {})

    if identity.get("brandName"):
        parts.append(f"Brand: {identity['brandName']}")
    if guidelines.get("toneOfVoice"):
        parts.append(f"Tone of voice: {', '.join(guidelines['toneOfVoice'])}")
    if guidelines.get("targetAudience"):
        parts.append(f"Target audience: {', '.join(guidelines['targetAudience'])}")
    if guidelines.get("mainGoals"):
        parts.append(f"Content goals: {', '.join(guidelines['mainGoals'])}")
    if guidelines.get("additionalGuidance"):
        parts.append(f"Additional guidance: {guidelines['additionalGuidance']}")

    # Add relevant voice profiles
    if voice_profiles and platforms:
        for profile in voice_profiles:
            if profile.get("platform") in platforms:
                analysis = profile.get("analysis", {})
                if isinstance(analysis, dict):
                    style = analysis.get("writingStyle") or analysis.get("style") or ""
                    if style:
                        parts.append(f"Voice profile ({profile['platform']}): {style}")

    return "\n".join(parts) if parts else "No brand context available."


def generate_post_content(
    *,
    topic: str,
    platforms: list[str],
    brand: dict,
    voice_profiles: list[dict],
    goal: str | None = None,
    language: str | None = None,
    num_variants: int = 1,
) -> list[dict[str, Any]]:
    """Generate post content using Vertex AI.

    Returns a list of variants, each with 'text', 'hashtags', and 'platform'.
    """
    brand_context = _build_brand_context(brand, voice_profiles, platforms)

    platform_instructions = []
    for p in platforms:
        limits = PLATFORM_LIMITS.get(p, {"maxChars": 2000, "style": "general"})
        platform_instructions.append(
            f"- {p}: max {limits['maxChars']} chars, {limits['style']}"
        )

    lang_instruction = ""
    if language:
        lang_instruction = f"\nWrite the content in {language}."

    goal_instruction = ""
    if goal:
        goal_instruction = f"\nPost goal: {goal}."

    prompt = f"""You are a social media content creator. Generate a post about the given topic
that matches the brand voice and guidelines below.

BRAND CONTEXT:
{brand_context}

PLATFORM REQUIREMENTS:
{chr(10).join(platform_instructions)}

TOPIC: {topic}
{goal_instruction}
{lang_instruction}

Generate {num_variants} variant(s). For each variant, create platform-specific text
that respects character limits and platform style.

Respond with a JSON array. Each element should have:
- "text": the post text (do NOT include hashtags in the text)
- "hashtags": array of relevant hashtags without the # prefix (3-8 tags)
- "platforms": the platforms this text is optimized for

IMPORTANT: Write in the brand's voice as described above. Sound like the brand, not like an AI.
Only return valid JSON, no markdown fences."""

    try:
        client = genai.Client(
            vertexai=True,
            project=GOOGLE_CLOUD_PROJECT,
            location=GOOGLE_CLOUD_LOCATION,
        )
        response = client.models.generate_content(
            model=TEXT_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.8,
                max_output_tokens=2048,
            ),
        )

        raw = response.text.strip()
        # Strip markdown fences if present
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[1] if "\n" in raw else raw[3:]
        if raw.endswith("```"):
            raw = raw[:-3]
        raw = raw.strip()

        variants = json.loads(raw)
        if isinstance(variants, dict):
            variants = [variants]

        return variants

    except Exception:
        logger.exception("Failed to generate post content")
        return []


def generate_campaign_posts(
    *,
    topic: str,
    num_posts: int,
    platforms: list[str],
    brand: dict,
    voice_profiles: list[dict],
    goal: str | None = None,
    language: str | None = None,
) -> list[dict[str, Any]]:
    """Generate a multi-post campaign plan using Vertex AI.

    Returns a list of post drafts with 'text', 'hashtags', 'platforms', and 'dayOffset'.
    """
    brand_context = _build_brand_context(brand, voice_profiles, platforms)

    platform_list = ", ".join(platforms) if platforms else "all connected platforms"

    lang_instruction = ""
    if language:
        lang_instruction = f"\nWrite all content in {language}."

    goal_instruction = ""
    if goal:
        goal_instruction = f"\nCampaign goal: {goal}."

    prompt = f"""You are a social media strategist. Create a {num_posts}-post content campaign
about the given topic that matches the brand voice and guidelines.

BRAND CONTEXT:
{brand_context}

TARGET PLATFORMS: {platform_list}
TOPIC/THEME: {topic}
{goal_instruction}
{lang_instruction}

Create {num_posts} unique posts that form a coherent campaign. Each post should have a
different angle on the topic (e.g., announcement, behind-the-scenes, tips, testimonial, CTA).

Respond with a JSON array. Each element should have:
- "text": the post text (do NOT include hashtags in the text)
- "hashtags": array of relevant hashtags without # prefix (3-8 tags)
- "platforms": array of platforms this post targets
- "dayOffset": day number relative to campaign start (0, 1, 2, ...)
- "angle": brief description of this post's angle (e.g., "announcement", "how-to tip")

IMPORTANT: Write in the brand's voice. Sound human, not like an AI.
Only return valid JSON, no markdown fences."""

    try:
        client = genai.Client(
            vertexai=True,
            project=GOOGLE_CLOUD_PROJECT,
            location=GOOGLE_CLOUD_LOCATION,
        )
        response = client.models.generate_content(
            model=TEXT_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.8,
                max_output_tokens=4096,
            ),
        )

        raw = response.text.strip()
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[1] if "\n" in raw else raw[3:]
        if raw.endswith("```"):
            raw = raw[:-3]
        raw = raw.strip()

        posts = json.loads(raw)
        if isinstance(posts, dict):
            posts = [posts]

        return posts

    except Exception:
        logger.exception("Failed to generate campaign")
        return []
