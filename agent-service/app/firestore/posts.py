"""Posts Firestore operations."""

from __future__ import annotations

import logging
import math
from datetime import datetime, timezone
from typing import Any

from google.cloud.firestore_v1 import DELETE_FIELD, SERVER_TIMESTAMP, ArrayUnion
from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db

logger = logging.getLogger(__name__)

# Process-local memo: workspaces we've already confirmed have no media docs
# missing `uploadedAt`. Lets `get_workspace_media` skip the fallback scan
# after the first hit so a busy workspace doesn't pay for it on every
# listing. Cache lives for the process lifetime; a fresh worker pays
# the scan once.
_media_uploaded_at_clean: set[str] = set()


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


def get_published_posts_for_account(
    workspace_id: str,
    account_id: str,
    platform: str,
    *,
    limit: int = 50,
) -> list[dict[str, Any]]:
    """Return posts the workspace successfully published THROUGH Antwork to a
    specific (account, platform) tuple.

    Used as a voice-analysis fallback when the platform API can't enumerate
    own posts — currently LinkedIn personal accounts (r_member_social
    closed). Single-account model: filter directly on `accountId` + the
    `platformStatus[<platform>]` success marker.
    """
    db = get_db()
    docs = (
        db.collection("posts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("accountId", "==", account_id))
        .where(filter=FieldFilter("status", "==", "published"))
        .order_by("scheduledFor", direction="DESCENDING")
        .limit(limit)
        .stream()
    )

    posts: list[dict[str, Any]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        if data.get("deletedAt"):
            continue
        status_entry = (data.get("platformStatus") or {}).get(platform)
        if not isinstance(status_entry, dict):
            continue
        if status_entry.get("status") != "success":
            continue
        if not status_entry.get("postId"):
            continue

        content = data.get("content") or {}
        text = (content.get("text") or "").strip()
        if not text:
            continue

        platform_metrics = (data.get("platformMetrics") or {}).get(platform) or {}
        posts.append({
            "text": text,
            "publishedAt": _timestamp_to_iso(data.get("scheduledFor")),
            "metrics": platform_metrics.get("metrics") or {},
        })
    return posts


# Statuses this module may write directly. Drafts are free and have no Next.js
# endpoint of their own; everything else is a commitment routed through the app.
_DIRECT_WRITABLE_STATUSES = frozenset({"draft"})
_COMMITTING_STATUSES = frozenset({"scheduled", "published"})


def create_draft_post(
    *,
    workspace_id: str,
    owner_id: str,
    text: str,
    account_id: str,
    platform: str,
    hashtags: list[str] | None = None,
    goal: str | None = None,
    voice: str | None = None,
    post_focus: str | None = None,
    scheduled_for: datetime | None = None,
    media_urls: list[str] | None = None,
    user_tags: list[dict] | None = None,
    campaign_id: str | None = None,
    platform_metadata: dict[str, dict[str, Any]] | None = None,
) -> str:
    """Create a single-account draft post in Firestore. Returns the new document ID.

    A post binds to exactly one social account via top-level `accountId` +
    `platform` fields. The legacy `platforms[]` mirror is no longer written.
    """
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
        "accountId": account_id,
        "platform": platform,
        "status": "draft",
        "scheduledFor": scheduled_for or datetime.now(timezone.utc),
        "createdAt": SERVER_TIMESTAMP,
        "updatedAt": SERVER_TIMESTAMP,
        # Provenance for the Next.js publish worker, which runs later from a
        # Cloud Task with only this document to go on and otherwise cannot tell
        # an LLM-authored post from a composer one. Mirrors `createdVia` in
        # src/app/api/posts/create/route.ts.
        "createdVia": "mcp",
    }

    if campaign_id:
        doc_data["campaignId"] = campaign_id
    if goal:
        doc_data["goal"] = goal
    if voice:
        doc_data["voice"] = voice
    if post_focus:
        doc_data["postFocus"] = post_focus
    if platform_metadata:
        # Keyed by account ID, the shape every Next.js publisher reads.
        doc_data["platformMetadata"] = platform_metadata

    _, doc_ref = db.collection("posts").add(doc_data)
    return doc_ref.id


def update_post(
    *,
    post_id: str,
    updated_by: str,
    text: str | None = None,
    hashtags: list[str] | None = None,
    goal: str | None = None,
    status: str | None = None,
    scheduled_for: str | None = None,
    account_id: str | None = None,
    platform: str | None = None,
    campaign_id: str | None = None,
    platform_metadata_patch: dict[str, dict[str, Any]] | None = None,
) -> None:
    """Update an existing post. Single-account model — `account_id` rebinds
    the post to a different social account; `platform` re-derives the bound
    platform name to match.
    """
    db = get_db()
    update_data: dict[str, Any] = {
        "updatedAt": SERVER_TIMESTAMP,
        "updatedBy": updated_by,
    }

    if account_id is not None:
        update_data["accountId"] = account_id
    if platform is not None:
        update_data["platform"] = platform
    if campaign_id is not None:
        update_data["campaignId"] = campaign_id
    # Field-level merge, so setting a Pinterest board leaves the composer's
    # other settings for that account (pin title, etc.) in place. Account IDs
    # are Firestore doc IDs and never contain a dot.
    # A None value clears the setting, so the publisher falls back to its
    # default rather than reading an explicit null.
    for acc, fields in (platform_metadata_patch or {}).items():
        for key, value in fields.items():
            update_data[f"platformMetadata.{acc}.{key}"] = (
                DELETE_FIELD if value is None else value
            )

    if text is not None:
        update_data["content.text"] = text
    if hashtags is not None:
        update_data["content.hashtags"] = hashtags
    if goal is not None:
        update_data["goal"] = goal
    if status is not None:
        # Only drafts may be written from here. `scheduled` and `published` are
        # commitments that consume plan quota, and the quota lives in one place
        # server-side (src/lib/posts/commit-post.ts). This path wrote them
        # straight to Firestore, which bypassed the limit entirely and — when no
        # reschedule was needed — also skipped minting the Cloud Task, leaving a
        # post that showed as scheduled and never published.
        if status not in _DIRECT_WRITABLE_STATUSES:
            raise ValueError(
                f"Cannot write status {status!r} directly. Committing statuses "
                f"({', '.join(sorted(_COMMITTING_STATUSES))}) must go through the "
                "Next.js schedule-post / publish-post endpoints so plan quota is "
                "enforced and a Cloud Task is minted."
            )
        update_data["status"] = status
    if scheduled_for is not None:
        update_data["scheduledFor"] = datetime.fromisoformat(scheduled_for)

    db.collection("posts").document(post_id).update(update_data)


def delete_post(post_id: str) -> None:
    """Delete a post by ID."""
    get_db().collection("posts").document(post_id).delete()


def get_workspace_media(
    workspace_id: str,
    *,
    media_type: str | None = None,
    limit: int = 50,
    cursor_id: str | None = None,
) -> tuple[list[dict[str, Any]], str | None]:
    """Retrieve media from the workspace media library.

    Each item carries its plain download URL and nothing inline. Items used to
    carry `previewDataUrl`, a base64 thumbnail for the MCP-App media picker,
    and it was the largest payload the server produced: one prd `list_media`
    call on 2026-08-30 inlined 48 thumbnails totalling 1.5 MB. The picker is
    gone, so the field is neither built nor passed through. Older media docs
    still store one, unused (Pinterest video covers come from an attached image
    or a keyframe), and a listing does not return it.

    Returns `(items, next_cursor_id)`. `next_cursor_id` is the doc ID of the
    last ORDERED item when the ordered page is full (i.e. more pages exist),
    otherwise None.

    `cursor_id` is the document ID returned as the previous page's last item
    — the query resumes after that doc in the `uploadedAt DESC` ordering.
    A stale or cross-workspace cursor is silently ignored (no items skipped)
    rather than erroring; callers can keep paginating safely after the
    library mutates.

    Implementation note: Firestore's `order_by("uploadedAt")` silently
    excludes docs that lack the field. Legacy media docs (or any future
    write path that forgets the field) would therefore never appear in the
    listing. On the first page we run an additional un-ordered query and
    fold in any docs the ordered query missed; we also fire a
    backfill write so the next call's ordered query picks them up.
    """
    from concurrent.futures import ThreadPoolExecutor

    from app.storage.firebase_storage import ensure_firebase_token

    db = get_db()
    base_query = db.collection("media").where(filter=FieldFilter("workspaceId", "==", workspace_id))

    if media_type:
        base_query = base_query.where(filter=FieldFilter("type", "==", media_type))

    ordered_query = base_query.order_by("uploadedAt", direction="DESCENDING")

    if cursor_id:
        # Resume from a known doc id. We fetch the snapshot first because
        # `start_after` needs the snapshot's full order_by field state (just
        # the uploadedAt value, in our case) — passing the raw id would not
        # cooperate with the DESCENDING uploadedAt order.
        try:
            cursor_doc = db.collection("media").document(cursor_id).get()
            if cursor_doc.exists:
                cursor_data = cursor_doc.to_dict() or {}
                if cursor_data.get("workspaceId") == workspace_id:
                    ordered_query = ordered_query.start_after(cursor_doc)
        except Exception:
            # error-reporting: log-only — a bad cursor (deleted doc, transient
            # read failure) falls through to page 1 rather than breaking
            # pagination.
            pass

    ordered_query = ordered_query.limit(limit)
    ordered_docs = list(ordered_query.stream())

    # Compute pagination cursor from the ordered set BEFORE we splice in any
    # uploadedAt-less docs. The next page resumes in the ordered stream.
    next_cursor = ordered_docs[-1].id if len(ordered_docs) == limit else None

    docs: list = list(ordered_docs)

    # First-page fallback: pull docs the ordered query couldn't see because
    # they're missing `uploadedAt`. Cap at 500 so a pathologically large
    # workspace doesn't pay an unbounded scan; in practice missing-field
    # docs are leftover data and shouldn't exceed a handful. Skipped once
    # the process has confirmed this workspace is clean.
    if not cursor_id and workspace_id not in _media_uploaded_at_clean:
        seen_ids = {d.id for d in ordered_docs}
        extras: list = []
        for doc in base_query.limit(500).stream():
            if doc.id in seen_ids:
                continue
            data = doc.to_dict() or {}
            if data.get("uploadedAt"):
                # The ordered query would have included this one; the only
                # reason to be here is a true missing-field doc.
                continue
            extras.append(doc)

        if not extras:
            # No backfill needed and the scan completed — remember so the
            # next listing skips it.
            _media_uploaded_at_clean.add(workspace_id)

        if extras:
            # Fire-and-forget backfill so future ordered queries pick these
            # up without needing the fallback. Use `createdAt` if present,
            # otherwise the server's current time — better an approximate
            # timestamp than perpetual invisibility.
            def _backfill(snapshot) -> None:
                data = snapshot.to_dict() or {}
                stamp = data.get("createdAt") or SERVER_TIMESTAMP
                try:
                    snapshot.reference.update({"uploadedAt": stamp})
                except Exception as e:
                    # error-reporting: log-only — the backfill is opportunistic
                    # and retries on the next listing.
                    logger.warning(
                        "get_workspace_media: failed to backfill uploadedAt on %s: %s",
                        snapshot.id, e,
                    )

            with ThreadPoolExecutor(max_workers=min(4, len(extras))) as pool:
                list(pool.map(_backfill, extras))

            # Surface them in the current response too — appended after the
            # ordered items, since semantically they have no timestamp to
            # interleave by. They'll re-sort on the next call once the
            # fire-and-forget backfill above lands.
            docs.extend(extras)

    items: list[dict[str, Any]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        items.append({
            "id": doc.id,
            "url": ensure_firebase_token(data.get("url", "")),
            "name": data.get("name", ""),
            "type": data.get("type", ""),
            "size": data.get("size", 0),
            "uploadedAt": _timestamp_to_iso(data.get("uploadedAt")),
        })

    return items, next_cursor


def append_media_to_post(post_id: str, media_url: str | list[str], updated_by: str) -> None:
    """Add media URLs to a post, keeping what is already attached.

    For `add_media` and the upload endpoint. The upload paths used to call
    `attach_media_to_post([url])`, which REPLACES the list, so uploading a
    second image for a carousel silently dropped the first. ArrayUnion appends
    atomically and skips a URL that is already there, so two uploads landing
    together cannot overwrite each other.
    """
    urls = [media_url] if isinstance(media_url, str) else list(media_url)
    get_db().collection("posts").document(post_id).update({
        "content.mediaUrls": ArrayUnion(urls),
        "updatedAt": SERVER_TIMESTAMP,
        "updatedBy": updated_by,
    })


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
    """Read the per-day engagement snapshots for a single post.

    Each snapshot row holds the *cumulative lifetime totals* of the post as of
    that day. The returned list is sorted ascending by date and also includes
    a `deltas` field per platform showing what was earned ON that day vs the
    previous snapshot.

    Source is the top-level `post_metric_snapshots` collection, one document per
    (post, platform, day). It replaced the `posts/{id}/metrics_history`
    subcollection, which the PostHog Firebase warehouse source could not sync —
    it reads collections, and a subcollection is only reachable by
    collection-group query. Rows are regrouped by date here so the shape this
    function returns is unchanged.

    Returns None if the post doesn't exist, or [] if the post has no history yet.
    """
    db = get_db()
    post_ref = db.collection("posts").document(post_id)
    if not post_ref.get().exists:
        return None

    # The whole history, not just the window. A post has at most ~30 rows per
    # platform, and the row BEFORE the window is what the window's first day
    # diffs against — filtering in the query made that day diff against zero,
    # which booked the post's entire lifetime as one day of engagement.
    history_q = (
        db.collection("post_metric_snapshots")
        .where(filter=FieldFilter("postId", "==", post_id))
        .order_by("date")
    )
    cutoff: str | None = None
    if days is not None:
        from datetime import timedelta as _timedelta

        # UTC, like the `date` the refresh service writes. Local `date.today()`
        # shifted the window by a day for half of every evening.
        today_utc = datetime.now(timezone.utc).date()
        cutoff = (today_utc - _timedelta(days=max(1, int(days)) - 1)).strftime("%Y-%m-%d")

    _METRIC_KEYS = _CORE_METRIC_FIELDS + _OPTIONAL_METRIC_FIELDS

    # One row per (platform, date) upstream; one entry per date here.
    by_date: dict[str, dict[str, Any]] = {}
    for doc in history_q.stream():
        d = doc.to_dict() or {}
        date_key = d.get("date")
        platform = d.get("platform")
        if not date_key or not platform:
            continue
        # Backfilled readings for a platform the post no longer publishes to.
        # History, not this post's engagement — the web series skips them too.
        if d.get("isBoundPlatform") is False:
            continue
        entry = by_date.setdefault(
            date_key,
            {
                "date": date_key,
                "platforms": {},
                "meta": {},
                "recordedAt": _timestamp_to_iso(d.get("recordedAt")),
            },
        )
        # Absent rather than zero when the platform does not report a field —
        # the storage layer leaves those keys off on purpose.
        entry["platforms"][platform] = {
            k: d[k] for k in _METRIC_KEYS if isinstance(d.get(k), (int, float)) and not isinstance(d.get(k), bool)
        }
        entry["meta"][platform] = {
            "ageDays": d.get("ageDays"),
            "rebased": [f for f in (d.get("rebasedFields") or []) if isinstance(f, str)],
            "degraded": [f for f in (d.get("degradedFields") or []) if isinstance(f, str)],
        }

    raw_rows: list[dict[str, Any]] = [by_date[k] for k in sorted(by_date)]

    def _days_between(a: str, b: str) -> int | None:
        try:
            return (datetime.strptime(b, "%Y-%m-%d") - datetime.strptime(a, "%Y-%m-%d")).days
        except ValueError:
            # error-reporting: log-only — a malformed stored date only costs
            # the `spanDays` hint; the delta itself is still computed.
            return None

    # Per-day deltas vs the previous row, per platform. Lifetime totals are
    # stored cumulatively, so a delta is what was earned since that row —
    # which is more than one day when the cadence tiers skipped some
    # (`spanDays`). Same rules as the daily rollup:
    #   - no earlier row: the value counts only for a post under 2 days old;
    #     an older post's first row is its lifetime, not a day, so `None`.
    #   - a rebased field changed meaning: no delta (`None`).
    #   - an optional field the earlier row did not have (link clicks on a
    #     post published before they were collected): its first value is the
    #     post's lifetime, not a day, so `None`.
    def _diff(
        today: dict[str, Any],
        yesterday: dict[str, Any] | None,
        meta: dict[str, Any],
    ) -> dict[str, int | None]:
        out: dict[str, int | None] = {}
        rebased = set(meta.get("rebased") or [])
        age = meta.get("ageDays")
        for k in _METRIC_KEYS:
            t = today.get(k)
            if t is None:
                continue
            if k in rebased:
                out[k] = None
            elif yesterday is None:
                out[k] = t if isinstance(age, (int, float)) and age < 2 else None
            elif k in _OPTIONAL_METRIC_FIELDS and yesterday.get(k) is None:
                out[k] = None
            else:
                out[k] = max(0, t - (yesterday.get(k) or 0))
        return out

    rows: list[dict[str, Any]] = []
    prev_by_platform: dict[str, tuple[str, dict[str, Any]]] = {}
    for row in raw_rows:
        platforms = row["platforms"] or {}
        deltas: dict[str, dict[str, int | None]] = {}
        span: dict[str, int] = {}
        unreadable: dict[str, list[str]] = {}
        shown: dict[str, Any] = {}
        withheld_by_platform: dict[str, list[str]] = {}
        for platform_name, today_metrics in platforms.items():
            meta = row["meta"].get(platform_name) or {}
            prev = prev_by_platform.get(platform_name)
            deltas[platform_name] = _diff(today_metrics or {}, prev[1] if prev else None, meta)
            if prev:
                gap = _days_between(prev[0], row["date"])
                if gap and gap > 1:
                    span[platform_name] = gap
            withheld = never_measured_fields(
                platform_name,
                {"metrics": today_metrics or {}, "degradedFields": meta.get("degraded") or []},
            )
            carried = [f for f in (meta.get("degraded") or []) if f not in withheld]
            if carried:
                unreadable[platform_name] = carried
            # A copy for display: the raw row stays the baseline for tomorrow's
            # diff, while the withheld placeholder is shown as null, not 0.
            shown[platform_name] = dict(today_metrics or {})
            if withheld:
                withheld_by_platform[platform_name] = withheld
                for f in withheld:
                    shown[platform_name][f] = None
                    deltas[platform_name][f] = None
            prev_by_platform[platform_name] = (row["date"], today_metrics or {})
        if cutoff is not None and row["date"] < cutoff:
            continue
        out_row: dict[str, Any] = {
            "date": row["date"],
            "cumulative": shown,
            "deltas": deltas,
            "recordedAt": row["recordedAt"],
        }
        if span:
            out_row["spanDays"] = span
        if unreadable:
            # Carried forward from an earlier read; their delta is 0 by
            # construction, not because nothing happened.
            out_row["unreadableFields"] = unreadable
        if withheld_by_platform:
            # Never released by the platform (see `never_measured_fields`).
            out_row["awaitingPermissionFields"] = withheld_by_platform
        rows.append(out_row)

    return rows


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


def find_posts_using_media(workspace_id: str, media_url: str) -> list[dict[str, Any]]:
    """Posts in this workspace that have this file attached.

    MATCHED ON THE STORAGE PATH, NOT THE URL. The library document stores
    `...file.mp4?alt=media` while a post stores the same file as
    `...file.mp4?alt=media&token=<uuid>` — `ensure_firebase_token` adds the
    token on read, and posts keep the tokenised form. So an equality or
    `array_contains` comparison finds nothing, every time, for every file. A
    guard that always answers "not attached" is worse than no guard: it reads
    as a safety check and is a no-op.

    Queried by `workspaceId` alone and filtered in memory, deliberately. That
    is a single-field query on an auto-indexed field, so it needs no composite
    index — and this repo has already had a composite index that existed in
    `firestore.indexes.json` but not in the project, which took `list_media`
    down in production for a real user on 2026-08-30.

    Best-effort: on failure it returns [] and the caller proceeds. Blocking a
    deletion because a lookup broke would be the wrong trade — the storage blob
    survives a deleted library document either way.
    """
    from google.cloud.firestore_v1.base_query import FieldFilter

    if not workspace_id or not media_url:
        return []

    target = media_url.split("?")[0]
    using: list[dict[str, Any]] = []
    try:
        docs = (
            get_db()
            .collection("posts")
            .where(filter=FieldFilter("workspaceId", "==", workspace_id))
            .stream()
        )
        for doc in docs:
            data = doc.to_dict() or {}
            urls = (data.get("content") or {}).get("mediaUrls") or []
            if any(str(u).split("?")[0] == target for u in urls):
                using.append(
                    {
                        "id": doc.id,
                        "status": data.get("status", ""),
                        "scheduledFor": _timestamp_to_iso(data.get("scheduledFor")),
                    }
                )
    except Exception:
        # error-reporting: log-only — this is a pre-delete safety lookup. A
        # failure degrades to the previous behaviour (delete proceeds), and
        # refusing every deletion because Firestore hiccuped would be worse.
        logger.warning("find_posts_using_media failed for workspace %s", workspace_id)
        return []
    return using


def find_media_reuse_on_account(
    account_id: str, exclude_post_id: str, media_urls: list[str]
) -> list[dict[str, Any]]:
    """The account's other scheduled or published posts carrying any of these files.

    Instagram has demoted reposted media since 2026-04-30: the same image or
    video going out twice on one account reads as unoriginal, and stops being
    recommended. Matched on the storage path, for the reason
    `find_posts_using_media` spells out.

    Queried by `accountId` alone and filtered in memory, so it needs no
    composite index. Best-effort: on failure it returns [] — this feeds a
    warning, never a refusal.
    """
    from google.cloud.firestore_v1.base_query import FieldFilter

    targets = {str(u).split("?")[0] for u in media_urls if u}
    if not account_id or not targets:
        return []

    reused: list[dict[str, Any]] = []
    try:
        docs = (
            get_db()
            .collection("posts")
            .where(filter=FieldFilter("accountId", "==", account_id))
            .stream()
        )
        for doc in docs:
            if doc.id == exclude_post_id:
                continue
            data = doc.to_dict() or {}
            if data.get("deletedAt") or data.get("status") not in ("scheduled", "published"):
                continue
            urls = (data.get("content") or {}).get("mediaUrls") or []
            if any(str(u).split("?")[0] in targets for u in urls):
                reused.append(
                    {
                        "id": doc.id,
                        "status": data.get("status", ""),
                        "scheduledFor": _timestamp_to_iso(data.get("scheduledFor")),
                    }
                )
    except Exception:
        # error-reporting: log-only — a lookup behind an advisory warning. A
        # failure means no warning, which is what the post had before.
        logger.warning("find_media_reuse_on_account failed for account %s", account_id)
        return []
    return reused


def delete_media_item(media_id: str) -> None:
    """Delete a media item from Firestore."""
    get_db().collection("media").document(media_id).delete()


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


def get_media_durations_by_url(workspace_id: str, urls: list[str]) -> dict[str, float]:
    """Map each URL to the video length recorded on its library doc.

    The counterpart of `get_media_types_by_url`, and it exists for the same
    reason: the publish guards need a fact about the file that the URL does not
    carry. Length is measured once at upload (the browser reads it in the
    composer, ffprobe reads it here) and stored as `durationSeconds`, so
    enforcing a platform's duration cap costs one indexed query rather than a
    download.

    Best-effort, and the failure direction is deliberate. A URL with no library
    doc, or a file uploaded before duration capture existed, is simply absent
    from the result — and an absent duration never blocks a publish. Any
    Firestore failure returns what was gathered so far, for the same reason: a
    lookup that fell over must not turn into a refusal.
    """
    found: dict[str, float] = {}
    if not workspace_id or not urls:
        return found

    db = get_db()
    # Firestore `in` takes at most 30 values per query.
    unique = list(dict.fromkeys(u for u in urls if u))
    for start in range(0, len(unique), 30):
        chunk = unique[start:start + 30]
        try:
            query = (
                db.collection("media")
                .where(filter=FieldFilter("workspaceId", "==", workspace_id))
                .where(filter=FieldFilter("url", "in", chunk))
            )
            for doc in query.stream():
                data = doc.to_dict() or {}
                url = data.get("url")
                seconds = data.get("durationSeconds")
                if not isinstance(url, str) or not isinstance(seconds, (int, float)):
                    continue
                if isinstance(seconds, bool):
                    continue
                value = float(seconds)
                if math.isfinite(value) and value > 0:
                    found[url] = value
        except Exception:
            # error-reporting: log-only — degrades to "length unknown", which is
            # a state the guard already handles by letting the post through.
            logger.warning("get_media_durations_by_url failed for %s", workspace_id, exc_info=False)
            return found

    return found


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
