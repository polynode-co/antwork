"""Brand DNA Firestore operations."""

from __future__ import annotations

from typing import Any

from cachetools import TTLCache

from .client import get_db

# In-memory TTL cache: 5-minute expiry, max 200 entries
_cache: TTLCache[str, dict[str, Any] | None] = TTLCache(maxsize=200, ttl=300)


def _get_string_value(value: Any) -> str:
    """Extract a string from a plain string or bilingual {en, es} object."""
    if not value:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        return value.get("en") or value.get("es") or ""
    return ""


def _get_string_array_value(value: Any) -> list[str]:
    """Extract a string list from a plain list or bilingual {en, es} object."""
    if not value:
        return []
    if isinstance(value, list):
        return [str(v) for v in value]
    if isinstance(value, dict):
        return value.get("en") or value.get("es") or []
    return []


def get_workspace_brand_dna(workspace_id: str) -> dict[str, Any] | None:
    """Retrieve and normalize brand DNA for a workspace."""
    cache_key = f"brand_dna:{workspace_id}"
    if cache_key in _cache:
        return _cache[cache_key]

    doc = get_db().collection("brand_dna").document(workspace_id).get()
    if not doc.exists:
        _cache[cache_key] = None
        return None

    data = doc.to_dict() or {}
    identity = data.get("brandIdentity") or {}
    guidelines = data.get("contentGuidelines") or {}

    result = {
        "brandIdentity": {
            "brandName": identity.get("brandName", ""),
            "website": identity.get("website", ""),
            "colors": (identity.get("branding") or {}).get("colors", []),
            "logo": (identity.get("branding") or {}).get("logo", ""),
        },
        "contentGuidelines": {
            "toneOfVoice": _get_string_array_value(guidelines.get("toneOfVoice")),
            "targetAudience": _get_string_array_value(guidelines.get("targetAudience")),
            "mainGoals": _get_string_array_value(guidelines.get("mainGoals")),
            "keyMessages": guidelines.get("keyMessages", ""),
            "contentThemes": guidelines.get("contentThemes", ""),
            "additionalGuidance": _get_string_value(guidelines.get("additionalGuidance")),
            "language": guidelines.get("language", ""),
            "includeHashtags": guidelines.get("includeHashtags", ""),
            "includeEmojis": guidelines.get("includeEmojis", ""),
        },
    }

    _cache[cache_key] = result
    return result


def get_brand_dna_raw(workspace_id: str) -> dict[str, Any] | None:
    """Return the raw brand_dna document (no normalization, no cache)."""
    doc = get_db().collection("brand_dna").document(workspace_id).get()
    if not doc.exists:
        return None
    return doc.to_dict() or {}


def update_brand_dna(workspace_id: str, data: dict[str, Any]) -> None:
    """Partial update on a brand_dna document.

    Falls back to set+merge if the document was deleted mid-operation.
    Invalidates the TTL cache entry for this workspace.
    """
    ref = get_db().collection("brand_dna").document(workspace_id)
    try:
        ref.update(data)
    except Exception as exc:
        # Firestore NOT_FOUND — doc was deleted during extraction or doesn't exist yet
        from google.api_core.exceptions import NotFound
        if isinstance(exc, NotFound):
            ref.set(data, merge=True)
        else:
            raise
    # Invalidate cache
    cache_key = f"brand_dna:{workspace_id}"
    _cache.pop(cache_key, None)


def set_extraction_status(
    workspace_id: str,
    status: str,
    *,
    error: str | None = None,
    extra: dict[str, Any] | None = None,
) -> None:
    """Update extractionStatus (and optionally extractionError) on brand_dna."""
    from google.cloud.firestore import SERVER_TIMESTAMP

    data: dict[str, Any] = {
        "extractionStatus": status,
        "updatedAt": SERVER_TIMESTAMP,
    }
    if error is not None:
        data["extractionError"] = error
    if status == "completed":
        data["extractionCompletedAt"] = SERVER_TIMESTAMP
    if extra:
        data.update(extra)
    update_brand_dna(workspace_id, data)
