"""Shared utilities for Cloud Tasks handlers."""

from __future__ import annotations

import json
import logging
import re
from urllib.parse import urlparse

logger = logging.getLogger(__name__)

SOCIAL_MEDIA_KEYWORDS = [
    "linkedin", "facebook", "twitter", "x.com", "instagram",
    "youtube", "tiktok", "pinterest", "threads",
    "snapchat", "whatsapp", "telegram", "slack",
]


def normalize_url(url: str) -> str:
    """Ensure URL has https:// protocol."""
    if not url:
        return ""
    if url.startswith("http://") or url.startswith("https://"):
        return url
    return f"https://{url}"


def parse_json_from_llm(text: str) -> dict | None:
    """Extract and parse JSON from an LLM response that may contain markdown fences."""
    if not text:
        return None

    cleaned = text.strip()

    # Strip markdown code fences
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if m:
        cleaned = m.group(1).strip()

    # Extract outermost braces
    first = cleaned.find("{")
    last = cleaned.rfind("}")
    if first == -1 or last == -1 or last <= first:
        return None
    cleaned = cleaned[first : last + 1]

    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        logger.warning("Failed to parse JSON from LLM response")
        return None


def is_valid_logo(logo_url: str | None) -> bool:
    """Check if logo URL is a valid brand logo (not a social media logo or data URI)."""
    if not logo_url:
        return False
    # Reject data URIs — can't be downloaded via HTTP
    if logo_url.startswith("data:"):
        return False
    try:
        lower = logo_url.lower()
        parsed = urlparse(logo_url)
        domain = parsed.hostname or ""
        domain = domain.removeprefix("www.").lower()
        return not any(kw in domain or kw in lower for kw in SOCIAL_MEDIA_KEYWORDS)
    except Exception:
        return True  # Accept if we can't parse


def brand_name_from_domain(website_url: str) -> str:
    """Extract brand name from domain without TLD."""
    try:
        url = website_url if website_url.startswith("http") else f"https://{website_url}"
        parsed = urlparse(url)
        hostname = (parsed.hostname or "").removeprefix("www.")
        parts = hostname.split(".")
        name = parts[0] if parts else ""
        return name[:1].upper() + name[1:] if name else ""
    except Exception:
        return ""
