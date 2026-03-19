"""Voice profile Cloud Tasks handler.

Ported from: src/app/api/tasks/workspace/[workspaceId]/voice-profile/route.ts

Key architecture: token refresh & platform API calls stay in Next.js.
Python only handles AI analysis. Posts are fetched via an internal Next.js endpoint.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import httpx
from fastapi.responses import JSONResponse
from google.cloud.firestore import SERVER_TIMESTAMP

from app.config import GOOGLE_CLOUD_PROJECT, NEXTJS_INTERNAL_URL, TEXT_MODEL
from app.firestore.client import get_db
from app.firestore.social_accounts import (
    get_social_account,
    safe_update_social_account,
)
from app.tasks.router import VoiceProfilePayload
from app.tasks.utils import parse_json_from_llm
from app.tasks.voice_synthesis import synthesize_brand_from_voice_profiles

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Fetch posts via Next.js internal endpoint
# ---------------------------------------------------------------------------

def _get_oidc_token(audience: str) -> str:
    """Obtain an OIDC identity token for the given audience using the SA's credentials."""
    import google.auth.transport.requests
    import google.oauth2.id_token

    request = google.auth.transport.requests.Request()
    return google.oauth2.id_token.fetch_id_token(request, audience)


_LOCAL_DEV = NEXTJS_INTERNAL_URL.startswith("http://localhost")


def _fetch_posts_from_nextjs(
    workspace_id: str,
    social_account_id: str,
    platform: str,
    max_posts: int,
) -> list[dict[str, Any]]:
    """Call Next.js internal endpoint to fetch posts (handles token refresh).

    Auth: OIDC identity token in production; skipped in local dev.
    """
    url = f"{NEXTJS_INTERNAL_URL}/api/internal/workspace/{workspace_id}/fetch-posts"

    headers: dict[str, str] = {"Content-Type": "application/json"}
    if not _LOCAL_DEV:
        id_token = _get_oidc_token(NEXTJS_INTERNAL_URL)
        headers["Authorization"] = f"Bearer {id_token}"
    else:
        # Local dev: send a dummy bearer token so the endpoint's header check passes
        headers["Authorization"] = "Bearer local-dev"

    resp = httpx.post(
        url,
        json={
            "socialAccountId": social_account_id,
            "platform": platform,
            "maxPosts": max_posts,
        },
        headers=headers,
        timeout=60,
    )
    resp.raise_for_status()
    data = resp.json()
    return data.get("posts", [])


# ---------------------------------------------------------------------------
# Vertex AI — voice analysis
# ---------------------------------------------------------------------------

def _analyze_posts(posts: list[dict[str, Any]], platform: str) -> dict[str, Any] | None:
    """Analyze posts with Vertex AI and return voice profile JSON."""
    from google.cloud import aiplatform
    from vertexai.generative_models import GenerativeModel

    aiplatform.init(project=GOOGLE_CLOUD_PROJECT, location="global")

    # Build posts text, capped at ~15k chars
    posts_text = ""
    char_count = 0
    max_chars = 15000
    for i, post in enumerate(posts):
        text = post.get("text", "")
        published = post.get("publishedAt", "")
        if isinstance(published, str) and "T" in published:
            published = published.split("T")[0]
        likes = (post.get("engagementMetrics") or {}).get("likes")
        entry = f'{i + 1}. "{text}" (published: {published}'
        if likes:
            entry += f", likes: {likes}"
        entry += ")"
        if char_count + len(entry) > max_chars:
            break
        posts_text += entry + "\n"
        char_count += len(entry)

    prompt = (
        f"You are a writing style analyst. Analyze these {len(posts)} social media posts "
        f"from a {platform} account and extract the author's voice profile.\n\n"
        f"POSTS:\n{posts_text}\n\n"
        "IMPORTANT: Every text field must be bilingual, with both English (\"en\") and Spanish (\"es\") versions.\n"
        "For string arrays (toneDescriptors, contentThemes, examplePhrases), use {\"en\": [...], \"es\": [...]}.\n"
        "For plain strings, use {\"en\": \"...\", \"es\": \"...\"}.\n"
        "Translate the analysis itself — do NOT translate the example phrases from the original posts; "
        "keep examplePhrases in their original language for both en and es.\n\n"
        "Return ONLY valid JSON with this structure:\n"
        "{\n"
        '  "toneDescriptors": {"en": ["3-5 descriptors like conversational, witty, direct"], "es": ["3-5 descriptores como conversacional, ingenioso, directo"]},\n'
        '  "writingStyle": {"en": "2-3 sentence description of overall writing style", "es": "Descripción de 2-3 oraciones del estilo de escritura"},\n'
        '  "vocabularyLevel": {"en": "casual | professional | technical | mixed", "es": "casual | profesional | técnico | mixto"},\n'
        '  "sentenceStructure": {"en": "Description of typical sentence patterns", "es": "Descripción de patrones de oraciones típicos"},\n'
        '  "emojiUsage": {"en": "never | rare | moderate | frequent", "es": "nunca | raro | moderado | frecuente"},\n'
        '  "hashtagStyle": {"en": "Description of hashtag usage patterns", "es": "Descripción de patrones de uso de hashtags"},\n'
        '  "ctaPatterns": {"en": "How they typically end posts or drive action", "es": "Cómo suelen terminar los posts o impulsar la acción"},\n'
        '  "contentThemes": {"en": ["3-5 recurring topics or themes"], "es": ["3-5 temas recurrentes"]},\n'
        '  "examplePhrases": {"en": ["3-5 representative phrases in original language"], "es": ["same 3-5 phrases in original language"]},\n'
        '  "uniqueMannerisms": {"en": "Distinctive writing habits, catchphrases, or patterns", "es": "Hábitos de escritura distintivos, frases célebres o patrones"}\n'
        "}"
    )

    model = GenerativeModel(TEXT_MODEL)

    # Retry with exponential backoff for rate limits
    max_retries = 3
    response = None
    for attempt in range(1, max_retries + 1):
        try:
            response = model.generate_content(
                prompt,
                generation_config={"temperature": 0.5, "top_p": 0.95, "max_output_tokens": 4096},
            )
            break
        except Exception as exc:
            is_rate_limit = "429" in str(exc) or "RESOURCE_EXHAUSTED" in str(exc)
            if is_rate_limit and attempt < max_retries:
                delay = (2 ** attempt) * 5
                logger.warning("Rate limited (attempt %d/%d), retrying in %ds…", attempt, max_retries, delay)
                time.sleep(delay)
            else:
                raise

    text = ""
    if response:
        text = response.text if hasattr(response, "text") else ""
        if not text:
            try:
                text = response.candidates[0].content.parts[0].text
            except Exception:
                pass

    return parse_json_from_llm(text)


