"""What the AI hears when it reports a missing capability (PostHog's `get_more_tools`).

PostHog's canned reply ("we have shown you the full tool list") leaves the AI
to guess. Some asks are for things no network's API allows, so no tool will
ever do them. For those the AI
says so plainly and names where the user does it by hand (Iker, 2026-11-10,
#2638). The asks themselves are still recorded as `$mcp_missing_capability`.

Each answer is one rule: keyword patterns over the AI's `context`, and the
sentence it hears. Keep them short and true; add one when an ask repeats.
"""

from __future__ import annotations

import re

_CLOSING = (
    "Say so plainly to the user, without suggesting a workaround Antwork cannot do. "
    "What Antwork can do (the post, its media, its settings) stays available: "
    "editUrl and settingsUrl on the post open it."
)

_FALLBACK = (
    "No Antwork tool does this today, and the request has been recorded. "
    "Tell the user plainly; if the network's own app can do it, say where. "
    "What Antwork can do (the post, its media, its settings) stays available: "
    "editUrl and settingsUrl on the post open it."
)

# (patterns that must all match, answer). First match wins per topic; at most
# three topics are answered.
_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (
        (r"\b(music|song|audio|sound|track)s?\b",),
        "No network lets an app add music from its own library (Instagram Reels audio, "
        "TikTok sounds, YouTube Shorts audio): Antwork publishes the video with the audio "
        "already in the file. To use a platform sound, the user adds it in that network's "
        "app when posting from there.",
    ),
    (
        (r"\bstor(y|ies)\b", r"\b(link|sticker)s?\b"),
        "Instagram's API publishes stories without stickers, so a link sticker cannot be "
        "added through Antwork. The user adds it in the Instagram app (open the story, "
        "Stickers, Link), or the link goes in the bio.",
    ),
    (
        (r"\b(bio|biography|profile (picture|photo|name|text)|edit (the )?profile|greeting)\b",),
        "No network's API lets an app edit a profile (bio, name, picture, profile links). "
        "The user does it in the network's app: Edit profile.",
    ),
    (
        (r"\b(boost|boosting|promote|promoted|sponsor|ads?|advert\w*)\b",),
        "Boosting or promoting a post is paid advertising, outside Antwork: the network's "
        "own Boost button on the post, or Meta Ads Manager / TikTok Promote / LinkedIn "
        "Campaign Manager.",
    ),
    (
        (r"\bwhatsapp\b",),
        "A WhatsApp button on a post comes from a paid Click-to-WhatsApp ad (Meta Ads "
        "Manager) or the Facebook Page's own WhatsApp button (Page settings), not from a "
        "post. On a Google Business Profile post, Antwork's callToAction can be \"call\" "
        "or \"learn_more\" with a https://wa.me/<number> link.",
    ),
    (
        (r"\b(dm|dms|direct messages?|inbox|messenger)\b",),
        "Antwork does not read or send direct messages yet (planned after comment replies). "
        "The user answers them in the network's app.",
    ),
    (
        # 2026-11-18: Codex asked to subscribe to an Autopilot routine's
        # `routine.due` event and heard "no tool does this"; the routine
        # never ran.
        (r"\b(subscribe|subscription|routine\.due)\b", r"\b(routine|autopilot)\b"),
        "Only a ChatGPT Work chat can subscribe to Antwork's `routine.due` event; this "
        "client cannot. Switch the routine to run from this AI's own scheduled task: "
        "manage_routine(action=\"update\", routine_id=..., trigger={\"kind\": \"own_scheduler\"}), then "
        "schedule the `setup.prompt` it returns in this client, or tell the user how to.",
    ),
    (
        (r"\byoutube\b", r"\b(caption|subtitle|srt|edit (the )?(title|description)|change (the )?(title|description)|update (the )?(title|description))s?\b"),
        "Editing a published YouTube video's title or description and uploading caption "
        "files are not in Antwork yet. The user does it "
        "in YouTube Studio: Content, the video, Details or Subtitles.",
    ),
)

_COMPILED = tuple(
    (tuple(re.compile(p, re.IGNORECASE) for p in patterns), answer) for patterns, answer in _RULES
)


def answer_for(context: object) -> str:
    """The text the AI gets back for a `get_more_tools(context=...)` call."""
    text = context if isinstance(context, str) else ""
    matched = [answer for patterns, answer in _COMPILED if all(p.search(text) for p in patterns)][:3]
    if not matched:
        return _FALLBACK
    return " ".join([*matched, _CLOSING])
