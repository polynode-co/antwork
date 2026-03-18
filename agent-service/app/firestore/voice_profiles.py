"""Voice profiles Firestore operations."""

from __future__ import annotations

from typing import Any

from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db
from .posts import _timestamp_to_iso


def get_workspace_voice_profiles(workspace_id: str) -> list[dict[str, Any]]:
    """Retrieve completed voice profiles for a workspace."""
    db = get_db()
    docs = (
        db.collection("social_accounts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("isActive", "==", True))
        .where(filter=FieldFilter("voiceProfileStatus", "==", "completed"))
        .stream()
    )

    profiles = []
    for doc in docs:
        data = doc.to_dict() or {}
        voice_analysis = data.get("voiceAnalysis")
        if not voice_analysis:
            continue

        profiles.append({
            "platform": data.get("platform", ""),
            "accountName": data.get("accountName", ""),
            "accountHandle": data.get("accountHandle", ""),
            "postCount": data.get("voicePostCount", 0),
            "analysis": voice_analysis,
            "lastSyncAt": _timestamp_to_iso(data.get("lastVoiceSyncAt")),
        })

    return profiles
