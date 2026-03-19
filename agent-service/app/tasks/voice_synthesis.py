"""Voice profile → brand DNA synthesis.

After a voice profile completes, check if the workspace's brand_dna has hollow
contentGuidelines. If so, synthesize toneOfVoice and contentThemes from all
completed voice profiles.
"""

from __future__ import annotations

import logging
from typing import Any

from google.cloud.firestore import SERVER_TIMESTAMP
from google.cloud.firestore_v1.base_query import FieldFilter

from app.firestore.client import get_db

logger = logging.getLogger(__name__)


def synthesize_brand_from_voice_profiles(workspace_id: str) -> None:
    """Merge voice-profile tones/themes into brand_dna if guidelines are hollow."""
    try:
        db = get_db()

        # Load brand_dna
        brand_docs = (
            db.collection("brand_dna")
            .where(filter=FieldFilter("workspaceId", "==", workspace_id))
            .limit(1)
            .stream()
        )
        brand_doc = next(brand_docs, None)
        if brand_doc is None:
            # Also try document-keyed-by-workspace-id pattern
            brand_doc = db.collection("brand_dna").document(workspace_id).get()
            if not brand_doc.exists:
                return

        data: dict[str, Any] = brand_doc.to_dict() or {}
        guidelines = data.get("contentGuidelines") or {}

        # Check if guidelines are hollow
        has_tone = _has_content(guidelines.get("toneOfVoice"))
        has_themes = bool(
            guidelines.get("contentThemes")
            and isinstance(guidelines["contentThemes"], str)
            and guidelines["contentThemes"].strip()
        )
        has_goals = _has_content(guidelines.get("mainGoals"))

        if has_tone and has_themes and has_goals:
            return  # Already populated

        # Fetch all completed voice profiles
        accounts_snap = (
            db.collection("social_accounts")
            .where(filter=FieldFilter("workspaceId", "==", workspace_id))
            .where(filter=FieldFilter("voiceProfileStatus", "==", "completed"))
            .stream()
        )

        all_tones: list[str] = []
        all_themes: list[str] = []
        count = 0
        for doc in accounts_snap:
            count += 1
            acc = doc.to_dict() or {}
            voice = acc.get("voiceAnalysis") or {}
            if voice.get("toneDescriptors"):
                all_tones.extend(voice["toneDescriptors"])
            if voice.get("contentThemes"):
                all_themes.extend(voice["contentThemes"])

        if not all_tones and not all_themes:
            return

        unique_tones = list(dict.fromkeys(t.lower() for t in all_tones))[:5]
        unique_themes = list(dict.fromkeys(t.lower() for t in all_themes))[:8]

        update: dict[str, Any] = {"updatedAt": SERVER_TIMESTAMP}
        if not has_tone and unique_tones:
            update["contentGuidelines.toneOfVoice"] = {"en": unique_tones, "es": unique_tones}
        if not has_themes and unique_themes:
            update["contentGuidelines.contentThemes"] = ", ".join(unique_themes)

        brand_doc.reference.update(update)
        logger.info(
            "Synthesized brand guidelines from %d voice profiles for workspace %s",
            count, workspace_id,
        )
    except Exception:
        logger.exception("Error synthesizing brand from voice profiles")


def _has_content(value: Any) -> bool:
    """Check if a bilingual or plain list/value is non-empty."""
    if isinstance(value, list):
        return len(value) > 0
    if isinstance(value, dict):
        return bool(value.get("en")) or bool(value.get("es"))
    return False
