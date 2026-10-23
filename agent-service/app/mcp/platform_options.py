"""Per-platform post settings, settable over MCP the way the composer sets them.

A post carries its platform settings in `platformMetadata[accountId]`, the map
the web composer writes (`buildPlatformMetadata` in
`src/hooks/use-post-editor.ts`) and every publisher reads. This module is the
MCP side of that map: which keys exist per platform and what values each
takes, so the model is told what it can set.

TikTok is deliberately split out. TikTok requires the creator to pick the
audience themselves, per post, from the options its `creator_info` returns, and
forbids preselecting it. The model choosing on the user's behalf is exactly
what that rule forbids, so `normalize` refuses TikTok keys and only the web
composer (a person choosing) writes them.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlparse

from app.mcp.platform_rules import _RULES

# The field table lives in the web app's `platform-rules.json` (`postSettings`),
# read here from its generated copy, so `describe` and the Next.js drafts route
# (`describePlatformOptions` in src/lib/posts/draft-input.ts) show the same
# settings. One entry per field: `type` is enum | bool | text | url. `default`
# is what the publisher does when the key is absent, shown so the model never
# implies a choice was made that was not.
_SETTINGS: dict[str, Any] = _RULES["postSettings"]
_FIELDS: dict[str, list[dict[str, Any]]] = _SETTINGS["fields"]

TITLE_MAX: int = _SETTINGS["titleMaxLength"]
# Pinterest's cap on a pin's `link`.
PINTEREST_LINK_MAX: int = _SETTINGS["pinterestLinkMaxLength"]

# Mirrors src/lib/platforms/youtube/categories.ts. `test_platform_options.py`
# fails when the ids drift.
YOUTUBE_CATEGORIES: list[dict[str, str]] = next(
    f["options"] for f in _FIELDS["youtube"] if f["key"] == "categoryId"
)

# Keys that are actions rather than stored settings. `newBoardName` creates a
# board on the Pinterest account and binds the post to it: the composer's
# "Create board" dialog, over MCP. The name is not written to
# `platformMetadata`; the new board's id is, as `boardId`.
NEW_BOARD_KEY = "newBoardName"
_ACTION_KEYS: dict[str, tuple[str, ...]] = {
    platform: tuple(keys) for platform, keys in _SETTINGS["actionKeys"].items()
}


def fields_for(platform: str) -> list[dict[str, Any]]:
    """The settings a platform offers. Empty when there are none."""
    return _FIELDS.get((platform or "").lower(), [])


def current_values(post: dict) -> dict[str, Any]:
    """This post's own settings, for its account, as stored."""
    metadata = post.get("platformMetadata") or {}
    if not isinstance(metadata, dict):
        return {}
    values = metadata.get(post.get("accountId") or "") or {}
    return dict(values) if isinstance(values, dict) else {}


def describe(post: dict) -> dict[str, Any] | None:
    """The `platformOptions` block on post results. None when not applicable."""
    platform = (post.get("platform") or "").lower()
    fields = fields_for(platform)
    if not fields and platform != "tiktok":
        return None
    return {
        "platform": platform,
        "fields": fields,
        "values": current_values(post),
    }


def normalize(platform: str, options: Any, *, allow_actions: bool = False) -> dict[str, Any]:
    """Validate model-supplied settings into a `platformMetadata` patch.

    Returns `{"patch": {...}}` or `{"error": ...}`. Unknown keys are refused,
    not dropped: a model that thinks it set a YouTube title and was silently
    ignored would tell the user it had.

    With `allow_actions` (update_post only), a Pinterest `newBoardName` comes
    back beside the patch as `{"patch": ..., "newBoardName": name}` for the
    caller to create. update_post is the tool declared as reaching the
    platform; create_post saves a draft and touches no platform.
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
                "TikTok settings are not set on a draft: TikTok requires the user to "
                "choose them for each post as it is sent. Ask the user each choice when "
                "they want it out; publish_post and schedule_post take the answers as "
                "`tiktok_settings`."
            ),
        }

    fields = {f["key"]: f for f in fields_for(platform)}
    if not fields:
        return {"error": f"platform_options does not apply to {platform or 'this'} posts: it has no settings."}

    patch: dict[str, Any] = {}
    new_board: str | None = None
    for key, value in options.items():
        if key in _ACTION_KEYS.get(platform, ()):
            if not allow_actions:
                return {
                    "error": (
                        f"{key} is accepted by update_post, once the draft exists: "
                        "creating a board is a change on Pinterest, which create_post "
                        "does not make."
                    )
                }
            if value is None:
                continue
            if not isinstance(value, str) or not value.strip():
                return {"error": f"{key} must be the name of the board to create."}
            new_board = value.strip()
            continue
        field = fields.get(key)
        if field is None:
            return {
                "error": (
                    f"Unknown {platform} setting {key!r}. "
                    f"Valid settings: {', '.join(sorted([*fields, *_ACTION_KEYS.get(platform, ())]))}."
                )
            }
        problem = None if value is None else _check(field, value)
        if problem:
            return {"error": problem}
        if isinstance(value, str):
            # An emptied text field clears the setting rather than storing "".
            value = value.strip() or None
        patch[key] = value
    if new_board:
        return {"patch": patch, NEW_BOARD_KEY: new_board}
    return {"patch": patch}


def _check(field: dict[str, Any], value: Any) -> str | None:
    key = field["key"]
    kind = field["type"]
    if kind == "bool":
        return None if isinstance(value, bool) else f"{key} must be true or false."
    if kind == "enum":
        allowed = [o["value"] for o in field["options"]]
        return None if value in allowed else f"{key} must be one of: {', '.join(allowed)}."
    if kind == "url":
        if not isinstance(value, str):
            return f"{key} must be a web address."
        text = value.strip()
        if not text:
            return None
        limit = field.get("maxLength")
        if limit and len(text) > limit:
            return f"{key} is {len(text)} characters; the limit is {limit}."
        parsed = urlparse(text)
        if parsed.scheme not in ("http", "https") or "." not in (parsed.hostname or ""):
            return f"{key} must be a full web address starting with https://."
        return None
    if kind == "text":
        if not isinstance(value, str):
            return f"{key} must be text."
        limit = field.get("maxLength")
        if limit and len(value.strip()) > limit:
            return f"{key} is {len(value.strip())} characters; the limit is {limit}."
        return None
    return f"{key} cannot be set."
