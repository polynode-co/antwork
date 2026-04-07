"""Posts Firestore operations."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from google.cloud.firestore_v1 import SERVER_TIMESTAMP
from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db


def _timestamp_to_iso(value: Any) -> str | None:
    """Convert a Firestore Timestamp or datetime to ISO string, or return None."""
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    if hasattr(value, "timestamp"):
        # Firestore Timestamp
        return value.timestamp().isoformat() if hasattr(value.timestamp(), "isoformat") else str(value)
    return str(value)


def get_workspace_posts(
    workspace_id: str,
    *,
    limit: int = 50,
    status: str | None = None,
) -> list[dict[str, Any]]:
    """Retrieve recent posts for a workspace."""
    db = get_db()
    query = db.collection("posts").where(filter=FieldFilter("workspaceId", "==", workspace_id))

    if status:
        query = query.where(filter=FieldFilter("status", "==", status))

    query = query.order_by("scheduledFor", direction="DESCENDING").limit(limit)
    docs = query.stream()

    posts = []
    for doc in docs:
        data = doc.to_dict() or {}
        content = data.get("content") or {}
        platform_metrics = data.get("platformMetrics") or {}

        # Aggregate metrics across platforms
        metrics = None
        if platform_metrics:
            agg = {"likes": 0, "comments": 0, "shares": 0, "impressions": 0}
            has_metrics = False
            for pm in platform_metrics.values():
                if not pm or not isinstance(pm, dict):
                    continue
                m = pm.get("metrics")
                if not m:
                    continue
                has_metrics = True
                agg["likes"] += m.get("likes", 0) or 0
                agg["comments"] += m.get("comments", 0) or 0
                agg["shares"] += m.get("shares", 0) or 0
                agg["impressions"] += m.get("impressions", 0) or 0
            if has_metrics:
                metrics = agg

        posts.append({
            "id": doc.id,
            "text": content.get("text", ""),
            "platforms": data.get("platforms", []),
            "status": data.get("status", ""),
            "scheduledFor": _timestamp_to_iso(data.get("scheduledFor")),
            "goal": data.get("goal", ""),
            "topicTitle": data.get("topicTitle", ""),
            "hashtags": content.get("hashtags", []),
            "platformTexts": data.get("platformTexts") or {},
            "optimizePerPlatform": bool(data.get("optimizePerPlatform")),
            "metrics": metrics,
        })

    return posts


def get_post_by_id(post_id: str) -> dict[str, Any] | None:
    """Retrieve a single post by ID."""
    doc = get_db().collection("posts").document(post_id).get()
    if not doc.exists:
        return None

    data = doc.to_dict() or {}
    content = data.get("content") or {}
    platform_metrics = data.get("platformMetrics") or {}
    platform_status = data.get("platformStatus") or {}

    # Aggregate metrics
    metrics = None
    if platform_metrics:
        agg = {"likes": 0, "comments": 0, "shares": 0, "impressions": 0}
        has_metrics = False
        for pm in platform_metrics.values():
            if not pm or not isinstance(pm, dict):
                continue
            m = pm.get("metrics")
            if not m:
                continue
            has_metrics = True
            agg["likes"] += m.get("likes", 0) or 0
            agg["comments"] += m.get("comments", 0) or 0
            agg["shares"] += m.get("shares", 0) or 0
            agg["impressions"] += m.get("impressions", 0) or 0
        if has_metrics:
            metrics = agg

    return {
        "id": doc.id,
        "workspaceId": data.get("workspaceId", ""),
        "text": content.get("text", ""),
        "platforms": data.get("platforms", []),
        "status": data.get("status", ""),
        "scheduledFor": _timestamp_to_iso(data.get("scheduledFor")),
        "goal": data.get("goal", ""),
        "topicTitle": data.get("topicTitle", ""),
        "hashtags": content.get("hashtags", []),
        "platformTexts": data.get("platformTexts") or {},
        "optimizePerPlatform": bool(data.get("optimizePerPlatform")),
        "metrics": metrics,
        "platformStatus": {
            k: (v.get("status") if isinstance(v, dict) else str(v))
            for k, v in platform_status.items()
        } if platform_status else {},
        "createdAt": _timestamp_to_iso(data.get("createdAt")),
        "updatedAt": _timestamp_to_iso(data.get("updatedAt")),
    }


def get_published_posts_with_metrics(
    workspace_id: str,
    *,
    limit: int = 50,
) -> list[dict[str, Any]]:
    """Retrieve published posts that have engagement metrics."""
    db = get_db()
    docs = (
        db.collection("posts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("status", "==", "published"))
        .order_by("scheduledFor", direction="DESCENDING")
        .limit(limit)
        .stream()
    )

    posts = []
    for doc in docs:
        data = doc.to_dict() or {}
        content = data.get("content") or {}
        platform_metrics = data.get("platformMetrics") or {}

        if not platform_metrics:
            continue

        # Per-platform metrics
        per_platform: dict[str, dict[str, int]] = {}
        total = {"likes": 0, "comments": 0, "shares": 0, "impressions": 0}
        for platform, pm in platform_metrics.items():
            if not pm or not isinstance(pm, dict):
                continue
            m = pm.get("metrics")
            if not m:
                continue
            entry = {
                "likes": m.get("likes", 0) or 0,
                "comments": m.get("comments", 0) or 0,
                "shares": m.get("shares", 0) or 0,
                "impressions": m.get("impressions", 0) or 0,
            }
            per_platform[platform] = entry
            for k in total:
                total[k] += entry[k]

        if not per_platform:
            continue

        posts.append({
            "id": doc.id,
            "text": (content.get("text", ""))[:120],  # truncated for overview
            "platforms": data.get("platforms", []),
            "publishedAt": _timestamp_to_iso(data.get("scheduledFor")),
            "goal": data.get("goal", ""),
            "metrics": total,
            "platformMetrics": per_platform,
        })

    return posts


def create_draft_post(
    *,
    workspace_id: str,
    owner_id: str,
    text: str,
    platforms: list[str] | None = None,
    hashtags: list[str] | None = None,
    goal: str | None = None,
    voice: str | None = None,
    post_focus: str | None = None,
    topic_title: str | None = None,
    scheduled_for: datetime | None = None,
    media_urls: list[str] | None = None,
    platform_texts: dict[str, str] | None = None,
) -> str:
    """Create a draft post in Firestore. Returns the new document ID."""
    db = get_db()
    doc_data: dict[str, Any] = {
        "workspaceId": workspace_id,
        "ownerId": owner_id,
        "createdBy": owner_id,
        "updatedBy": owner_id,
        "content": {
            "text": text,
            "hashtags": hashtags or [],
            "mediaUrls": media_urls or [],
        },
        "platforms": platforms or [],
        "status": "draft",
        "scheduledFor": scheduled_for or datetime.now(timezone.utc),
        "createdAt": SERVER_TIMESTAMP,
        "updatedAt": SERVER_TIMESTAMP,
    }

    if goal:
        doc_data["goal"] = goal
    if voice:
        doc_data["voice"] = voice
    if post_focus:
        doc_data["postFocus"] = post_focus
    if topic_title:
        doc_data["topicTitle"] = topic_title
    if platform_texts:
        doc_data["platformTexts"] = platform_texts
        doc_data["optimizePerPlatform"] = True

    _, doc_ref = db.collection("posts").add(doc_data)
    return doc_ref.id


def update_post(
    *,
    post_id: str,
    updated_by: str,
    text: str | None = None,
    platforms: list[str] | None = None,
    hashtags: list[str] | None = None,
    goal: str | None = None,
    status: str | None = None,
    scheduled_for: str | None = None,
    platform_texts: dict[str, str] | None = None,
) -> None:
    """Update an existing post."""
    db = get_db()
    update_data: dict[str, Any] = {
        "updatedAt": SERVER_TIMESTAMP,
        "updatedBy": updated_by,
    }

    if text is not None:
        update_data["content.text"] = text
    if hashtags is not None:
        update_data["content.hashtags"] = hashtags
    if platforms is not None:
        update_data["platforms"] = platforms
    if goal is not None:
        update_data["goal"] = goal
    if status is not None:
        update_data["status"] = status
    if scheduled_for is not None:
        update_data["scheduledFor"] = datetime.fromisoformat(scheduled_for)
    if platform_texts is not None:
        # Pass an empty dict to clear platform variants and revert to base text only.
        if platform_texts:
            update_data["platformTexts"] = platform_texts
            update_data["optimizePerPlatform"] = True
        else:
            update_data["platformTexts"] = {}
            update_data["optimizePerPlatform"] = False

    db.collection("posts").document(post_id).update(update_data)


def delete_post(post_id: str) -> None:
    """Delete a post by ID."""
    get_db().collection("posts").document(post_id).delete()


def get_workspace_media(
    workspace_id: str,
    *,
    media_type: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    """Retrieve media from the workspace media library."""
    db = get_db()
    query = db.collection("media").where(filter=FieldFilter("workspaceId", "==", workspace_id))

    if media_type:
        query = query.where(filter=FieldFilter("type", "==", media_type))

    query = query.order_by("uploadedAt", direction="DESCENDING").limit(limit)
    docs = query.stream()

    items = []
    for doc in docs:
        data = doc.to_dict() or {}
        items.append({
            "id": doc.id,
            "url": data.get("url", ""),
            "name": data.get("name", ""),
            "type": data.get("type", ""),
            "size": data.get("size", 0),
            "uploadedAt": _timestamp_to_iso(data.get("uploadedAt")),
        })
    return items


def attach_media_to_post(post_id: str, media_urls: list[str], updated_by: str) -> None:
    """Set or replace media URLs on a post."""
    get_db().collection("posts").document(post_id).update({
        "content.mediaUrls": media_urls,
        "updatedAt": SERVER_TIMESTAMP,
        "updatedBy": updated_by,
    })


def get_media_by_id(media_id: str) -> dict[str, Any] | None:
    """Retrieve a single media item by ID."""
    doc = get_db().collection("media").document(media_id).get()
    if not doc.exists:
        return None
    data = doc.to_dict() or {}
    return {
        "id": doc.id,
        "url": data.get("url", ""),
        "name": data.get("name", ""),
        "type": data.get("type", ""),
        "size": data.get("size", 0),
        "workspaceId": data.get("workspaceId", ""),
        "source": data.get("source", ""),
        "uploadedAt": _timestamp_to_iso(data.get("uploadedAt")),
    }


def delete_media_item(media_id: str) -> None:
    """Delete a media item from Firestore."""
    get_db().collection("media").document(media_id).delete()
