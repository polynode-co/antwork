"""Per-platform posting rules for MCP tools, mirrored from the web app.

The web app already refuses to publish a post that a platform will reject:
`src/lib/platforms/common/media-specs.ts` (`PLATFORM_SPECS`) declares which
platforms REQUIRE media, `src/components/workspace/compose/validation-bar.tsx`
disables the publish button, and `src/app/api/posts/create/route.ts` returns a
400 before anything is written to Firestore.

The MCP surface had none of that. The host LLM could draft a text-only TikTok
post, call publish_post, get a queued response, and only learn about the
problem when the Cloud Task failed minutes later with
"TikTok requires video content" — a message no one is around to read. One user hit this repeatedly within seconds and never came back.

Nothing in this module is hand-maintained. The rules load from
`platform_rules.json`, a generated copy of the web app's canonical
`src/lib/platforms/common/platform-rules.json`, so the two services cannot
disagree about what a platform accepts. Editing the rules means editing that
JSON and running `npm run platform-rules`; `test_platform_rules_sync.py` fails
the build if the copy goes stale.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from urllib.parse import unquote

# The rules themselves come from `platform_rules.json`, a generated copy of the
# web app's `src/lib/platforms/common/platform-rules.json`. Read at import from
# the file Docker placed next to this module. See
# scripts/generate-platform-rules.mjs for why
# the data is mirrored rather than shared.
_RULES = json.loads(Path(__file__).with_name("platform_rules.json").read_text())

def _derive_media_rules() -> dict[str, dict]:
    """Collapse the full media specs into the shape the publish guards need.

    This is the same three-way branch the web app's compose validation bar
    runs, expressed once instead of being hand-copied:

      None      — media optional (no media type carries `required`)
      "video"   — only a video satisfies it (a required video type and no
                  required image type): TikTok, YouTube Shorts
      "media"   — an image OR a video satisfies it (a required image type):
                  Instagram, Pinterest

    `maxVideoSeconds` rides along because the web app DOES enforce it — see
    `check_media_for_publish`. Sizes, resolutions and aspect ratios still stay
    in the JSON unprojected, because nothing enforces those.
    """
    derived: dict[str, dict] = {}
    for name, spec in _RULES["platforms"].items():
        media_types = spec["mediaTypes"]
        if media_types.get("image", {}).get("required"):
            requires = "media"
        elif media_types.get("video", {}).get("required"):
            requires = "video"
        else:
            requires = None
        derived[name] = {
            "displayName": spec["displayName"],
            "requires": requires,
            "supports": set(media_types),
            "maxTotalItems": spec["maxTotalItems"],
            "maxVideoSeconds": media_types.get("video", {}).get("maxDurationSeconds"),
            "canMixImageAndVideo": spec.get("canMixImageAndVideo", True),
            "canMixDocumentWithMedia": spec.get("canMixDocumentWithMedia", True),
            "maxVideoItems": media_types.get("video", {}).get("maxItemsPerPost"),
        }
    return derived


PLATFORM_MEDIA_RULES: dict[str, dict] = _derive_media_rules()

# Per-platform post text limits (chars). Same source as the media rules;
# this used to be a hand-copied dict in server.py carrying a "keep in sync"
# comment. Surfaced on draft tool results so the host LLM stops proposing X
# posts over 280 chars instead of guessing whether the limit applies.
PLATFORM_CHAR_LIMITS: dict[str, int] = dict(_RULES["textLimits"])

# The platform key set, which server.py also kept its own copy of.
VALID_PLATFORMS: frozenset[str] = frozenset(PLATFORM_MEDIA_RULES)

# Platforms that build a post TITLE out of the post body, and its cap. Only
# YouTube: its publisher passes post text as both snippet.title (100) and
# snippet.description (5000), so the first 100 characters silently become the
# video's title.
DERIVED_TITLE_LIMITS: dict[str, int] = dict(_RULES["derivedTitleLimits"])

# Platforms that publish a post with no text. TikTok only: its Content Posting
# API marks `post_info.title` optional, and a captionless video is a normal post.
CAPTION_OPTIONAL: frozenset[str] = frozenset(_RULES.get("captionOptional", []))

# Platforms whose post is photos OR one video, never both, with that rule
# enforced before publish. Facebook only: a Page feed post is a multi-photo
# post (`attached_media` of unpublished photo ids on /feed) or a video post on
# /videos. Mirrors `findMediaMixProblem` in media-specs.ts.
PHOTOS_OR_ONE_VIDEO: frozenset[str] = frozenset(_RULES.get("photosOrOneVideo", []))

#: Most posts one account may publish per rolling 24 hours, by owner tier
#: (`free` / `paid`) and platform. Enforced by the Next.js app
#: (`src/lib/posts/daily-cap.ts`, same source); here so `get_post_context` can
#: tell the model before it drafts.
DAILY_POST_CAPS: dict[str, dict[str, int]] = {
    tier: dict(caps) for tier, caps in _RULES.get("dailyPostCaps", {}).items()
}

#: What a platform's account has to be before its connect can succeed, as a
#: fact per platform. Instagram only: Business Login for Instagram refuses a
#: personal account on Instagram's own screen, so the user never comes back to
#: our callback to hear why. `get_connection_urls` returns these beside the
#: links so the model can say it before the user clicks.
CONNECT_REQUIREMENTS: dict[str, str] = dict(_RULES.get("connectRequirements", {}))

# Mirrors detectMediaTypeFromPath. Order matters: .gif is classified as gif,
# not image, and PDFs as document.
_VIDEO_EXTS = (".mp4", ".mov", ".avi", ".wmv", ".flv", ".webm", ".mkv", ".m4v", ".3gp")
_IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".avif", ".bmp")

# How to fix it, per requirement. Written for the model, not the user — it
# names the tools, because the failure mode we're fixing is the model
# publishing anyway rather than stopping to attach something.
#
# Host-neutral on purpose: which `add_media` source fits which client (a
# ChatGPT attachment, a sandbox file) is said once, in add_media's own
# parameter descriptions, not repeated in every refusal.
_FIX_HINT = (
    "`add_media(attach_to_post_ids=[...])` attaches media to this post; "
    "`mediaUrl` opens it in the Antwork composer with media open, where the "
    "user can add the file. Until the post has media, the platform rejects "
    "every publish."
)


def _detection_path(url: str) -> str:
    """Reduce a media URL to the path we can read an extension off.

    Firebase Storage download URLs carry the real object path percent-encoded
    in the `/o/<path>?` segment, so the extension is invisible on the raw URL.
    Mirrors what findUnsupportedMediaForPlatform + the compose bar's
    hasImageMedia/hasVideoMedia do between them.
    """
    if not url:
        return ""
    marker = "/o/"
    idx = url.find(marker)
    if idx != -1:
        rest = url[idx + len(marker):]
        path = rest.split("?", 1)[0]
    else:
        path = url.split("?", 1)[0]
    # No try/except around this, unlike the TS: decodeURIComponent throws on a
    # malformed escape, unquote leaves it verbatim instead. Same outcome the
    # TS catch produces (path used as-is, extension test still runs), without
    # a handler that can never fire.
    return unquote(path)


def detect_media_type(url: str) -> str | None:
    """Classify a media URL as image / video / gif / document, or None.

    Mirrors detectMediaTypeFromPath. Unknown types return None and are ignored
    everywhere downstream — we can't validate what we can't classify.
    """
    path = _detection_path(url).lower()
    if not path:
        return None
    if path.endswith(_VIDEO_EXTS):
        return "video"
    if path.endswith(".pdf"):
        return "document"
    if path.endswith(".gif"):
        return "gif"
    if path.endswith(_IMAGE_EXTS):
        return "image"
    return None


def classify_media(url: str, known_types: dict[str, str] | None = None) -> str | None:
    """Media type for a URL, preferring what the library recorded at upload.

    The extension is the fast path and is right for anything we stored
    ourselves. `known_types` (from `get_media_types_by_url`) covers the case it
    cannot: a file whose URL carries no usable extension. Without it the guard
    reads "no video attached" for a post that has one and refuses to publish —
    a false refusal, which is a worse outcome than the failure being guarded
    against.

    The library only distinguishes image / video / document, so a GIF recorded
    as an image stays an image here; the extension path is what tells them
    apart, and it runs first.
    """
    detected = detect_media_type(url)
    if detected:
        return detected
    recorded = (known_types or {}).get(url)
    if recorded in ("image", "video", "document", "gif"):
        return recorded
    return None


def media_rules_for(platform: str) -> dict | None:
    """Public per-platform rule block, safe to surface on a tool result.

    Includes the accepted formats and size ceilings per media type, because the
    model choosing what to attach has no other way to know them — `add_media`
    enforces Antwork's own caps (10 MB images, 100 MB video/PDF) and reports
    those, but says nothing about the platform's, which are lower in places:
    Facebook takes 4 MB images, Instagram is JPEG-only.
    """
    key = (platform or "").lower()
    rule = PLATFORM_MEDIA_RULES.get(key)
    if not rule:
        return None

    limits = {}
    for media_type, spec in _RULES["platforms"][key]["mediaTypes"].items():
        entry = {
            "maxSize": spec["maxSizeHuman"],
            "maxSizeBytes": spec["maxSizeBytes"],
            "formats": spec["extensions"],
        }
        if spec.get("maxDurationSeconds"):
            entry["maxDurationSeconds"] = spec["maxDurationSeconds"]
        limits[media_type] = entry

    return {
        "platform": platform,
        "displayName": rule["displayName"],
        "mediaRequired": rule["requires"] is not None,
        "requiredMedia": rule["requires"],
        "supportedMedia": sorted(rule["supports"]),
        "maxMediaItems": rule["maxTotalItems"],
        "limits": limits,
    }


def format_duration(seconds: float) -> str:
    """Human-friendly duration for a message: "2:20", "45s".

    Mirrors `formatDuration` in `src/lib/platforms/common/video-metadata.ts`, so
    the composer, the publisher and this guard all phrase the same refusal the
    same way.
    """
    whole = round(seconds)
    if whole < 60:
        return f"{whole}s"
    minutes, rest = divmod(whole, 60)
    return f"{minutes}:{rest:02d}"


def check_duration_seconds(platform: str, seconds: float | None) -> str | None:
    """Message when a video is longer than the platform allows, else None.

    Mirrors `checkDurationSeconds` (video-duration-check.ts), including the one
    second of slack: container durations carry rounding, and refusing a 140.02s
    clip against a 140s cap would be our arithmetic, not the platform's rule.

    `seconds` of None means we never measured it, and that never blocks. The web
    app's publisher still measures from the bytes as a backstop.
    """
    rule = PLATFORM_MEDIA_RULES.get((platform or "").lower())
    if not rule:
        return None
    max_seconds = rule.get("maxVideoSeconds")
    if not max_seconds:
        return None
    if seconds is None or not isinstance(seconds, (int, float)) or isinstance(seconds, bool):
        return None
    if not math.isfinite(seconds) or seconds <= 0:
        return None
    if seconds <= max_seconds + 1:
        return None
    return (
        f"This video is {format_duration(seconds)} long and {rule['displayName']} "
        f"accepts up to {format_duration(max_seconds)}. Trim it before publishing."
    )


def media_mix_problem(platform: str, types: list[str | None]) -> dict | None:
    """Photos with a video, two videos, or a PDF with other media, where the platform takes none of them.

    Mirrors `findMediaMixProblem` + `mediaMixMessage` (media-specs.ts), message
    included, so the composer, posts/create, the publisher and this guard all
    refuse the same post with the same sentence. A GIF counts as a photo;
    unclassifiable media is ignored. None means OK.
    """
    key = (platform or "").lower()
    rule = PLATFORM_MEDIA_RULES.get(key)
    if not rule:
        return None
    videos = sum(1 for t in types if t == "video")
    photos = sum(1 for t in types if t in ("image", "gif"))
    name = rule["displayName"]
    # A LinkedIn PDF carousel is its own post type: the publisher sends the
    # document alone, so photos or a video beside it used to vanish silently.
    documents = sum(1 for t in types if t == "document")
    if (
        "document" in rule["supports"]
        and not rule["canMixDocumentWithMedia"]
        and documents
        and (photos or videos)
    ):
        return {
            "kind": "document_and_media",
            "videoCount": videos,
            "photoCount": photos,
            "message": (
                f"{name} posts take a PDF on its own, not with photos or a video. "
                "Remove the PDF or the other media."
            ),
        }
    if key not in PHOTOS_OR_ONE_VIDEO:
        return None
    if not rule["canMixImageAndVideo"] and videos and photos:
        return {
            "kind": "photos_and_video",
            "videoCount": videos,
            "photoCount": photos,
            "message": (
                f"{name} posts take photos or one video, not both. "
                "Remove the video or the photos."
            ),
        }
    if videos > (rule.get("maxVideoItems") or 1):
        return {
            "kind": "multiple_videos",
            "videoCount": videos,
            "photoCount": photos,
            "message": (
                f"{name} posts take photos or one video, and this one has {videos} "
                "videos. Keep one video."
            ),
        }
    return None


def _requirement_message(display_name: str, requires: str) -> str:
    if requires == "video":
        return (
            f"{display_name} only publishes video posts — this post has no video "
            f"attached, so {display_name} would reject it."
        )
    return (
        f"{display_name} requires an image or video — this post has no media "
        f"attached, so {display_name} would reject it."
    )


def check_media_for_publish(
    platform: str,
    media_urls: list[str] | None,
    known_types: dict[str, str] | None = None,
    durations: dict[str, float] | None = None,
) -> dict | None:
    """Validate a post's media against its platform. None means OK.

    Returns the error payload a publish/schedule tool should hand straight back
    to the model. Four checks, all mirroring the web app:

      1. required media missing — the compose validation bar's three-way branch
         (validation-bar.tsx), which is stricter than posts/create's presence-
         only test and matches what the platform actually rejects: TikTok with
         an image attached and no video still fails (tiktok/publisher.ts:120).
      2. attached media the platform can't render at all, e.g. a PDF on X
         (findUnsupportedMediaForPlatform, enforced by posts/create).
      3. a video longer than the platform accepts, from the length recorded on
         the media doc at upload (`durations`, from get_media_durations_by_url).
         The web app enforces the same cap in `posts/create` and, as a
         backstop for media with no recorded length, inside the publishers
         themselves.
      4. photos and a video together, or two videos, on a platform whose post
         is one or the other (`photosOrOneVideo`: Facebook). The web app
         refuses it in the composer, in posts/create and in the publisher,
         which used to publish the video and drop the photos silently. Same
         `unsupported_media` code: what is attached is what the platform
         refuses; `mediaMix` says which combination.

    Deliberately NOT checked elsewhere: item counts, file sizes, resolutions and aspect
    ratios. `PLATFORM_SPECS` carries all of them but the web app's own
    validators for them (`isMediaCountValid`, `isFileSizeValid`,
    `validateImageDimensions`, `canMixMediaTypes`) are called from nowhere —
    they are dead code. Enforcing them here would make MCP refuse posts the
    web app publishes happily, which is not parity, it's a new restriction.
    `maxMediaItems` still rides along on `media_rules_for` as information.
    Duration is different, and that is why it is checked: the web app really
    does refuse on it, just far too late to help anyone.
    """
    rule = PLATFORM_MEDIA_RULES.get((platform or "").lower())
    if not rule:
        # Unknown platform: nothing to mirror, don't invent a rule.
        return None

    urls = [u for u in (media_urls or []) if isinstance(u, str) and u]
    types = [classify_media(u, known_types) for u in urls]
    display = rule["displayName"]

    requires = rule["requires"]
    if requires:
        has_video = "video" in types
        # The compose bar's hasImageMedia matches .gif too, so a GIF satisfies
        # an image requirement even though it classifies as its own type.
        has_image = "image" in types or "gif" in types
        satisfied = has_video if requires == "video" else (has_video or has_image)
        if not satisfied:
            return {
                "error": "media_required",
                "message": _requirement_message(display, requires),
                "platform": platform,
                "requiredMedia": requires,
                "attachedMedia": len(urls),
                "howToFix": _FIX_HINT,
            }

    unsupported = sorted({t for t in types if t and t not in rule["supports"]})
    if unsupported:
        return {
            "error": "unsupported_media",
            "message": (
                f"{display} does not support {', '.join(unsupported)} files. "
                "Remove the attachment or target a platform that accepts it."
            ),
            "platform": platform,
            "unsupportedTypes": unsupported,
            "supportedMedia": sorted(rule["supports"]),
        }

    mix = media_mix_problem(platform, types)
    if mix:
        return {
            "error": "unsupported_media",
            "message": mix["message"],
            "platform": platform,
            "mediaMix": mix["kind"],
            "videoCount": mix["videoCount"],
            "photoCount": mix["photoCount"],
            "howToFix": (
                "Remove the extra media with `attach_media` (pass the URLs to keep), "
                "or split it into separate posts: one with the photos, one with the "
                "video. Do NOT retry publishing as-is."
            ),
        }

    # Length, for whatever we measured at upload. An unmeasured video yields
    # None from check_duration_seconds and falls through to the publisher's own
    # check on the bytes — refusing here on a length we never read would turn a
    # parser gap into a rejected post.
    for url, media_type in zip(urls, types):
        if media_type != "video":
            continue
        too_long = check_duration_seconds(platform, (durations or {}).get(url))
        if too_long:
            return {
                "error": "video_too_long",
                "message": too_long,
                "platform": platform,
                "mediaUrl": url,
                "durationSeconds": (durations or {}).get(url),
                "maxDurationSeconds": rule.get("maxVideoSeconds"),
                "howToFix": (
                    "Trim the video and attach the shorter cut, or move this post to a "
                    "platform with a longer limit. Do NOT retry publishing as-is — the "
                    "platform rejects it every time."
                ),
            }

    return None


def derived_title_notice(
    platform: str, text: str | None, has_explicit_title: bool = False
) -> dict | None:
    """Tell the model when the platform will cut a title out of the post body.

    YouTube only. Not an error — the post publishes either way — but the model
    is the one writing the copy, and it can only open with a usable title if it
    knows the first 100 characters become one. Before this, the truncation was
    invisible on every surface we own and only visible on YouTube.

    `has_explicit_title` silences it, because the derivation it describes is
    then not happening. The post carries its own title on `platformMetadata`
    and the publisher prefers it. Without this the notice made a specific,
    quoted prediction — "it will be titled ..." — that was simply wrong.
    """
    if has_explicit_title:
        return None
    limit = DERIVED_TITLE_LIMITS.get((platform or "").lower())
    if not limit:
        return None
    trimmed = (text or "").strip()
    if len(trimmed) <= limit:
        return None
    rule = PLATFORM_MEDIA_RULES.get((platform or "").lower())
    display = rule["displayName"] if rule else platform
    return {
        "titleLimit": limit,
        "derivedTitle": trimmed[:limit],
        "message": (
            f"{display} has no separate title field — it takes the first {limit} "
            f"characters of this post as the video title, so this one will be "
            f'titled "{trimmed[:limit]}". Open with something that works as a '
            f"title, or tell the user what the title will be."
        ),
    }


def check_platform_settings_for_publish(
    platform: str, post: dict, settings_url: str | None = None
) -> dict | None:
    """Per-platform settings a post cannot publish without. None means OK.

    Only TikTok so far, and it is not a formality. TikTok requires
    `privacy_level` to be one of the options its `creator_info/query` returns
    for that specific creator, and there is no value we are allowed to assume:
    a private account is never offered PUBLIC_TO_EVERYONE, and an app that has
    not passed TikTok's audit is only offered SELF_ONLY. Their guidelines also
    require the creator to choose it themselves, from an unpreselected list,
    per post.

    The model picking on the user's behalf is exactly what the rule forbids, so
    the choice is made by a person, in the composer. `settings_url` is the post
    open there with its settings panel open; refusing with it beats dispatching
    a post TikTok will reject.
    """
    if (platform or "").lower() != "tiktok":
        return None

    metadata = post.get("platformMetadata") or {}
    account_id = post.get("accountId") or ""
    settings = metadata.get(account_id) or {} if isinstance(metadata, dict) else {}

    if settings.get("privacyLevel"):
        return None

    problem = {
        "error": "tiktok_privacy_required",
        "message": (
            "TikTok will not accept this post without an audience setting, and it has "
            "to be chosen by the account owner rather than picked for them — TikTok's "
            "rules require the choice to be made per post, from the options TikTok "
            "returns for that specific account."
        ),
        "platform": platform,
        "postId": post.get("id"),
        "howToFix": (
            "The user chooses who can see it in the Antwork composer: `settingsUrl` "
            "opens this post there with its TikTok settings open. Retrying before "
            "they have chosen fails the same way."
        ),
    }
    if settings_url:
        problem["settingsUrl"] = settings_url
    return problem


def draft_settings_notice(
    platform: str, post: dict, settings_url: str | None = None
) -> dict | None:
    """Draft-time form of `check_platform_settings_for_publish`. None = nothing to say.

    The publish-time refusal arrives two calls late. On 2026-10-08 and 10-09
    two users each drafted TikTok posts and only heard about the audience
    setting when schedule_post refused, again and again, before anyone
    told the person where to set it. Saying it in the create response lets
    the model ask in the same turn it drafts. It is a notice, not a choice:
    the setting is still the account owner's to make.
    """
    problem = check_platform_settings_for_publish(platform, post, settings_url)
    if not problem:
        return None
    notice = {
        "setting": "privacyLevel",
        "message": problem["message"],
        "howToFix": (
            "Ask the user before sending: publish_post and schedule_post answer "
            "`tiktok_choices_needed` with the creator's options, and take the user's "
            "answers as `tiktok_settings`. The user can also choose them at "
            "`settingsUrl`, this post in the Antwork composer."
        ),
        "blocksPublish": True,
    }
    if settings_url:
        notice["settingsUrl"] = settings_url
    return notice


# How an @mention behaves per platform: "handle" (the platform links @handle
# itself), "tagged" (LinkedIn: only with a user_tags entry), "none" (plain
# text: Facebook without the Page Mentioning feature, Pinterest). Mirrors
# src/lib/platforms/common/mention-rules.ts.
_MENTION_RULES: dict[str, dict] = _RULES.get("mentions", {})
_MENTION = re.compile(r"(?<![\w.])@\w[\w.]*")


def mention_linking(platform: str) -> str:
    return (_MENTION_RULES.get((platform or "").lower()) or {}).get("links", "none")


def _mentions(text: str | None) -> list[str]:
    return _MENTION.findall(text or "")


def _display(platform: str) -> str:
    rule = PLATFORM_MEDIA_RULES.get((platform or "").lower())
    return rule["displayName"] if rule else (platform or "The platform")


def mention_limit_problem(platform: str, text: str | None) -> dict | None:
    """Refusal when the text has more @mentions than the platform takes (Instagram: 20)."""
    limit = (_MENTION_RULES.get((platform or "").lower()) or {}).get("maxPerPost")
    count = len(_mentions(text))
    if not limit or count <= limit:
        return None
    return {
        "error": "too_many_mentions",
        "message": (
            f"{_display(platform)} allows {limit} @mentions per caption and this "
            f"post has {count}. Remove {count - limit} with update_post."
        ),
        "platform": platform,
    }


def draft_mention_notice(platform: str, text: str | None, user_tags: list[dict] | None = None) -> dict | None:
    """What the @mentions in a draft will do on its platform, when it is not obvious.

    None when there are none, or when every one links by itself.
    """
    found = _mentions(text)
    if not found:
        return None
    over = mention_limit_problem(platform, text)
    if over:
        return {"message": over["message"], "blocksPublish": True}
    linking = mention_linking(platform)
    if linking == "none":
        return {
            "message": (
                f"@mentions publish as plain text on {_display(platform)}: it does "
                "not link or notify the account. Write the name without @ if that "
                "reads better."
            )
        }
    if linking == "tagged":
        aliases = [
            str(alias).lower()
            for tag in (user_tags or [])
            if isinstance(tag, dict)
            for alias in (tag.get("username"), tag.get("handle"))
            if alias
        ]
        untagged = [m for m in found if not any(a.startswith(m[1:].lower()) for a in aliases)]
        if untagged:
            return {
                "message": (
                    f"On LinkedIn, {', '.join(untagged)} will publish as plain text: a "
                    "mention links only with a user_tags entry. For a company pass "
                    '[{"company": "<its LinkedIn Page URL>"}]; people can only be '
                    "tagged when they are the user's own connected accounts."
                )
            }
    return None


def check_text_for_publish(platform: str, text: str | None) -> dict | None:
    """Refuse to dispatch a post with no copy, or with more @mentions than the
    platform takes (Instagram: 20). None means OK.

    Mirrors the web app's `isTextRequired`: the compose bar, `createPosts` and
    the publish route all refuse empty text on every platform except the
    caption-optional ones (TikTok). The publish route 400s and stamps
    `platformStatus.<platform>` with a failure, which via MCP arrives as a Cloud
    Task failure rather than an answer, so catch it here.
    """
    if (text or "").strip():
        return mention_limit_problem(platform, text)
    if (platform or "").lower() in CAPTION_OPTIONAL:
        return None
    rule = PLATFORM_MEDIA_RULES.get((platform or "").lower())
    display = rule["displayName"] if rule else (platform or "The platform")
    return {
        "error": "text_required",
        "message": (
            f"This post has no text. {display} rejects empty posts — write the "
            "copy with update_post before publishing or scheduling."
        ),
        "platform": platform,
    }


def draft_media_notice(platform: str, media_urls: list[str] | None) -> dict | None:
    """Draft-time warning block, or None when the draft is already publishable.

    create_post cannot take media (media is attached afterwards), and the web
    app lets a draft exist without it too — `posts/create` only hard-fails when
    `!isDraft`. So drafting stays allowed and this rides along on the response
    instead, the same way `accountHealthWarnings` does: the model sees the
    requirement at the moment it drafts, not two tool calls later when
    publish_post refuses.
    """
    problem = check_media_for_publish(platform, media_urls)
    if not problem:
        return None
    return {
        "mediaRequirement": problem.get("requiredMedia") or problem["error"],
        "message": problem["message"],
        "howToFix": problem.get("howToFix", _FIX_HINT),
        "blocksPublish": True,
    }


def _media_word(requires: str) -> str:
    return "a video" if requires == "video" else "an image or video"


def _chat_media_paths() -> str:
    """The ways a file reaches a draft from chat, for the model to pick from."""
    return (
        "`add_media` attaches a file to every post listed in "
        "`attach_to_post_ids` in one call."
    )


def media_next_step(platform: str, media_url: str | None) -> str | None:
    """The user-facing next step for a draft that cannot publish without media.

    `draft_media_notice` already tells the model the draft is blocked, with a
    tool-by-tool fix written for the model. On 2026-10-09 a new user drafted
    Instagram posts across requests and never attached anything:
    the requirement reached the model, but nothing told it to hand the user the
    one action that unblocks it. This is that sentence, with the link to the
    post's media picker in the composer.
    """
    rule = PLATFORM_MEDIA_RULES.get((platform or "").lower())
    if not rule or not rule["requires"]:
        return None
    where = (
        f"{media_url} opens this post in the Antwork composer with media open"
        if media_url
        else "The post's `mediaUrl` opens it in the Antwork composer with media open"
    )
    return (
        f"Tell the user, in one line, that {rule['displayName']} needs "
        f"{_media_word(rule['requires'])} on this post before it can go out. "
        f"{where}. {_chat_media_paths()} "
        "Do not draft another version in the meantime."
    )


def media_first_notice(platform: str) -> dict | None:
    """Drafting-time heads-up for a platform that only publishes with media.

    Returned by `get_post_context`, so the model raises it BEFORE writing the
    copy: whether the user has the image or video ready decides whether the
    draft can go out today. Nothing is blocked here.
    """
    rule = PLATFORM_MEDIA_RULES.get((platform or "").lower())
    if not rule or not rule["requires"]:
        return None
    word = _media_word(rule["requires"])
    return {
        "requires": rule["requires"],
        "message": (
            f"{rule['displayName']} only publishes posts with {word}. Before "
            f"drafting, ask the user whether they have {word} for this post "
            "(a file, or something already in their Antwork library)."
        ),
        "howToAdd": (
            "Once the draft exists, its `mediaUrl` opens it in the Antwork "
            f"composer with media open. {_chat_media_paths()}"
        ),
    }
