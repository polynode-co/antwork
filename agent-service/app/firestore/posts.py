"""Posts Firestore operations."""

from __future__ import annotations

import logging
import math
from typing import Any

from google.cloud.firestore_v1 import SERVER_TIMESTAMP
from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db

logger = logging.getLogger(__name__)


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


def _normalize_platform_status(raw: dict[str, Any] | None) -> dict[str, Any]:
    """Flatten Firestore's `platformStatus` into a JSON-safe dict.

    Single-account posts have exactly one publish result per platform — flat
    `{status, postId?, publishedUrl?, errorMessage?, actionableAdvice?}`. We
    also tolerate the legacy bare-string shape (`"success"` / `"failed"`)
    that pre-migration dev docs may still have.
    """
    if not raw:
        return {}
    out: dict[str, Any] = {}
    for platform, entry in raw.items():
        if isinstance(entry, dict):
            normalized: dict[str, Any] = {}
            status = entry.get("status")
            if status:
                normalized["status"] = status
            for k in ("postId", "publishedUrl", "errorMessage", "actionableAdvice"):
                v = entry.get(k)
                if v:
                    normalized[k] = v
            out[platform] = normalized
        else:
            out[platform] = {"status": str(entry)}
    return out


def _sort_key(data: dict[str, Any]) -> float:
    """`scheduledFor` as a sortable number, for the campaign path's Python sort."""
    value = data.get("scheduledFor")
    seconds = getattr(value, "timestamp", None)
    if callable(seconds):
        try:
            return float(seconds())
        except (TypeError, ValueError, OSError):
            # error-reporting: log-only — an unset or malformed scheduledFor
            # sorts last. Nothing to fix in our code; the caller still gets
            # the post.
            return 0.0
    return 0.0


def get_workspace_posts(
    workspace_id: str,
    *,
    limit: int = 50,
    status: str | None = None,
    campaign_id: str | None = None,
) -> list[dict[str, Any]]:
    """Retrieve recent posts for a workspace.

    Includes the bound mediaUrls (with Firebase tokens), so a caller can link
    attached media without a `get_post` round-trip.

    `campaign_id` retrieves one fan-out: the N posts a single send produced.
    It deliberately queries on `campaignId` ALONE and applies the workspace
    check in Python. Adding `workspaceId` and the `scheduledFor` ordering to
    the query would need a composite index, and an index this file declares
    but `firestore.indexes.json` does not is what aborts the next deploy. A
    campaign is a handful of documents, so sorting them here costs nothing.
    """
    from app.storage.firebase_storage import ensure_firebase_token

    db = get_db()

    if campaign_id:
        query = db.collection("posts").where(filter=FieldFilter("campaignId", "==", campaign_id))
        if status:
            query = query.where(filter=FieldFilter("status", "==", status))
        docs = [d for d in query.stream() if (d.to_dict() or {}).get("workspaceId") == workspace_id]
        docs.sort(key=lambda d: _sort_key(d.to_dict() or {}), reverse=True)
        docs = docs[:limit]
    else:
        query = db.collection("posts").where(
            filter=FieldFilter("workspaceId", "==", workspace_id)
        )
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

        metrics, _ = summarize_platform_metrics(platform_metrics, data.get("platform"))

        raw_media = content.get("mediaUrls") or []
        media_urls = [ensure_firebase_token(u) for u in raw_media]

        # Surface the live-post URL so a caller can link the post on the
        # platform without a separate get_post round-trip.
        # Single-account posts have exactly one platformStatus entry; pull
        # publishedUrl from there when the platform reported success.
        platform = data.get("platform", "")
        platform_status = (data.get("platformStatus") or {}).get(platform)
        published_url: str | None = None
        if isinstance(platform_status, dict) and platform_status.get("status") == "success":
            pu = platform_status.get("publishedUrl")
            if isinstance(pu, str) and pu:
                published_url = pu

        posts.append({
            "id": doc.id,
            "workspaceId": data.get("workspaceId", ""),
            "text": content.get("text", ""),
            "accountId": data.get("accountId"),
            "platform": platform,
            "campaignId": data.get("campaignId"),
            "status": data.get("status", ""),
            "scheduledFor": _timestamp_to_iso(data.get("scheduledFor")),
            "publishedUrl": published_url,
            "goal": data.get("goal", ""),
            "hashtags": content.get("hashtags", []),
            "mediaUrls": media_urls,
            "metrics": metrics,
        })

    # Surface scheduled posts first with the closest publish soonest. Firestore
    # returns scheduledFor DESC, which puts farthest-future scheduled posts on
    # top — the opposite of what users (and the agent) expect when scanning
    # what's about to go live. Other statuses keep newest-first.
    groups: dict[str, list[dict[str, Any]]] = {
        "scheduled": [], "draft": [], "published": [], "failed": [],
    }
    other: list[dict[str, Any]] = []
    for p in posts:
        s = p.get("status") or ""
        if s in groups:
            groups[s].append(p)
        else:
            other.append(p)
    groups["scheduled"].sort(key=lambda p: p.get("scheduledFor") or "")
    for s in ("draft", "published", "failed"):
        groups[s].sort(key=lambda p: p.get("scheduledFor") or "", reverse=True)
    other.sort(key=lambda p: p.get("scheduledFor") or "", reverse=True)
    return (
        groups["scheduled"]
        + groups["draft"]
        + groups["published"]
        + groups["failed"]
        + other
    )


