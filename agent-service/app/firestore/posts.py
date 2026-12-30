"""Posts Firestore operations."""

from __future__ import annotations

import logging
from typing import Any

from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db
from .ids import is_document_id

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

    if not is_document_id(post_id):
        return None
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


def get_posts_replacing(post_id: str, workspace_id: str) -> list[dict[str, Any]]:
    """The posts a web-app send created in place of the draft `post_id`.

    The composer sends a loaded draft as fresh posts and deletes the draft;
    each new post stores the draft ids it replaced (`replacesPostIds`). Lets
    get_post answer an AI still holding the old id with where it went.
    """
    docs = (
        get_db()
        .collection("posts")
        .where(filter=FieldFilter("replacesPostIds", "array_contains", post_id))
        .limit(10)
        .stream()
    )
    out: list[dict[str, Any]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        if data.get("workspaceId") != workspace_id or data.get("deletedAt"):
            continue
        out.append({
            "postId": doc.id,
            "platform": data.get("platform", ""),
            "accountId": data.get("accountId"),
            "status": data.get("status", ""),
            "scheduledFor": _timestamp_to_iso(data.get("scheduledFor")),
        })
    return out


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


def is_first_publish(workspace_id: str, published_ids: list[str]) -> bool:
    """Whether `published_ids` are the workspace's only published posts and it has no routine.

    The moment Autopilot is first offered (decided 2026-11-10, #2640). Two
    reads at most: published posts limited to one more than were just
    published, and a `.limit(1)` existence check on `routines`.
    """
    return only_published(workspace_id, published_ids) and not workspace_has_routine(workspace_id)


def only_published(workspace_id: str, published_ids: list[str]) -> bool:
    """Whether `published_ids` are the workspace's only published posts: its first publish.

    The moment both first-publish offers start from: Autopilot (with no
    routine, `is_first_publish`) and a second network (#3626, decided by
    Next.js, `second-network-offer.ts`). `onlyPublished` in
    `src/lib/routines/autopilot-offer.ts` is the web's copy. One read, limited
    to one more than were just published.
    """
    if not published_ids:
        return False
    published = (
        get_db()
        .collection("posts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("status", "==", "published"))
        .limit(len(published_ids) + 1)
        .stream()
    )
    ids = set(published_ids)
    return not any(doc.id not in ids for doc in published)


def workspace_has_routine(workspace_id: str) -> bool:
    """Whether the workspace has a routine (Autopilot is on). One `.limit(1)` read."""
    routines = (
        get_db()
        .collection("routines")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .limit(1)
        .stream()
    )
    return any(True for _ in routines)


RECENT_FAILURE_WINDOW_S = 3 * 24 * 3600
RECENT_FAILURE_LIMIT = 5


def get_recent_failed_posts(workspace_id: str) -> list[dict[str, Any]]:
    """Posts in the workspace that failed to publish in the last three days.

    A scheduled post fails while its owner is in another conversation, so the
    next tool call is where the model can tell them. At most
    RECENT_FAILURE_LIMIT, newest first, on the (workspaceId, status,
    updatedAt desc) index: an empty answer bills one read.
    """
    import datetime as _dt

    since = _dt.datetime.now(_dt.timezone.utc) - _dt.timedelta(seconds=RECENT_FAILURE_WINDOW_S)
    docs = (
        get_db()
        .collection("posts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("status", "==", "failed"))
        .where(filter=FieldFilter("updatedAt", ">=", since))
        .order_by("updatedAt", direction="DESCENDING")
        .limit(RECENT_FAILURE_LIMIT)
        .stream()
    )
    out: list[dict[str, Any]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        platform = data.get("platform") or ""
        status = (data.get("platformStatus") or {}).get(platform) or {}
        item: dict[str, Any] = {
            "id": doc.id,
            "platform": platform,
            "failedAt": _timestamp_to_iso(data.get("updatedAt")),
        }
        advice = status.get("actionableAdvice") if isinstance(status, dict) else None
        if advice:
            item["advice"] = advice
        if data.get("ourSideFailure"):
            item["autoRetrying"] = True
        waiting = _waiting_until(data)
        if waiting:
            item["waitingUntil"] = waiting
        out.append(item)
    return out


YOUTUBE_QUOTA_RETRY_WINDOW_S = 3 * 24 * 3600
# LinkedIn's share limit: one send 24 hours after the refusal, plus a few hourly runs.
LINKEDIN_SHARE_LIMIT_RETRY_WINDOW_S = 30 * 3600
_WAITING_WINDOWS_S = {
    "youtube_upload_quota": YOUTUBE_QUOTA_RETRY_WINDOW_S,
    "linkedin_share_limit": LINKEDIN_SHARE_LIMIT_RETRY_WINDOW_S,
}


def _waiting_until(data: dict[str, Any]) -> str | None:
    """When a held post goes out, as ISO.

    The Python twin of `waitingUntil` (src/lib/posts/our-side-failure.ts): a
    YouTube upload refused by, or held back for the paid reserve of, our
    project's daily allowance, or a LinkedIn post refused for the member's
    daily share limit (#3628), is stored `failed` but is waiting, and the
    hourly retry sends it after `retryAfter` while inside its window.
    """
    if data.get("status") != "failed":
        return None
    mark = data.get("ourSideFailure")
    if not isinstance(mark, dict) or mark.get("kind") not in _WAITING_WINDOWS_S:
        return None
    window_s = _WAITING_WINDOWS_S[mark["kind"]]
    retry_after = mark.get("retryAfter")
    if not hasattr(retry_after, "timestamp"):
        return None
    import time as _time

    at = retry_after.timestamp()
    first_at = mark.get("firstAt")
    if hasattr(first_at, "timestamp") and max(_time.time(), at) - first_at.timestamp() > window_s:
        return None
    return _timestamp_to_iso(retry_after)


def get_media_by_id(media_id: str) -> dict[str, Any] | None:
    """Retrieve a single media item by ID. Plain URL, no inline thumbnail."""
    from app.storage.firebase_storage import ensure_firebase_token

    if not is_document_id(media_id):
        return None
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


_CORE_METRIC_FIELDS = ("likes", "comments", "shares", "impressions")
# Kept in step with CUMULATIVE_METRIC_FIELDS in
# src/lib/platforms/common/metrics-fetch.ts.
_OPTIONAL_METRIC_FIELDS = (
    "saves", "clicks", "reach", "bookmarks",
    "linkClicks", "profileVisits", "follows", "watchTimeSeconds", "quotes",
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