# ---------------------------------------------------------------------------
# Stale task detection
# ---------------------------------------------------------------------------

def _is_stale(social_account_id: str, our_start_ms: int) -> bool:
    """Return True if a newer voice generation has started (or account deleted/inactive)."""
    doc = get_db().collection("social_accounts").document(social_account_id).get()
    if not doc.exists:
        return True
    data = doc.to_dict() or {}
    if not data.get("isActive"):
        return True
    current_ts = data.get("voiceGenerationStartedAt")
    current_ms = int(current_ts.timestamp() * 1000) if current_ts and hasattr(current_ts, "timestamp") else 0
    return current_ms > our_start_ms


# ---------------------------------------------------------------------------
# Main handler
# ---------------------------------------------------------------------------

async def run_voice_profile(workspace_id: str, payload: VoiceProfilePayload) -> JSONResponse:
    """Execute voice profile generation — called from the router."""
    social_account_id = payload.socialAccountId
    platform = payload.platform
    max_posts = payload.maxPosts or 50

    try:
        logger.info("Starting voice profile for account %s (%s)", social_account_id, platform)

        # Load social account
        account = get_social_account(social_account_id)
        if not account:
            return JSONResponse({"error": "Social account not found"}, status_code=400)
        if not account.get("isActive"):
            return JSONResponse({"error": "Social account is inactive"}, status_code=400)
        if not account.get("accessToken"):
            return JSONResponse({"error": "No access token"}, status_code=400)

        # Record generation start timestamp — use a concrete datetime (not SERVER_TIMESTAMP)
        # so our local comparison in _is_stale matches exactly what Firestore stores.
        from datetime import datetime, timezone
        generation_started_at = datetime.now(timezone.utc)
        generation_started_ms = int(generation_started_at.timestamp() * 1000)
        safe_update_social_account(social_account_id, {
            "voiceProfileStatus": "fetching",
            "voiceGenerationStartedAt": generation_started_at,
        })

        # Fetch posts via Next.js internal endpoint
        try:
            posts = await asyncio.to_thread(
                _fetch_posts_from_nextjs,
                workspace_id,
                social_account_id,
                platform,
                max_posts,
            )
        except Exception as exc:
            logger.error("Fetch posts error for %s: %s", platform, exc)
            safe_update_social_account(social_account_id, {"voiceProfileStatus": "failed"})
            return JSONResponse({"error": "Failed to fetch posts"}, status_code=500)

        # Stale check after fetch
        if _is_stale(social_account_id, generation_started_ms):
            logger.info("Stale task after fetch for %s, aborting", social_account_id)
            return JSONResponse({"success": False, "reason": "superseded"})

        if not posts:
            safe_update_social_account(social_account_id, {
                "voiceProfileStatus": "completed",
                "voiceAnalysis": None,
                "voicePostCount": 0,
                "lastVoiceSyncAt": SERVER_TIMESTAMP,
            })
            return JSONResponse({"success": True, "postCount": 0})

        # Update status to analyzing
        safe_update_social_account(social_account_id, {"voiceProfileStatus": "analyzing"})

        # Analyze with Vertex AI
        try:
            analysis = await asyncio.to_thread(_analyze_posts, posts, platform)
        except Exception as exc:
            logger.error("Voice analysis error: %s", exc)
            safe_update_social_account(social_account_id, {"voiceProfileStatus": "failed"})
            return JSONResponse({"error": "Analysis failed"}, status_code=500)

        # Stale check after analysis
        if _is_stale(social_account_id, generation_started_ms):
            logger.info("Stale task after analysis for %s, aborting", social_account_id)
            return JSONResponse({"success": False, "reason": "superseded"})

        # Save completed analysis
        safe_update_social_account(social_account_id, {
            "voiceProfileStatus": "completed",
            "voiceAnalysis": analysis,
            "voicePostCount": len(posts),
            "lastVoiceSyncAt": SERVER_TIMESTAMP,
        })

        logger.info("Voice profile completed for %s @%s: %d posts", platform, account.get("accountHandle"), len(posts))

        # Synthesize brand guidelines from voice profiles if brand_dna is hollow
        await asyncio.to_thread(synthesize_brand_from_voice_profiles, workspace_id)

        return JSONResponse({"success": True, "postCount": len(posts)})

    except Exception as exc:
        logger.exception("Unexpected error during voice profile generation")
        return JSONResponse({"error": str(exc)}, status_code=500)