def get_post_by_id(post_id: str) -> dict[str, Any] | None:
    """Retrieve a single post by ID.

    Media is returned as plain URLs only. There used to be a `mediaPreviews`
    list of base64 thumbnails beside them, built for the MCP-App iframes:
    building it fetched every attachment (and ran ffmpeg for a video), and two
    images made an `update_post` result 184K characters. Nothing renders an
    iframe any more, so a post result carries no inline bytes at all.
    """
    from app.storage.firebase_storage import ensure_firebase_token

    doc = get_db().collection("posts").document(post_id).get()
    if not doc.exists:
        return None

    data = doc.to_dict() or {}
    if data.get("deletedAt"):
        return None
    content = data.get("content") or {}
    platform_metrics = data.get("platformMetrics") or {}
    platform_status = data.get("platformStatus") or {}

    metrics, per_platform_metrics = summarize_platform_metrics(
        platform_metrics, data.get("platform")
    )

    return {
        "id": doc.id,
        "workspaceId": data.get("workspaceId", ""),
        "text": content.get("text", ""),
        "accountId": data.get("accountId"),
        "platform": data.get("platform", ""),
        "campaignId": data.get("campaignId"),
        "status": data.get("status", ""),
        "scheduledFor": _timestamp_to_iso(data.get("scheduledFor")),
        "goal": data.get("goal", ""),
        "hashtags": content.get("hashtags", []),
        "userTags": content.get("userTags") or [],
        "mediaUrls": [ensure_firebase_token(u) for u in (content.get("mediaUrls") or [])],
        "metrics": metrics,
        "platformMetrics": per_platform_metrics,
        "metricsUpdatedAt": _timestamp_to_iso(data.get("metricsUpdatedAt")),
        "publishedAt": _timestamp_to_iso(data.get("publishedAt")),
        "platformStatus": _normalize_platform_status(platform_status),
        # Per-account platform settings (TikTok privacy and disclosure,
        # Pinterest board, YouTube visibility). Needed by the publish guards:
        # without it every TikTok post reads as having no privacy setting and
        # is refused, including the ones where the user chose in the composer.
        "platformMetadata": data.get("platformMetadata") or {},
        "createdAt": _timestamp_to_iso(data.get("createdAt")),
        "updatedAt": _timestamp_to_iso(data.get("updatedAt")),
    }


