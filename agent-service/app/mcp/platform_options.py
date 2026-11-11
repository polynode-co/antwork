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

from app.mcp.platform_rules import _RULES

# The field table lives in the web app's `platform-rules.json` (`postSettings`),
# read here from its generated copy, so `describe` and the Next.js drafts route
# (`describePlatformOptions` in src/lib/posts/draft-input.ts) show the same
# settings. One entry per field: `type` is enum | bool | text | url | tags (a
# list of strings, `maxLength` their total) | thread | captions (YouTube caption
# tracks, `[{language, name?, srt}]`, shown here without their text). `default`
# is what the publisher does when the key is absent, shown so the model never
# implies a choice was made that was not.
_SETTINGS: dict[str, Any] = _RULES["postSettings"]
_FIELDS: dict[str, list[dict[str, Any]]] = _SETTINGS["fields"]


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
    values = current_values(post)
    if isinstance(values.get("captions"), list):
        # The tracks' text stays on the post; a read shows what is there.
        values["captions"] = [
            {
                "language": c.get("language"),
                **({"name": c["name"]} if c.get("name") else {}),
                "bytes": len(c["srt"].encode()) if isinstance(c.get("srt"), str) else 0,
            }
            for c in values["captions"]
            if isinstance(c, dict)
        ]
    return {
        "platform": platform,
        "fields": fields,
        "values": values,
    }


