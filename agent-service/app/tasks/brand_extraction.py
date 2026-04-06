"""Brand extraction Cloud Tasks handler.

Ported from: src/app/api/tasks/workspace/[workspaceId]/extract-brand/route.ts
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

from fastapi.responses import JSONResponse
from firecrawl import FirecrawlApp
from google.cloud.firestore import SERVER_TIMESTAMP

from app.config import FIRECRAWL_API_KEY, GOOGLE_CLOUD_PROJECT, TEXT_MODEL
from app.firestore.brand_dna import set_extraction_status, update_brand_dna, get_brand_dna_raw
from app.firestore.client import get_db
from app.storage.firebase_storage import upload_from_url
from app.tasks.router import BrandExtractionPayload
from app.tasks.utils import brand_name_from_domain, is_valid_logo, normalize_url, parse_json_from_llm

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Vertex AI — content guidelines generation
# ---------------------------------------------------------------------------

def _generate_content_guidelines(brand_name: str, website: str, website_content: str = "") -> dict[str, Any]:
    """Call Vertex AI with Google Search grounding to generate bilingual content guidelines."""
    from google.cloud import aiplatform
    from vertexai.generative_models import GenerativeModel
    from google.cloud.aiplatform_v1beta1 import types as beta_types

    aiplatform.init(project=GOOGLE_CLOUD_PROJECT, location="global")

    content_snippet = website_content[:6000] if website_content else ""
    website_section = f"WEBSITE CONTENT:\n{content_snippet}\n\n" if content_snippet else ""

    prompt = (
        f"You are a brand strategist analyzing {brand_name} ({website}) to define their content guidelines.\n\n"
        "IMPORTANT: You must provide ALL content in BOTH English AND Spanish.\n\n"
        f"{website_section}"
        f"Use Google Search to find additional information about {brand_name}:\n"
        "- Their actual brand voice and communication style\n"
        "- Their real target audience and customer base\n"
        "- Their industry positioning and market segment\n"
        "- Their content strategy, messaging, and values\n\n"
        "CRITICAL: Generate suggestions that are SPECIFIC to this brand, not generic.\n\n"
        "Return ONLY a valid JSON object with no markdown formatting:\n"
        "{\n"
        '  "mainGoals": {\n'
        '    "en": ["2-5 specific main goals IN ENGLISH"],\n'
        '    "es": ["2-5 specific main goals IN SPANISH"]\n'
        "  },\n"
        '  "toneOfVoice": {\n'
        '    "en": ["2-5 tone descriptors IN ENGLISH"],\n'
        '    "es": ["2-5 tone descriptors IN SPANISH"]\n'
        "  },\n"
        '  "targetAudience": {\n'
        '    "en": ["2-5 audience segments IN ENGLISH"],\n'
        '    "es": ["2-5 audience segments IN SPANISH"]\n'
        "  },\n"
        '  "additionalGuidance": {\n'
        '    "en": "Important brand guidance IN ENGLISH (2-4 sentences or empty string)",\n'
        '    "es": "Important brand guidance IN SPANISH (2-4 sentences or empty string)"\n'
        "  }\n"
        "}"
    )

    model = GenerativeModel(
        TEXT_MODEL,
        system_instruction="You are a brand strategist. Use Google Search to find current information. Return only valid JSON with no markdown.",
    )

    google_search_tool = beta_types.Tool(google_search=beta_types.Tool.GoogleSearch())

    # Retry with exponential backoff for rate limits
    max_retries = 3
    for attempt in range(1, max_retries + 1):
        try:
            response = model.generate_content(
                prompt,
                generation_config={"temperature": 0.7, "top_p": 0.95, "max_output_tokens": 4096},
                tools=[google_search_tool],
            )
            break
        except Exception as exc:
            is_rate_limit = "429" in str(exc) or "RESOURCE_EXHAUSTED" in str(exc)
            if is_rate_limit and attempt < max_retries:
                import time
                delay = (2 ** attempt) * 5
                logger.warning("Rate limited (attempt %d/%d), retrying in %ds…", attempt, max_retries, delay)
                time.sleep(delay)
            else:
                raise

    text = response.text if response and hasattr(response, "text") else ""
    if not text:
        # Try extracting from candidates
        try:
            text = response.candidates[0].content.parts[0].text
        except Exception:
            pass

    parsed = parse_json_from_llm(text)
    return parsed or {}


# ---------------------------------------------------------------------------
# Firecrawl scraping
# ---------------------------------------------------------------------------

def _scrape_website(url: str) -> dict[str, Any]:
    """Scrape a website with Firecrawl and return the result dict."""
    app = FirecrawlApp(api_key=FIRECRAWL_API_KEY)
    result = app.scrape(url, formats=["branding", "markdown"], only_main_content=True, timeout=50000)
    # Convert Pydantic Document to dict
    if hasattr(result, "model_dump"):
        return result.model_dump(exclude_none=True)
    return result if isinstance(result, dict) else {}


# ---------------------------------------------------------------------------
# Save logo to media library
# ---------------------------------------------------------------------------

def _save_logo(logo_url: str, workspace_id: str, user_id: str) -> str | None:
    """Download logo, upload to Storage, create media doc, return download URL."""
    download_url = upload_from_url(workspace_id, logo_url, prefix="logo")
    if not download_url:
        return None

    # Save to Firestore media collection
    get_db().collection("media").add({
        "workspaceId": workspace_id,
        "url": download_url,
        "name": download_url.rsplit("/", 1)[-1].split("?")[0],
        "type": "image",
        "uploadedAt": datetime.now(timezone.utc),
        "uploadedBy": user_id,
        "usedInPosts": 0,
        "tags": ["brand-extraction", "logo"],
    })
    return download_url


# ---------------------------------------------------------------------------
# Clean bilingual fields helpers
# ---------------------------------------------------------------------------

def _clean_bilingual_array(value: Any) -> dict[str, list[str]] | None:
    if not isinstance(value, dict) or "en" not in value or "es" not in value:
        return None
    en = [s.strip() for s in value.get("en", []) if isinstance(s, str) and s.strip()] if isinstance(value.get("en"), list) else []
    es = [s.strip() for s in value.get("es", []) if isinstance(s, str) and s.strip()] if isinstance(value.get("es"), list) else []
    return {"en": en, "es": es} if en or es else None


def _clean_bilingual_string(value: Any) -> dict[str, str] | None:
    if not isinstance(value, dict) or "en" not in value or "es" not in value:
        return None
    en = value.get("en", "").strip() if isinstance(value.get("en"), str) else ""
    es = value.get("es", "").strip() if isinstance(value.get("es"), str) else ""
    return {"en": en, "es": es} if en or es else None


# ---------------------------------------------------------------------------
# Main handler
# ---------------------------------------------------------------------------

async def run_brand_extraction(workspace_id: str, payload: BrandExtractionPayload) -> JSONResponse:
    """Execute brand extraction — called from the router."""
    try:
        logger.info("Starting brand extraction for workspace %s", workspace_id)

        # Get current attempt count
        current_doc = get_brand_dna_raw(workspace_id)
        current_attempt = ((current_doc or {}).get("extractionAttempt", 0)) + 1

        # Update status
        update_brand_dna(workspace_id, {
            "extractionStatus": "retrying" if current_attempt > 1 else "extracting",
            "extractionAttempt": current_attempt,
            "extractionStartedAt": SERVER_TIMESTAMP,
            "updatedAt": SERVER_TIMESTAMP,
        })

        normalized_url = normalize_url(payload.website)

        # Validate Firecrawl config
        if not FIRECRAWL_API_KEY:
            set_extraction_status(workspace_id, "failed", error="Brand extraction service not configured")
            return JSONResponse({"error": "Brand extraction service not configured"}, status_code=400)

        # Scrape website (run sync Firecrawl in thread pool)
        try:
            scrape_result = await asyncio.to_thread(_scrape_website, normalized_url)
        except Exception as exc:
            logger.error("Firecrawl error: %s", exc)
            err_str = str(exc).lower()
            if "402" in err_str or "insufficient credits" in err_str:
                set_extraction_status(workspace_id, "failed", error="Insufficient Firecrawl credits")
                return JSONResponse({"error": "Insufficient credits"}, status_code=400)
            # Transient — let Cloud Tasks retry
            set_extraction_status(workspace_id, "retrying", error=str(exc))
            return JSONResponse({"error": "Scrape failed, will retry"}, status_code=500)

        # Process results — Firecrawl may return branding under "extract" or top-level
        branding = scrape_result.get("branding") or scrape_result.get("extract") or {}
        website_content = (scrape_result.get("markdown") or scrape_result.get("content") or "")[:8000]

        # Logo extraction removed — workspace logo is user-uploaded only
        logo_url: str | None = None

        brand_name = brand_name_from_domain(normalized_url)

        # Extract typography
        primary_font: str | None = None
        heading_font: str | None = None
        typography = branding.get("typography") or {}
        font_families = typography.get("fontFamilies") or {}
        if font_families:
            primary_font = font_families.get("primary")
            heading_font = font_families.get("heading")
        elif branding.get("fonts"):
            fonts = branding["fonts"]
            first = fonts[0]
            primary_font = first if isinstance(first, str) else (first or {}).get("family")
            if len(fonts) > 1:
                second = fonts[1]
                heading_font = second if isinstance(second, str) else (second or {}).get("family")

        # Build extracted branding
        extracted_branding: dict[str, Any] = {}
        if logo_url:
            extracted_branding["logo"] = logo_url

        colors = branding.get("colors") or {}
        if colors:
            extracted_branding["colors"] = {k: v for k, v in colors.items() if v and k in (
                "primary", "secondary", "accent", "background", "textPrimary", "textSecondary"
            )}

        if primary_font or heading_font:
            families: dict[str, str] = {}
            if primary_font:
                families["primary"] = primary_font
            if heading_font:
                families["heading"] = heading_font
            extracted_branding["typography"] = {"fontFamilies": families}

        has_data = colors.get("primary") or brand_name
        if not has_data:
            set_extraction_status(workspace_id, "failed", error="Unable to extract branding from website")
            return JSONResponse({"error": "No branding data found"}, status_code=400)

        # Phase 2: content guidelines (skip if brandingOnly)
        content_guidelines: dict[str, Any] = {}
        if payload.brandingOnly:
            logger.info("Branding-only mode, skipping content guidelines generation")
        elif brand_name:
            set_extraction_status(workspace_id, "extracting_guidelines")
            try:
                content_guidelines = await asyncio.to_thread(
                    _generate_content_guidelines, brand_name, normalized_url, website_content
                )
            except Exception:
                logger.exception("Error generating content guidelines")

        # Build Firestore update
        update_data: dict[str, Any] = {
            "extractionStatus": "completed",
            "extractionCompletedAt": SERVER_TIMESTAMP,
            "updatedAt": SERVER_TIMESTAMP,
        }

        # Use dot-notation for individual branding fields to avoid overwriting user-uploaded logo
        if extracted_branding.get("colors"):
            update_data["brandIdentity.branding.colors"] = extracted_branding["colors"]
        if extracted_branding.get("typography"):
            update_data["brandIdentity.branding.typography"] = extracted_branding["typography"]
        if brand_name:
            update_data["brandIdentity.brandName"] = brand_name

        # Clean and save content guidelines
        if content_guidelines:
            cleaned: dict[str, Any] = {}
            for field in ("mainGoals", "toneOfVoice", "targetAudience"):
                val = _clean_bilingual_array(content_guidelines.get(field))
                if val:
                    cleaned[field] = val
            val_str = _clean_bilingual_string(content_guidelines.get("additionalGuidance"))
            if val_str:
                cleaned["additionalGuidance"] = val_str
            cleaned["language"] = "en"
            if len(cleaned) > 1:  # more than just "language"
                update_data["contentGuidelines"] = cleaned

        update_brand_dna(workspace_id, update_data)

        logger.info("Brand extraction completed for workspace %s", workspace_id)
        return JSONResponse({
            "success": True,
            "hasLogo": bool(logo_url),
            "hasColors": bool(colors.get("primary")),
            "hasContentGuidelines": bool(content_guidelines),
            "brandName": brand_name,
        })

    except Exception as exc:
        logger.exception("Unexpected error during brand extraction")
        set_extraction_status(workspace_id, "failed", error=str(exc))
        return JSONResponse({"error": str(exc)}, status_code=500)
