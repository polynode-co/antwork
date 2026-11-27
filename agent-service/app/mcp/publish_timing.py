"""How long a publish still in progress needs, and what the model does meanwhile.

publish_post waits about 25 seconds for the platform. A call can come back `pending`, and agents then polled get_post or list_posts again and again within minutes. A video on Instagram, YouTube or TikTok is
processed by the platform for minutes, so a poll every few seconds only spends
calls. The pending answer and get_post on a post still publishing now say when
one check is worth making.

The figures are typical end-to-end times from the moment the publish started,
by platform and media kind, rounded up: an estimate to wait on, not a promise.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from urllib.parse import unquote, urlparse

#: Seconds a publish usually takes end to end: (text, image, video).
_TYPICAL_SECONDS: dict[str, tuple[int, int, int]] = {
    "instagram": (60, 60, 240),
    "youtube": (300, 300, 300),
    "tiktok": (180, 180, 180),
    "threads": (45, 60, 180),
    "facebook": (30, 45, 180),
    "linkedin": (30, 45, 180),
    "pinterest": (30, 45, 180),
    "x": (30, 45, 120),
}
_DEFAULT_SECONDS = (30, 45, 120)

#: Extra per image past the first: carousels publish item by item.
_PER_EXTRA_IMAGE = 15

#: Threads checks its carousel items' status together instead of sleeping a
#: fixed 10 s on each (#3490), so an extra image costs little more than its
#: container create.
_PER_EXTRA_IMAGE_BY_PLATFORM = {"threads": 5}

#: Never ask for a check sooner than this; the platform has not answered yet.
_MIN_CHECK_SECONDS = 30

#: Past this since publishing started, the post is slow, not merely processing.
_SLOW_AFTER_SECONDS = 15 * 60
_SLOW_CHECK_SECONDS = 600

#: Past this a `scheduled` post whose time has passed is stuck, which the
#: health check's stuck-scheduled detector handles; no hint is given.
_STUCK_AFTER_SECONDS = 6 * 60 * 60

_VIDEO_EXTENSIONS = (".mp4", ".mov", ".m4v", ".webm", ".avi", ".mkv", ".mpeg", ".mpg", ".3gp")


def _is_video(url: Any) -> bool:
    if not isinstance(url, str):
        return False
    path = unquote(urlparse(url).path).lower()
    return path.endswith(_VIDEO_EXTENSIONS)


def typical_publish_seconds(post: dict[str, Any]) -> int:
    """End-to-end seconds a publish of this post usually takes."""
    platform = str(post.get("platform") or "").lower()
    text_s, image_s, video_s = _TYPICAL_SECONDS.get(platform, _DEFAULT_SECONDS)
    media = [u for u in (post.get("mediaUrls") or []) if isinstance(u, str)]
    if any(_is_video(u) for u in media) or platform in ("youtube", "tiktok"):
        return video_s
    if media:
        per_extra = _PER_EXTRA_IMAGE_BY_PLATFORM.get(platform, _PER_EXTRA_IMAGE)
        return image_s + per_extra * (len(media) - 1)
    return text_s


def _parse(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        # error-reporting: log-only — an unreadable time means no hint, not a failure.
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def pending_publish_hint(post: dict[str, Any], *, elapsed_seconds: float) -> dict[str, Any]:
    """`checkAfterSeconds` and `nextStep` for a post publishing for `elapsed_seconds`."""
    if elapsed_seconds >= _SLOW_AFTER_SECONDS:
        return {
            "checkAfterSeconds": _SLOW_CHECK_SECONDS,
            "nextStep": (
                "This publish is taking longer than usual. Antwork keeps trying on its own and marks the post "
                "failed, with the reason, if the platform refuses it. Do not call publish_post again. Tell the "
                f"user it is still going out, and check once with get_post in {_SLOW_CHECK_SECONDS // 60} minutes. "
                "Report an issue only if it has not published or failed by then."
            ),
        }
    wait = max(int(typical_publish_seconds(post) - elapsed_seconds), _MIN_CHECK_SECONDS)
    return {
        "checkAfterSeconds": wait,
        "nextStep": (
            "Still publishing: it finishes on its own (the platform is processing it). Do not call "
            "publish_post again, and do not poll. Tell the user it is going out, then check once with "
            f"get_post(post_id) after about {wait} seconds (checkAfterSeconds) for the live URL. "
            f"{NOT_STUCK}"
        ),
    }


#: 2026-11-23: an AI read `status: scheduled` on an 8-image Threads carousel
#: 33 s and 83 s into its publish, past the hint beside it, and filed a
#: report_issue that it was stuck; it went live 55 s before the report (#3258).
NOT_STUCK = (
    "It is not stuck: do not report an issue or retry before that time; a carousel or video can take a few minutes."
)


def mark_publishing(post: dict[str, Any], now: datetime | None = None, *, with_next_step: bool = True) -> bool:
    """Show a post still going out as `status: "publishing"`, with when it started and when to check.

    The stored status stays `scheduled` until the platform answers; a reader
    saw that word and took the post for one that never started (#3258). True
    when the post was marked.
    """
    elapsed = publishing_since(post, now)
    if elapsed is None:
        return False
    hint = pending_publish_hint(post, elapsed_seconds=elapsed)
    post["status"] = "publishing"
    post["publishing"] = True
    post["publishingStartedAt"] = post.get("scheduledFor")
    post["checkAfterSeconds"] = hint["checkAfterSeconds"]
    if with_next_step:
        post["nextStep"] = hint["nextStep"]
    return True


def publishing_since(post: dict[str, Any], now: datetime | None = None) -> float | None:
    """Seconds since this post started publishing, or None when it is not publishing.

    A post is publishing while it is `scheduled`, its time has come, and its
    platform has not answered success (between attempts a retry keeps it
    `scheduled` with the last failure recorded; it is still going out).
    """
    if post.get("status") != "scheduled":
        return None
    started = _parse(post.get("scheduledFor"))
    if started is None:
        return None
    now = now or datetime.now(timezone.utc)
    elapsed = (now - started).total_seconds()
    if elapsed < 0 or elapsed > _STUCK_AFTER_SECONDS:
        return None
    platform = str(post.get("platform") or "")
    statuses = post.get("platformStatus")
    entry = statuses.get(platform) if isinstance(statuses, dict) else None
    if isinstance(entry, dict) and entry.get("status") == "success":
        return None
    return elapsed
