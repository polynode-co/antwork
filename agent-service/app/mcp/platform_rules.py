"""Per-platform posting rules for MCP tools, mirrored from the web app.

The web app already refuses to publish a post that a platform will reject:
`src/lib/platforms/common/media-specs.ts` (`PLATFORM_SPECS`) declares which
platforms REQUIRE media, `src/components/workspace/compose/validation-bar.tsx`
disables the publish button, and `src/app/api/posts/create/route.ts` returns a
400 before anything is written to Firestore.

The MCP surface had none of that. The host LLM could draft a text-only TikTok
post, call publish_post, get a queued response, and only learn about the
problem when the Cloud Task failed minutes later with
"TikTok requires a video or photos" — a message no one is around to read. One user hit this repeatedly within seconds and never came back.

Nothing in this module is hand-maintained. The rules load from
`platform_rules.json`, a generated copy of the web app's canonical
`src/lib/platforms/common/platform-rules.json`, so the two services cannot
disagree about what a platform accepts. Editing the rules means editing that
JSON and running `npm run platform-rules`; `test_platform_rules_sync.py` fails
the build if the copy goes stale.
"""

from __future__ import annotations

import json
from pathlib import Path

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

# The lower limit a post with media is held to (Telegram: a 1024-character
# caption against 4096 for text alone). Enforced by the Next.js engine.
PLATFORM_CAPTION_LIMITS: dict[str, int] = dict(_RULES.get("captionLimits", {}))

# The higher limit an account with a paid subscription gets (X: 25,000 with an
# X subscription, read from the account's `subscription_type`). Enforced by
# the Next.js engine per account.
PLATFORM_SUBSCRIBER_LIMITS: dict[str, int] = dict(_RULES.get("subscriberTextLimits", {}))

# The platform key set, which server.py also kept its own copy of.
VALID_PLATFORMS: frozenset[str] = frozenset(PLATFORM_MEDIA_RULES)

# Platforms that work for allowlisted testers but are not launched
# (src/lib/platforms/gated.ts). They stay valid, so a tester's own account
# drafts and publishes, but nothing an agent reads names them: the limits in
# the instructions and the "Valid:" list come from PUBLIC_PLATFORMS. Google
# Business Profile left on 2026-10-31; Slack is here from 2026-11-04.
GATED_PLATFORMS: frozenset[str] = frozenset(_RULES.get("gatedPlatforms", []))
PUBLIC_PLATFORMS: frozenset[str] = VALID_PLATFORMS - GATED_PLATFORMS


def _media_word(requires: str) -> str:
    return "a video" if requires == "video" else "an image or video"


def _chat_media_paths() -> str:
    """The ways a file reaches a draft from chat, for the model to pick from."""
    return (
        "`add_media` attaches a file to every post listed in "
        "`attach_to_post_ids` in one call."
    )


def media_first_notice(platform: str) -> dict | None:
    """Drafting-time heads-up for a platform that only publishes with media.

    Returned by `get_post_context`, read before the copy is written. Nothing
    is blocked here. One post can be drafted before the file exists: asking
    for the file first lost the draft when the user had none to hand (#2216). A series still needs its
    files, because captions with nothing attached cannot publish (2026-10-23).
    Facts, not orders: ChatGPT flags imperative tool output.
    """
    rule = PLATFORM_MEDIA_RULES.get((platform or "").lower())
    if not rule or not rule["requires"]:
        return None
    word = _media_word(rule["requires"])
    return {
        "requires": rule["requires"],
        "message": (
            f"{rule['displayName']} only publishes posts with {word}. One "
            f"post saves as a draft without {word}, and its `mediaUrl` opens "
            "it where the file is added later; the user's Antwork library "
            "(`list_media`) or the media of their recent posts may already "
            "hold it. A series of drafts with nothing attached cannot publish."
        ),
        "howToAdd": (
            "Once the draft exists, its `mediaUrl` opens it in the Antwork "
            f"composer with media open. {_chat_media_paths()}"
        ),
    }


#: `DUPLICATE_NOTE` in `src/lib/posts/published-edit-guidance.ts`.
PUBLISHED_DUPLICATE_NOTE = (
    "Creating or publishing it again in Antwork publishes a second post beside "
    "this one; it does not replace it."
)

_PUBLISHED_EDITS: dict = {k: v for k, v in (_RULES.get("publishedEdits") or {}).items() if isinstance(v, dict)}


def published_edit_guidance(platform: str, platform_post_id: str | None = None, url: str | None = None) -> dict:
    """What can still change on a live post on `platform`, and where.

    The same answer as `publishedEditGuidance` (Next.js), from the same
    `publishedEdits` rules: `canChangeInAntwork`, `manualEdit {where, how,
    url?}` and `message`.
    """
    from urllib.parse import quote

    key = (platform or "").lower()
    rule = _PUBLISHED_EDITS.get(key)
    name = (rule or {}).get("name") or key or "the platform"
    if not rule:
        manual = {"where": name, "how": "Open the post there to change it."}
        if url:
            manual["url"] = url
        return {
            "canChangeInAntwork": [],
            "manualEdit": manual,
            "message": f"This post is already live on {name}, so Antwork cannot change it. {PUBLISHED_DUPLICATE_NOTE}",
        }
    link = rule["url"].replace("{postId}", quote(platform_post_id, safe="")) if rule.get("url") and platform_post_id else url
    manual = {"where": rule["where"], "how": rule["how"]}
    if link:
        manual["url"] = link
    if "text" in rule["antwork"]:
        antwork = f"On {name} Antwork can change only the live post's text, sent alone."
    elif rule["antwork"]:
        antwork = f"On {name} Antwork can change the live post's {' and '.join(rule['antwork'])}."
    else:
        antwork = f"Antwork cannot change anything on a live {name} post."
    where = f"{rule['where']} ({link})" if link else rule["where"]
    return {
        "canChangeInAntwork": list(rule["antwork"]),
        "manualEdit": manual,
        "message": (
            f"{antwork} {'Anything else is changed in' if rule['antwork'] else 'To change it, use'} {where}: "
            f"{rule['how']} {PUBLISHED_DUPLICATE_NOTE}"
        ),
    }
