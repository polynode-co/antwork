"""Per-platform post settings, settable over MCP the way the composer sets them.

A post carries its platform settings in `platformMetadata[accountId]`, the map
the web composer writes (`buildPlatformMetadata` in
`src/hooks/use-post-editor.ts`) and every publisher reads. This module is the
MCP side of that map: which keys exist per platform, what values each takes,
and the schema the post card renders its settings panel from. Keeping the
schema here, rather than in the iframe, means the card and the model are told
the same thing by the same code.

TikTok is deliberately split out. TikTok requires the creator to pick the
audience themselves, per post, from the options its `creator_info` returns, and
forbids preselecting it. The model choosing on the user's behalf is exactly
what that rule forbids, so `normalize(..., actor="model")` refuses TikTok keys
and only the card's own call (`set_tiktok_post_options`, a person clicking)
writes them.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit

# Mirrors src/lib/platforms/youtube/categories.ts. `test_platform_options.py`
# fails when the ids drift.
YOUTUBE_CATEGORIES: list[dict[str, str]] = [
    {"value": "1", "label": "Film & Animation"},
    {"value": "2", "label": "Autos & Vehicles"},
    {"value": "10", "label": "Music"},
    {"value": "15", "label": "Pets & Animals"},
    {"value": "17", "label": "Sports"},
    {"value": "19", "label": "Travel & Events"},
    {"value": "20", "label": "Gaming"},
    {"value": "22", "label": "People & Blogs"},
    {"value": "23", "label": "Comedy"},
    {"value": "24", "label": "Entertainment"},
    {"value": "25", "label": "News & Politics"},
    {"value": "26", "label": "Howto & Style"},
    {"value": "27", "label": "Education"},
    {"value": "28", "label": "Science & Technology"},
    {"value": "29", "label": "Nonprofits & Activism"},
]

TITLE_MAX = 100

# Pinterest's cap on a pin's destination `link` (API v5 POST /v5/pins). Mirrors
# PIN_LINK_MAX in src/lib/platforms/pinterest/pin-link.ts.
PIN_LINK_MAX = 2048

# One entry per field: `type` is enum | bool | text. `default` is what the
# publisher does when the key is absent, shown so the card never implies a
# choice was made that was not.
_FIELDS: dict[str, list[dict[str, Any]]] = {
    "instagram": [
        {
            "key": "publishType",
            "label": "Publish as",
            "type": "enum",
            "options": [
                {"value": "timeline", "label": "Feed post"},
                {"value": "story", "label": "Story"},
            ],
            "default": "timeline",
        },
        {
            "key": "postToGrid",
            "label": "Also show Reels on the profile grid",
            "type": "bool",
            "default": False,
        },
    ],
    # Facebook Pages: a story is one photo or one video, published through the
    # Page Stories API (src/lib/platforms/facebook/story.ts). Its text is not shown.
    "facebook": [
        {
            "key": "publishType",
            "label": "Publish as",
            "type": "enum",
            "options": [
                {"value": "timeline", "label": "Feed post"},
                {"value": "story", "label": "Story"},
            ],
            "default": "timeline",
        },
    ],
    "pinterest": [
        {
            "key": "pinTitle",
            "label": "Pin title",
            "type": "text",
            "maxLength": TITLE_MAX,
            "placeholder": "Optional",
        },
        {
            # Where a click on the pin goes. `format: url` is checked by
            # `_check`; the card renders it as any text field.
            "key": "pinLink",
            "label": "Destination link",
            "type": "text",
            "format": "url",
            "maxLength": PIN_LINK_MAX,
            "placeholder": "https://…",
        },
    ],
    "youtube": [
        {
            "key": "privacyStatus",
            "label": "Visibility",
            "type": "enum",
            "options": [
                {"value": "public", "label": "Public"},
                {"value": "unlisted", "label": "Unlisted"},
                {"value": "private", "label": "Private"},
            ],
            "default": "public",
        },
        {
            "key": "title",
            "label": "Video title",
            "type": "text",
            "maxLength": TITLE_MAX,
            "placeholder": "Defaults to the first 100 characters of the post",
        },
        {
            "key": "categoryId",
            "label": "Category",
            "type": "enum",
            "options": YOUTUBE_CATEGORIES,
            "default": "22",
        },
        {
            "key": "madeForKids",
            "label": "Made for kids",
            "type": "bool",
            "default": None,
        },
    ],
}

TIKTOK_KEYS = (
    "privacyLevel",
    "allowComments",
    "allowDuet",
    "allowStitch",
    "brandedContent",
    "brandOrganic",
    "aiGenerated",
)

# Interactions and the creator_info flag that says the creator switched each
# one off. All opt-in: TikTok's guidelines say none may be checked by default,
# so the publisher reads an absent key as off.
_TIKTOK_INTERACTIONS = (
    ("allowComments", "commentDisabled", "comments"),
    ("allowDuet", "duetDisabled", "Duet"),
    ("allowStitch", "stitchDisabled", "Stitch"),
)

# Disclosure flags are only written when true, matching `buildPlatformMetadata`:
# the publisher reads an absent key as false.
_TIKTOK_TRUE_ONLY = ("brandedContent", "brandOrganic", "aiGenerated")


def fields_for(platform: str) -> list[dict[str, Any]]:
    """The settings the card offers for a platform. Empty when there are none."""
    return _FIELDS.get((platform or "").lower(), [])


def current_values(post: dict) -> dict[str, Any]:
    """This post's own settings, for its account, as stored."""
    metadata = post.get("platformMetadata") or {}
    if not isinstance(metadata, dict):
        return {}
    values = metadata.get(post.get("accountId") or "") or {}
    return dict(values) if isinstance(values, dict) else {}


