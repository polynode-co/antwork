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


def _parallel_inline(urls: list[str]) -> list[str | None]:
    """Inline a list of Firebase URLs as data: URLs concurrently.

    Index-aligned with the input. None entries indicate the URL wasn't
    inlined (non-Firebase, non-image, oversized, or fetch failure). Fans
    out across a small thread pool so a 4-image carousel doesn't pay
    4× the per-image network round-trip latency.
    """
    if not urls:
        return []
    from concurrent.futures import ThreadPoolExecutor

    from app.storage.firebase_storage import to_inline_data_url

    with ThreadPoolExecutor(max_workers=min(8, len(urls))) as pool:
        return list(pool.map(lambda u: to_inline_data_url(u), urls))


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
        if data.get("deletedAt"):
            continue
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
        })

    return posts


def get_post_by_id(post_id: str) -> dict[str, Any] | None:
    """Retrieve a single post by ID."""
    from app.storage.firebase_storage import ensure_firebase_token, to_inline_data_url

    doc = get_db().collection("posts").document(post_id).get()
    if not doc.exists:
        return None

    data = doc.to_dict() or {}
    if data.get("deletedAt"):
        return None
    content = data.get("content") or {}
    platform_metrics = data.get("platformMetrics") or {}
    platform_status = data.get("platformStatus") or {}

    # Aggregate metrics + flatten per-platform breakdown
    metrics = None
    per_platform_metrics: dict[str, dict[str, Any]] = {}
    if platform_metrics:
        agg = {"likes": 0, "comments": 0, "shares": 0, "impressions": 0}
        has_metrics = False
        for platform_name, pm in platform_metrics.items():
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
            # Flatten the per-platform metrics so the AI can see which
            # platform a post performed best on, including optional fields.
            flat = {
                "likes": m.get("likes", 0) or 0,
                "comments": m.get("comments", 0) or 0,
                "shares": m.get("shares", 0) or 0,
                "impressions": m.get("impressions", 0) or 0,
            }
            for opt in ("saves", "clicks", "reach", "bookmarks"):
                if m.get(opt) is not None:
                    flat[opt] = m.get(opt) or 0
            fetched_at = pm.get("fetchedAt")
            if fetched_at is not None:
                flat["fetchedAt"] = _timestamp_to_iso(fetched_at)
            per_platform_metrics[platform_name] = flat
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
        "mediaUrls": [ensure_firebase_token(u) for u in (content.get("mediaUrls") or [])],
        # Index-aligned with mediaUrls. Inline image bytes for sandbox iframes
        # (None entries for non-images / oversized / fetch failures). Fanned
        # out in parallel — carousels of 4–10 images would otherwise add
        # multi-second latency to get_post.
        "mediaPreviews": _parallel_inline(content.get("mediaUrls") or []),
        "platformTexts": data.get("platformTexts") or {},
        "optimizePerPlatform": bool(data.get("optimizePerPlatform")),
        "metrics": metrics,
        "platformMetrics": per_platform_metrics,
        "metricsUpdatedAt": _timestamp_to_iso(data.get("metricsUpdatedAt")),
        "publishedAt": _timestamp_to_iso(data.get("publishedAt")),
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
        if data.get("deletedAt"):
            continue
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
    user_tags: list[dict] | None = None,
) -> str:
    """Create a draft post in Firestore. Returns the new document ID."""
    db = get_db()
    content: dict[str, Any] = {
        "text": text,
        "hashtags": hashtags or [],
        "mediaUrls": media_urls or [],
    }
    if user_tags:
        content["userTags"] = user_tags
    doc_data: dict[str, Any] = {
        "workspaceId": workspace_id,
        "ownerId": owner_id,
        "createdBy": owner_id,
        "updatedBy": owner_id,
        "content": content,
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
    from concurrent.futures import ThreadPoolExecutor

    from app.storage.firebase_storage import ensure_firebase_token, to_inline_data_url

    db = get_db()
    query = db.collection("media").where(filter=FieldFilter("workspaceId", "==", workspace_id))

    if media_type:
        query = query.where(filter=FieldFilter("type", "==", media_type))

    query = query.order_by("uploadedAt", direction="DESCENDING").limit(limit)
    docs = query.stream()

    raw_items: list[tuple[dict[str, Any], str | None]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        raw_url = data.get("url", "")
        item: dict[str, Any] = {
            "id": doc.id,
            "url": ensure_firebase_token(raw_url),
            "name": data.get("name", ""),
            "type": data.get("type", ""),
            "size": data.get("size", 0),
            "uploadedAt": _timestamp_to_iso(data.get("uploadedAt")),
        }
        # Only image items need inlining; videos/PDFs aren't rendered as <img>.
        # Match on multiple shapes so older docs (mime-typed `image/jpeg`,
        # missing `type`, etc.) still get a preview the picker can render
        # under sandbox CSPs that block cross-origin image loads.
        type_str = (item["type"] or "").lower()
        url_lower = raw_url.lower().split("?")[0]
        is_image = (
            type_str == "image"
            or type_str.startswith("image/")
            or url_lower.endswith((".png", ".jpg", ".jpeg", ".gif", ".webp", ".heic", ".bmp"))
        )
        raw_items.append((item, raw_url if is_image else None))

    # Fan out inlining in parallel. The helper's TTL cache makes repeats free.
    inline_targets = [u for _, u in raw_items if u]
    if inline_targets:
        with ThreadPoolExecutor(max_workers=min(8, len(inline_targets))) as pool:
            inlined = dict(zip(inline_targets, pool.map(lambda u: to_inline_data_url(u), inline_targets)))
        for item, src in raw_items:
            if src:
                preview = inlined.get(src)
                if preview:
                    item["previewDataUrl"] = preview

    return [item for item, _ in raw_items]


def attach_media_to_post(post_id: str, media_urls: list[str], updated_by: str) -> None:
    """Set or replace media URLs on a post."""
    get_db().collection("posts").document(post_id).update({
        "content.mediaUrls": media_urls,
        "updatedAt": SERVER_TIMESTAMP,
        "updatedBy": updated_by,
    })


def get_post_metrics_history(
    post_id: str,
    *,
    days: int | None = None,
) -> list[dict[str, Any]] | None:
    """Read the per-day metrics_history snapshots for a single post.

    Each snapshot row holds the *cumulative lifetime totals* of the post as of
    that day. The returned list is sorted ascending by date and also includes
    a `deltas` field per platform showing what was earned ON that day vs the
    previous snapshot.

    Returns None if the post doesn't exist, or [] if the post has no history yet.
    """
    db = get_db()
    post_ref = db.collection("posts").document(post_id)
    if not post_ref.get().exists:
        return None

    history_q = post_ref.collection("metrics_history").order_by("date")
    if days is not None:
        from datetime import date as _date, timedelta as _timedelta
        cutoff = (_date.today() - _timedelta(days=max(1, int(days)) - 1)).strftime("%Y-%m-%d")
        history_q = history_q.where(filter=FieldFilter("date", ">=", cutoff))

    raw_rows: list[dict[str, Any]] = []
    for doc in history_q.stream():
        d = doc.to_dict() or {}
        raw_rows.append({
            "date": d.get("date") or doc.id,
            "platforms": d.get("platforms") or {},
            "recordedAt": _timestamp_to_iso(d.get("recordedAt")),
        })

    # Compute per-day deltas vs the previous row, per platform.
    # Lifetime totals are stored cumulatively, so deltas = engagement on that day.
    def _diff(today: dict[str, Any], yesterday: dict[str, Any]) -> dict[str, int]:
        out: dict[str, int] = {}
        for k in ("likes", "comments", "shares", "impressions", "saves", "clicks", "reach", "bookmarks"):
            t = today.get(k)
            if t is None:
                continue
            y = yesterday.get(k) or 0
            out[k] = max(0, (t or 0) - y)
        return out

    rows: list[dict[str, Any]] = []
    prev_platforms: dict[str, dict[str, Any]] = {}
    for row in raw_rows:
        platforms = row["platforms"] or {}
        deltas: dict[str, dict[str, int]] = {}
        for platform_name, today_metrics in platforms.items():
            yesterday_metrics = prev_platforms.get(platform_name, {}) or {}
            deltas[platform_name] = _diff(today_metrics or {}, yesterday_metrics)
        rows.append({
            "date": row["date"],
            "cumulative": platforms,
            "deltas": deltas,
            "recordedAt": row["recordedAt"],
        })
        prev_platforms = platforms

    return rows


def get_media_by_id(media_id: str) -> dict[str, Any] | None:
    """Retrieve a single media item by ID."""
    from app.storage.firebase_storage import ensure_firebase_token, to_inline_data_url

    doc = get_db().collection("media").document(media_id).get()
    if not doc.exists:
        return None
    data = doc.to_dict() or {}
    raw_url = data.get("url", "")
    item: dict[str, Any] = {
        "id": doc.id,
        "url": ensure_firebase_token(raw_url),
        "name": data.get("name", ""),
        "type": data.get("type", ""),
        "size": data.get("size", 0),
        "workspaceId": data.get("workspaceId", ""),
        "source": data.get("source", ""),
        "uploadedAt": _timestamp_to_iso(data.get("uploadedAt")),
    }
    if (item["type"] or "").lower() == "image":
        inline = to_inline_data_url(raw_url)
        if inline:
            item["previewDataUrl"] = inline
    return item


def delete_media_item(media_id: str) -> None:
    """Delete a media item from Firestore."""
    get_db().collection("media").document(media_id).delete()