def workspace_has_posts(workspace_id: str) -> bool:
    """Whether the workspace has ever had a post, at the cost of ONE read.

    An existence check, not a count: `.limit(1)` on the single-field
    `workspaceId` index bills one document read whether it matches or not.
    Any status counts, drafts included. Deleted posts are gone (`delete_post`
    is a hard delete); a `deletedAt` doc only exists inside a soft-deleted
    workspace, which never resolves for a tool call.
    """
    docs = (
        get_db()
        .collection("posts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .limit(1)
        .stream()
    )
    return any(True for _ in docs)


def get_media_by_id(media_id: str) -> dict[str, Any] | None:
    """Retrieve a single media item by ID. Plain URL, no inline thumbnail."""
    from app.storage.firebase_storage import ensure_firebase_token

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
    return item


def get_media_types_by_url(workspace_id: str, urls: list[str]) -> dict[str, str]:
    """Map each URL to the media type recorded on its library doc.

    The publish guards classify media by reading the file extension off the
    URL, which is right almost always and wrong in the case that matters: a
    video stored without a recognisable extension reads as "no video attached",
    and the guard refuses a TikTok post that is perfectly valid. Falsely
    refusing is worse than the failure the guard exists to prevent, so this
    gives the guard a second opinion drawn from what the upload actually was.

    Best-effort by design. URLs with no library doc are simply absent from the
    result, and any failure returns what was gathered so far — the caller falls
    back to extension sniffing either way.
    """
    from google.cloud.firestore_v1.base_query import FieldFilter

    found: dict[str, str] = {}
    if not workspace_id or not urls:
        return found

    db = get_db()
    # Firestore `in` takes at most 30 values per query.
    unique = list(dict.fromkeys(u for u in urls if u))
    for start in range(0, len(unique), 30):
        chunk = unique[start:start + 30]
        try:
            docs = (
                db.collection("media")
                .where(filter=FieldFilter("workspaceId", "==", workspace_id))
                .where(filter=FieldFilter("url", "in", chunk))
                .stream()
            )
            for doc in docs:
                data = doc.to_dict() or {}
                url, media_type = data.get("url"), data.get("type")
                if url and media_type:
                    found[url] = str(media_type).lower()
        except Exception:
            # error-reporting: log-only — this is the fallback path's fallback.
            # The caller still has extension sniffing, so a lookup failure
            # degrades the guard rather than breaking the publish.
            logger.warning("get_media_types_by_url failed for workspace %s", workspace_id)
            return found
    return found


def _derive_media_type(url_hint: str | None, mime_type: str) -> str:
    """Return 'document', 'video', or 'image' from URL extension or MIME type."""
    lowered_url = (url_hint or "").lower().split("?")[0]
    if lowered_url.endswith(".pdf") or mime_type == "application/pdf":
        return "document"
    if mime_type.startswith("video/") or lowered_url.endswith(
        (".mp4", ".mov", ".webm", ".avi", ".m4v")
    ):
        return "video"
    return "image"


def _derive_media_name(url_hint: str | None, mime_type: str) -> str:
    """Build a display name: source URL basename if available, else upload.{ext}."""
    if url_hint:
        basename = url_hint.split("/")[-1].split("?")[0]
        if basename:
            return basename
    ext = mime_type.split("/")[-1] if "/" in mime_type else "bin"
    return f"upload.{ext}"


def register_media_record(
    workspace_id: str,
    url: str,
    *,
    mime_type: str,
    url_hint: str | None = None,
    duration_seconds: float | None = None,
) -> tuple[str, str]:
    """Write a workspace media doc and return (media_id, media_type).

    `url` is the canonical fetch URL for the stored object — typically a
    Firebase Storage download URL with token, as produced by
    `upload_from_url` or `upload_bytes_to_storage`.

    `url_hint` is the original source URL (image_url-style uploads). Used
    only to derive a sensible `name` field from the basename. For base64
    or signed-PUT uploads where there is no source URL, pass None and
    `name` falls back to `upload.{ext}`.

    Pass `duration_seconds` on video uploads to persist the clip's length as
    `durationSeconds`, which is what lets the publish guards enforce a
    platform's duration cap without downloading the file. Omit it — do NOT
    pass 0 — when the length could not be measured: an absent field reads as
    "unknown" everywhere downstream and never blocks a publish, while a 0
    would read as a real measurement.

    Type derivation prefers `url_hint` extension, then `mime_type`:
      - .pdf or application/pdf      → "document"
      - video/* or .mp4/.mov/.webm/… → "video"
      - everything else              → "image"
    """
    media_type = _derive_media_type(url_hint, mime_type)
    media_name = _derive_media_name(url_hint, mime_type)

    doc_payload: dict[str, Any] = {
        "workspaceId": workspace_id,
        "url": url,
        "name": media_name,
        "type": media_type,
        "uploadedAt": SERVER_TIMESTAMP,
    }
    if (
        media_type == "video"
        and duration_seconds is not None
        and math.isfinite(duration_seconds)
        and duration_seconds > 0
    ):
        doc_payload["durationSeconds"] = float(duration_seconds)

    _, doc_ref = get_db().collection("media").add(doc_payload)
    return doc_ref.id, media_type


_CORE_METRIC_FIELDS = ("likes", "comments", "shares", "impressions")
# Kept in step with CUMULATIVE_METRIC_FIELDS in
# src/lib/platforms/common/metrics-fetch.ts.
_OPTIONAL_METRIC_FIELDS = (
    "saves", "clicks", "reach", "bookmarks",
    "linkClicks", "profileVisits", "follows", "watchTimeSeconds",
)


# Instagram and Threads withhold views, reach, saves and shares from a token
# without the insights permission. The refresh then stores a placeholder 0 and lists the field in `degradedFields`,
# the same record a failed read leaves. The difference is the value: a failed
# read carries the last real number forward, a withheld field carries 0. Kept in
# step with `src/lib/metrics/unmeasured.ts` and `UNMEASURED_RETRY_PLATFORMS` in
# `src/lib/metrics/refresh-cadence.ts`, which the web app reads for the same
# judgement.
UNMEASURED_RETRY_PLATFORMS = ("instagram", "threads")
AWAITING_PLATFORM_PERMISSION = "awaiting_platform_permission"


def never_measured_fields(platform: str | None, pm: dict[str, Any] | None) -> list[str]:
    """Fields the platform has never released for this post, in stored order."""
    if not platform or platform not in UNMEASURED_RETRY_PLATFORMS or not isinstance(pm, dict):
        return []
    metrics = pm.get("metrics") if isinstance(pm.get("metrics"), dict) else {}
    out: list[str] = []
    for field in pm.get("degradedFields") or []:
        if not isinstance(field, str):
            continue
        value = metrics.get(field)
        if value is None or (isinstance(value, (int, float)) and not isinstance(value, bool) and value == 0):
            out.append(field)
    return out


def summarize_platform_metrics(
    platform_metrics: dict[str, Any] | None, bound_platform: str | None
) -> tuple[dict[str, Any] | None, dict[str, dict[str, Any]]]:
    """Total and per-platform metrics for one post, as the tools return them.

    Three things this used to get wrong, all of which put a number in front of
    the model that nobody measured:

    - **Every stored platform was summed.** A post moved from TikTok to
      LinkedIn keeps the TikTok entry, which nothing refreshes any more, and
      it was added into the LinkedIn total. A post with a bound `platform`
      now reads that platform only; legacy multi-platform docs (no
      `platform`) still sum, because they really did publish to each.
    - **An absent field was `or 0`.** Facebook page posts store no
      impressions and Pinterest stores no likes. Those are now `None`, and a
      total is `None` when no platform reported the field.
    - **Carried-forward values looked fresh.** `degradedFields` names
      counters the last read could not establish; the value shown is an
      older reading. It is passed through as `unreadableFields` so the model
      can say so instead of quoting it as current — the web app's metric
      cells already mark these "unreadable".
    - **A withheld field read as 0 views.** Instagram and Threads release
      views, reach, saves and shares only once Meta grants the insights
      permission; until then the stored 0 is a placeholder. Those fields are
      `None`, out of every total, and named in `unavailableFields` with the
      reason `awaiting_platform_permission`.
    """
    per_platform: dict[str, dict[str, Any]] = {}
    totals: dict[str, Any] = {}
    unreadable: set[str] = set()
    unavailable: dict[str, str] = {}

    for platform_name, pm in (platform_metrics or {}).items():
        if bound_platform and platform_name != bound_platform:
            continue
        if not pm or not isinstance(pm, dict):
            continue
        m = pm.get("metrics")
        if not m or not isinstance(m, dict):
            continue

        withheld = set(never_measured_fields(platform_name, pm))

        flat: dict[str, Any] = {}
        for field in _CORE_METRIC_FIELDS + _OPTIONAL_METRIC_FIELDS:
            value = m.get(field)
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                value = None
            # The stored 0 is the refresh's placeholder, not a reading: null,
            # and left out of the total, so it never reads as "0 views".
            if field in withheld:
                value = None
            if field in _CORE_METRIC_FIELDS or value is not None:
                flat[field] = value
            if field in _CORE_METRIC_FIELDS and value is not None:
                totals[field] = (totals.get(field) or 0) + value

        degraded = [
            f for f in (pm.get("degradedFields") or []) if isinstance(f, str) and f not in withheld
        ]
        if degraded:
            flat["unreadableFields"] = degraded
            unreadable.update(degraded)
        if withheld:
            reasons = {f: AWAITING_PLATFORM_PERMISSION for f in sorted(withheld)}
            flat["unavailableFields"] = reasons
            unavailable.update(reasons)
        fetched_at = pm.get("fetchedAt")
        if fetched_at is not None:
            flat["fetchedAt"] = _timestamp_to_iso(fetched_at)
        per_platform[platform_name] = flat

    if not per_platform:
        return None, per_platform

    summary: dict[str, Any] = {f: totals.get(f) for f in _CORE_METRIC_FIELDS}
    if unreadable:
        summary["unreadableFields"] = sorted(unreadable)
    if unavailable:
        summary["unavailableFields"] = dict(sorted(unavailable.items()))
    return summary, per_platform