def describe(post: dict) -> dict[str, Any] | None:
    """The `platformOptions` block the post card renders. None when not applicable."""
    platform = (post.get("platform") or "").lower()
    fields = fields_for(platform)
    if not fields and platform != "tiktok":
        return None
    return {
        "platform": platform,
        "fields": fields,
        "values": current_values(post),
    }


def normalize(platform: str, options: Any) -> dict[str, Any]:
    """Validate model-supplied settings into a `platformMetadata` patch.

    Returns `{"patch": {...}}` or `{"error": ...}`. Unknown keys are refused,
    not dropped: a model that thinks it set a YouTube title and was silently
    ignored would tell the user it had.
    """
    platform = (platform or "").lower()
    if options is None:
        return {"patch": {}}
    if not isinstance(options, dict):
        return {"error": "platform_options must be an object of setting → value."}
    if not options:
        return {"patch": {}}

    if platform == "tiktok":
        return {
            "error": "tiktok_settings_need_the_creator",
            "message": (
                "TikTok settings cannot be set from here: TikTok requires the account "
                "owner to choose them per post. Tell the user to open the TikTok "
                "settings on the post card (or the post at antwork.io) and choose."
            ),
        }

    fields = {f["key"]: f for f in fields_for(platform)}
    if not fields:
        return {"error": f"platform_options does not apply to {platform or 'this'} posts: it has no settings."}

    patch: dict[str, Any] = {}
    for key, value in options.items():
        field = fields.get(key)
        if field is None:
            return {
                "error": (
                    f"Unknown {platform} setting {key!r}. "
                    f"Valid settings: {', '.join(sorted(fields))}."
                )
            }
        problem = None if value is None else _check(field, value)
        if problem:
            return {"error": problem}
        if isinstance(value, str):
            # An emptied text field clears the setting rather than storing "".
            value = value.strip() or None
        patch[key] = value
    return {"patch": patch}


def normalize_tiktok(creator_info: dict, options: dict) -> dict[str, Any]:
    """Validate the card's TikTok choices against this creator's options.

    Same rules the composer enforces (`validation-bar.tsx`): the audience must
    be one TikTok offered, comments cannot be allowed when the creator has
    switched them off, and branded content cannot be private.
    """
    privacy = options.get("privacyLevel")
    offered = creator_info.get("privacyLevelOptions") or []
    if not privacy or privacy not in offered:
        return {"error": "Choose who can see this video from the options TikTok offers."}
    patch: dict[str, Any] = {"privacyLevel": privacy}

    for key, disabled_flag, label in _TIKTOK_INTERACTIONS:
        allowed = options.get(key)
        if allowed is None:
            continue
        if not isinstance(allowed, bool):
            return {"error": f"{key} must be true or false."}
        if allowed and creator_info.get(disabled_flag):
            return {"error": f"This TikTok account has {label} turned off."}
        patch[key] = allowed

    for key in _TIKTOK_TRUE_ONLY:
        value = options.get(key)
        if value is not None and not isinstance(value, bool):
            return {"error": f"{key} must be true or false."}
        # Explicit None so a switched-off flag is removed, not left set.
        patch[key] = True if value else None

    if patch.get("brandedContent") and privacy == "SELF_ONLY":
        return {"error": "Branded content can't be private. Pick a wider audience."}
    return {"patch": patch}


def _check(field: dict[str, Any], value: Any) -> str | None:
    key = field["key"]
    kind = field["type"]
    if kind == "bool":
        return None if isinstance(value, bool) else f"{key} must be true or false."
    if kind == "enum":
        allowed = [o["value"] for o in field["options"]]
        return None if value in allowed else f"{key} must be one of: {', '.join(allowed)}."
    if kind == "text":
        if not isinstance(value, str):
            return f"{key} must be text."
        limit = field.get("maxLength")
        if limit and len(value.strip()) > limit:
            return f"{key} is {len(value.strip())} characters; the limit is {limit}."
        if field.get("format") == "url" and value.strip() and not _is_web_url(value.strip()):
            return f"{key} must be a full web address starting with https:// (or http://)."
        return None
    return f"{key} cannot be set."


def _is_web_url(value: str) -> bool:
    """Same rule as `pinLinkProblem` in pin-link.ts: http(s) with a dotted host."""
    try:
        parts = urlsplit(value)
    except ValueError:
        return False
    host = parts.hostname or ""
    return parts.scheme in ("http", "https") and "." in host and not any(c.isspace() for c in host)
