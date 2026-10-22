"""The MCP write contract, frozen from the Python helpers that produce it today.

PR 0 of the MCP-writes-via-Next plan. Every hint, notice and refusal the MCP
draft/update/dispatch paths compute is run over one input matrix (every
platform, Bluesky included) and written to `test/fixtures/mcp-write-contract.json`.
`test/unit/post-readiness-contract.test.ts` runs the TypeScript port
(`src/lib/posts/post-readiness.ts`, `mcp-hints.ts`, `media-types.ts`) over the
same cases and requires identical output, so the Python can be deleted (PR 5)
without anything the model reads changing.

Two tests:

- `test_capture_write_contract` rewrites the fixture. Gated: it only runs with
  `MCP_WRITE_CONTRACT_CAPTURE=1`, because a fixture that regenerates itself on
  every run would hide the drift it exists to catch.
- `test_write_contract_has_not_drifted` recomputes the fixture and fails if
  the committed one differs. A Python change to any of these helpers has to
  regenerate the fixture, and the jest suite then says whether the TypeScript
  still matches.

    MCP_WRITE_CONTRACT_CAPTURE=1 .venv/bin/python -m pytest tests/mcp/test_write_contract_capture.py
"""

from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
from typing import Any, Callable
from unittest.mock import patch

import pytest

from app.mcp import hashtags as hashtag_mod
from app.mcp import platform_rules, server

_FIXTURE = Path(__file__).resolve().parents[3] / "test" / "fixtures" / "mcp-write-contract.json"
_CAPTURE_FLAG = "MCP_WRITE_CONTRACT_CAPTURE"

BASE_URL = "https://antwork.io"
WID = "ws-contract"
PID = "post-contract"
ACC = "acc-1"

PLATFORMS = sorted(platform_rules.VALID_PLATFORMS)

# --- Text specs -------------------------------------------------------------
# Texts travel through the fixture as `{"$text": [[piece, times], ...]}` so a
# 63,206-character Facebook post does not bloat the file. Both sides expand
# them the same way.


def T(*parts: tuple[str, int] | str) -> dict:
    return {"$text": [[p, 1] if isinstance(p, str) else list(p) for p in parts]}


def expand(value: Any) -> Any:
    if isinstance(value, dict):
        if set(value) == {"$text"}:
            return "".join(piece * times for piece, times in value["$text"])
        return {k: expand(v) for k, v in value.items()}
    if isinstance(value, list):
        return [expand(v) for v in value]
    return value


# --- Media ------------------------------------------------------------------
_STORAGE = "https://firebasestorage.googleapis.com/v0/b/bkt/o/"
IMAGE = _STORAGE + "w%2Fphoto.jpg?alt=media&token=t1"
IMAGE_2 = _STORAGE + "w%2Fsecond.png?alt=media&token=t2"
GIF = _STORAGE + "w%2Fanim.gif?alt=media&token=t3"
VIDEO = _STORAGE + "w%2Fclip.mp4?alt=media&token=t4"
VIDEO_2 = _STORAGE + "w%2Fother.MOV?alt=media&token=t5"
PDF = _STORAGE + "w%2Fdeck.pdf?alt=media&token=t6"
PLAIN_IMAGE = "https://cdn.example.com/a/photo.PNG"
PLAIN_VIDEO_QUERY = "https://cdn.example.com/v/clip.webm?sig=abc"
MALFORMED = _STORAGE + "bad%ZZname.mp4?alt=media"
NO_EXT_VIDEO = "https://cdn.example.com/media/abc123"
NO_EXT_IMAGE = "https://cdn.example.com/media/def456"
NO_EXT_DOC = "https://cdn.example.com/media/ghi789"
NO_EXT_UNKNOWN = "https://cdn.example.com/media/zzz000"
STORAGE_NO_QUERY = _STORAGE + "w%2Fnoquery.mp4"

# What the media library recorded at upload, for the URLs that carry no usable
# extension. Lowercased, as `get_media_types_by_url` returns it.
LIBRARY_TYPES = {NO_EXT_VIDEO: "video", NO_EXT_IMAGE: "image", NO_EXT_DOC: "document", VIDEO: "video"}

MEDIA_SETS: dict[str, list[str]] = {
    "none": [],
    "image": [IMAGE],
    "two_images": [IMAGE, IMAGE_2],
    "gif": [GIF],
    "video": [VIDEO],
    "two_videos": [VIDEO, VIDEO_2],
    "image_and_video": [IMAGE, VIDEO],
    "gif_and_video": [GIF, VIDEO],
    "pdf": [PDF],
    "pdf_and_image": [PDF, IMAGE],
    "pdf_and_video": [PDF, VIDEO],
    "plain_image": [PLAIN_IMAGE],
    "plain_video_query": [PLAIN_VIDEO_QUERY],
    "malformed_escape_video": [MALFORMED],
    "storage_no_query_video": [STORAGE_NO_QUERY],
    "no_ext_video_in_library": [NO_EXT_VIDEO],
    "no_ext_image_in_library": [NO_EXT_IMAGE],
    "no_ext_document_in_library": [NO_EXT_DOC],
    "no_ext_unknown": [NO_EXT_UNKNOWN],
    "no_ext_video_and_image": [NO_EXT_VIDEO, IMAGE],
    "junk_entries": [VIDEO, "", None, 7],  # non-strings and blanks are dropped
}


def durations_for(platform: str) -> dict[str, dict[str, float]]:
    """Recorded video lengths: short, just inside the slack, over, and a .5 round."""
    cap = platform_rules.PLATFORM_MEDIA_RULES[platform]["maxVideoSeconds"]
    sets: dict[str, dict[str, float]] = {"unmeasured": {}, "short": {VIDEO: 30.0}}
    if cap:
        sets["inside_slack"] = {VIDEO: cap + 1}
        sets["over_cap"] = {VIDEO: cap + 1.5}
        # x.5 seconds, x even: Python's round() goes to even, JS Math.round up.
        sets["over_cap_half_second"] = {VIDEO: float(cap + 50) + 0.5}
        sets["no_ext_over_cap"] = {NO_EXT_VIDEO: cap * 2.0}
    return sets


# --- Text matrix ------------------------------------------------------------


def text_cases(platform: str) -> dict[str, Any]:
    limit = platform_rules.PLATFORM_CHAR_LIMITS[platform]
    cases: dict[str, Any] = {
        "none": None,
        "empty": "",
        "whitespace": "  \n ",
        "short": "Shipped the new scheduler today.",
        "at_limit": T(("a", limit)),
        "over_limit": T(("a", limit + 1)),
        "far_over_limit": T(("a", limit + 250)),
    }
    if platform == "x":
        # X weighting: CJK and emoji weigh 2, a link 23 whatever its length.
        cases.update(
            {
                "cjk_at_limit": T(("あ", 140)),
                "cjk_over_limit": T(("あ", 141)),
                "emoji_at_limit": T(("😀", 140)),
                "emoji_over_limit": T(("😀", 140), "a"),
                "long_url_at_limit": T("https://example.com/", ("x", 300), " ", ("a", 256)),
                "long_url_over_limit": T("https://example.com/", ("x", 300), " ", ("a", 257)),
                "bare_domain": T("antwork.io ", ("a", 257)),
                "family_emoji": T(("👨‍👩‍👧", 10)),
            }
        )
    if platform == "bluesky":
        # Bluesky counts graphemes: a family emoji is one, `e` + U+0301 is one.
        cases.update(
            {
                "family_emoji_at_limit": T(("👨‍👩‍👧", 300)),
                "family_emoji_over_limit": T(("👨‍👩‍👧", 301)),
                "combining_at_limit": T(("é", 300)),
                "combining_over_limit": T(("é", 301)),
                "flags_at_limit": T(("🇪🇸", 300)),
                "crlf_at_limit": T(("\r\n", 300)),
                "url_counts_literally": T("https://example.com/", ("x", 280)),
            }
        )
    if platform not in ("x", "bluesky"):
        # Code points everywhere else: an astral emoji is 1, not JS's 2.
        cases["emoji_at_limit"] = T(("😀", limit))
        cases["emoji_over_limit"] = T(("😀", limit + 1))
    return cases


MENTION_TEXTS: dict[str, Any] = {
    "no_mentions": "Nothing to tag here.",
    "one_handle": "Thanks @alice for the review",
    "two_handles": "Built with @alice and @bob.smith today",
    "email_is_not_mention": "Write to me@example.com",
    "dotted_prefix_is_not_mention": "see .@alice",
    "unicode_handle": "Gracias @josé_luis",
    "twenty": " ".join(f"@user{i}" for i in range(20)),
    "twenty_one": " ".join(f"@user{i}" for i in range(21)),
    "twenty_five": " ".join(f"@user{i}" for i in range(25)),
}

USER_TAGS: dict[str, Any] = {
    "none": None,
    "empty": [],
    "matching_username": [{"username": "alice"}],
    "matching_handle_prefix": [{"handle": "AliceSmith"}],
    "company": [{"company": "https://linkedin.com/company/acme", "username": "acme"}],
    "junk": ["alice", {"name": "Alice"}],
}

HASHTAGS: dict[str, Any] = {
    "none": None,
    "empty": [],
    "two": ["launch", "#AI"],
    "duplicate_and_present": ["Scheduler", "scheduler", "new"],
    "with_space": ["social media"],
    "junk": [7, "", "#", "ok"],
}


# --- Cases ------------------------------------------------------------------

Case = dict[str, Any]


def _metadata(settings: dict | None, account: str = ACC) -> dict | None:
    return None if settings is None else {account: settings}


TIKTOK_SETTINGS = {
    "unset": None,
    "empty": {},
    "privacy_set": {"privacyLevel": "PUBLIC_TO_EVERYONE"},
    "privacy_empty_string": {"privacyLevel": ""},
    "other_account_only": "other",
}


def build_cases() -> list[Case]:
    cases: list[Case] = []

    def add(fn: str, name: str, args: dict) -> None:
        cases.append({"id": f"{fn}/{name}", "fn": fn, "args": args})

    for platform in PLATFORMS + ["unknownnet"]:
        texts = text_cases(platform) if platform in PLATFORMS else {"short": "hi", "none": None}
        for tname, text in texts.items():
            add("char_limit_info", f"{platform}/{tname}", {"platform": platform, "text": text})
            add("check_text_for_publish", f"{platform}/{tname}", {"platform": platform, "text": text})

        for mname, urls in MEDIA_SETS.items():
            add("draft_media_notice", f"{platform}/{mname}", {"platform": platform, "mediaUrls": urls})
            add(
                "check_media_for_publish",
                f"{platform}/{mname}",
                {"platform": platform, "mediaUrls": urls, "libraryTypes": False, "durations": None},
            )
            if not any(u in LIBRARY_TYPES or u == NO_EXT_UNKNOWN for u in urls):
                continue
            add(
                "check_media_for_publish",
                f"{platform}/{mname}/library",
                {"platform": platform, "mediaUrls": urls, "libraryTypes": True, "durations": None},
            )

        if platform in PLATFORMS:
            for dname, durations in durations_for(platform).items():
                for mname in ("video", "image_and_video", "no_ext_video_in_library"):
                    add(
                        "check_media_for_publish",
                        f"{platform}/{mname}/{dname}",
                        {
                            "platform": platform,
                            "mediaUrls": MEDIA_SETS[mname],
                            "libraryTypes": True,
                            "durations": durations,
                        },
                    )

        add("media_next_step", f"{platform}/with_url", {"platform": platform, "mediaUrl": f"{BASE_URL}/x"})
        add("media_next_step", f"{platform}/without_url", {"platform": platform, "mediaUrl": None})
        add("media_rules_for", platform, {"platform": platform})

        for sname, settings in TIKTOK_SETTINGS.items():
            if settings == "other":
                metadata: Any = {"acc-other": {"privacyLevel": "SELF_ONLY"}}
            else:
                metadata = _metadata(settings)
            post = {"id": PID, "accountId": ACC, "platformMetadata": metadata}
            for with_url in (True, False):
                url = f"{BASE_URL}/workspace/{WID}/compose?postId={PID}&focus=settings" if with_url else None
                suffix = "with_url" if with_url else "without_url"
                args = {"platform": platform, "post": post, "settingsUrl": url}
                add("check_platform_settings_for_publish", f"{platform}/{sname}/{suffix}", args)
                add("draft_settings_notice", f"{platform}/{sname}/{suffix}", args)

        for mname, text in MENTION_TEXTS.items():
            add("mention_limit_problem", f"{platform}/{mname}", {"platform": platform, "text": text})
            for uname, tags in USER_TAGS.items():
                if uname != "none" and platform != "linkedin":
                    continue
                add(
                    "draft_mention_notice",
                    f"{platform}/{mname}/{uname}",
                    {"platform": platform, "text": text, "userTags": tags},
                )
            add("check_text_for_publish", f"{platform}/mentions/{mname}", {"platform": platform, "text": text})

        for hname, tags in HASHTAGS.items():
            for tname, text in (("plain", "Shipped it"), ("has_tag", "Shipped the #scheduler"), ("empty", "")):
                add(
                    "fold_for_platform",
                    f"{platform}/{hname}/{tname}",
                    {"platform": platform, "text": text, "hashtags": tags},
                )
            add(
                "dispatch_text",
                f"{platform}/{hname}",
                {"post": {"platform": platform, "text": "Shipped it", "hashtags": tags}},
            )

        title_texts = {
            "short": "A short title",
            "exactly_100": T(("t", 100)),
            "over_100": T(("Title words ", 15)),
            "padded_over_100": T("   ", ("t", 101), "   "),
            "padded_at_100": T("   ", ("t", 100), "   "),
            "emoji_100_code_points": T(("🎬", 100)),
            "emoji_over_100": T(("🎬", 101)),
            "none": None,
        }
        for tname, text in title_texts.items():
            for explicit in (False, True):
                add(
                    "derived_title_notice",
                    f"{platform}/{tname}/{'explicit' if explicit else 'derived'}",
                    {"platform": platform, "text": text, "hasExplicitTitle": explicit},
                )

    for name, post in {
        "no_account": {"platformMetadata": {ACC: {"title": "T"}}},
        "no_metadata": {"accountId": ACC},
        "metadata_not_dict": {"accountId": ACC, "platformMetadata": "x"},
        "entry_not_dict": {"accountId": ACC, "platformMetadata": {ACC: "x"}},
        "title": {"accountId": ACC, "platformMetadata": {ACC: {"title": "My video"}}},
        "blank_title": {"accountId": ACC, "platformMetadata": {ACC: {"title": "   "}}},
        "non_string_title": {"accountId": ACC, "platformMetadata": {ACC: {"title": 5}}},
        "other_account_title": {"accountId": ACC, "platformMetadata": {"acc-2": {"title": "T"}}},
    }.items():
        add("has_explicit_youtube_title", name, {"post": post})

    for name, (wid, pid) in {
        "both": (WID, PID),
        "no_workspace": (None, PID),
        "no_post": (WID, None),
        "empty_strings": ("", ""),
    }.items():
        add("post_links", name, {"workspaceId": wid, "postId": pid})
        add("draft_links", name, {"workspaceId": wid, "postId": pid})
    for focus in ("media", "settings", "schedule", "publish", None, "bogus"):
        add("post_edit_url", f"focus_{focus}", {"workspaceId": WID, "postId": PID, "focus": focus})

    cases.extend(_post_cases())
    return cases


def _post_cases() -> list[Case]:
    """Whole posts, through `_publish_blockers`, the dispatch guards and the draft composite."""
    cases: list[Case] = []

    def post(platform: str, **over: Any) -> dict:
        base = {"id": PID, "workspaceId": WID, "platform": platform, "accountId": ACC}
        base.update(over)
        return base

    tiktok_ok = {ACC: {"privacyLevel": "PUBLIC_TO_EVERYONE"}}
    scenarios: dict[str, dict] = {}
    for platform in PLATFORMS:
        limit = platform_rules.PLATFORM_CHAR_LIMITS[platform]
        meta = tiktok_ok if platform == "tiktok" else None
        for mname in (
            "none", "image", "video", "gif", "pdf", "image_and_video", "two_videos",
            "pdf_and_image", "no_ext_video_in_library", "no_ext_image_in_library",
            "no_ext_unknown", "plain_image",
        ):
            scenarios[f"{platform}/text/{mname}"] = post(
                platform, text="Hello world", mediaUrls=MEDIA_SETS[mname], platformMetadata=meta
            )
        scenarios[f"{platform}/empty_text/video"] = post(
            platform, text="", mediaUrls=[VIDEO], platformMetadata=meta
        )
        scenarios[f"{platform}/over_limit/video"] = post(
            platform, text=T(("a", limit + 1)), mediaUrls=[VIDEO], platformMetadata=meta
        )
        scenarios[f"{platform}/hashtags_push_over/video"] = post(
            platform, text=T(("a", limit - 3)), hashtags=["launch"], mediaUrls=[VIDEO],
            platformMetadata=meta,
        )
        scenarios[f"{platform}/content_shape/video"] = {
            "id": PID, "workspaceId": WID, "platform": platform, "accountId": ACC,
            "content": {"text": "From content", "mediaUrls": [VIDEO]}, "platformMetadata": meta,
        }
        scenarios[f"{platform}/content_shape_top_level_empty_list"] = {
            "id": PID, "workspaceId": WID, "platform": platform, "accountId": ACC,
            "text": "Top level", "mediaUrls": [], "content": {"mediaUrls": [VIDEO]},
            "platformMetadata": meta,
        }
        scenarios[f"{platform}/twenty_one_mentions/video"] = post(
            platform, text=MENTION_TEXTS["twenty_one"], mediaUrls=[VIDEO], platformMetadata=meta
        )
        scenarios[f"{platform}/no_ids/none"] = {"platform": platform, "text": "Hello", "mediaUrls": []}
        for dname, durations in durations_for(platform).items():
            if dname in ("over_cap", "over_cap_half_second", "no_ext_over_cap"):
                urls = [NO_EXT_VIDEO] if dname == "no_ext_over_cap" else [VIDEO]
                scenarios[f"{platform}/video_{dname}"] = {
                    **post(platform, text="Clip", mediaUrls=urls, platformMetadata=meta),
                    "$durations": durations,
                }
    scenarios["tiktok/no_privacy/video"] = post("tiktok", text="Clip", mediaUrls=[VIDEO])
    scenarios["tiktok/no_privacy/no_text/video"] = post("tiktok", text="", mediaUrls=[VIDEO])
    scenarios["tiktok/no_privacy/no_ids"] = {"platform": "tiktok", "text": "Clip", "mediaUrls": [VIDEO]}
    scenarios["tiktok/no_privacy/image"] = post("tiktok", text="Clip", mediaUrls=[IMAGE])
    scenarios["unknownnet/text"] = post("unknownnet", text="Hello", mediaUrls=[PDF])

    for name, raw in scenarios.items():
        durations = raw.pop("$durations", {})
        # The library's recorded types are the same for every case: the
        # fixture carries them once, as top-level `libraryTypes`.
        args = {"post": raw, "libraryDurations": durations}
        cases.append({"id": f"publish_blockers/{name}", "fn": "publish_blockers", "args": args})
        cases.append({"id": f"dispatch_guards/{name}", "fn": "dispatch_guards", "args": args})

    # The draft composite: what `_draft_one_post` adds to a create_post result
    # after the write (server.py, from `media_notice` to `blocked`).
    draft_inputs: dict[str, dict] = {}
    for platform in PLATFORMS:
        limit = platform_rules.PLATFORM_CHAR_LIMITS[platform]
        for mname in ("none", "image", "video", "pdf", "no_ext_video_in_library"):
            draft_inputs[f"{platform}/{mname}"] = {
                "platform": platform, "text": "Draft copy", "mediaUrls": MEDIA_SETS[mname],
            }
        draft_inputs[f"{platform}/over_limit"] = {"platform": platform, "text": T(("a", limit + 1))}
        draft_inputs[f"{platform}/mentions"] = {
            "platform": platform, "text": MENTION_TEXTS["two_handles"], "userTags": [{"username": "alice"}],
        }
        draft_inputs[f"{platform}/twenty_one_mentions/video"] = {
            "platform": platform, "text": MENTION_TEXTS["twenty_one"], "mediaUrls": [VIDEO],
        }
        draft_inputs[f"{platform}/long_title/video"] = {
            "platform": platform, "text": T(("Title words ", 15)), "mediaUrls": [VIDEO],
        }
        draft_inputs[f"{platform}/long_title_chosen/video"] = {
            "platform": platform, "text": T(("Title words ", 15)), "mediaUrls": [VIDEO],
            "platformMetadata": {ACC: {"title": "Chosen"}}, "hasExplicitTitle": True,
        }
        draft_inputs[f"{platform}/privacy_set/video"] = {
            "platform": platform, "text": "Clip", "mediaUrls": [VIDEO],
            "platformMetadata": {ACC: {"privacyLevel": "SELF_ONLY"}},
        }
        draft_inputs[f"{platform}/no_post_id"] = {"platform": platform, "text": "x", "postId": None}
    for name, spec in draft_inputs.items():
        cases.append({"id": f"draft_assessment/{name}", "fn": "draft_assessment", "args": spec})
    return cases


# --- Running the Python ------------------------------------------------------


def _publish_blockers(args: dict) -> dict:
    """`server._publish_blockers` with the two library reads faked, and recorded."""
    lookups: list[dict] = []
    library_types: dict = LIBRARY_TYPES
    library_durations: dict = args["libraryDurations"] or {}

    def types(wid: str, urls: list[str]) -> dict:
        lookups.append({"kind": "types", "workspaceId": wid, "urls": list(urls)})
        return {u: library_types[u] for u in urls if u in library_types} if wid else {}

    def durations(wid: str, urls: list[str]) -> dict:
        lookups.append({"kind": "durations", "workspaceId": wid, "urls": list(urls)})
        return {u: library_durations[u] for u in urls if u in library_durations} if wid else {}

    with (
        patch.object(server, "get_media_types_by_url", side_effect=types),
        patch.object(server, "get_media_durations_by_url", side_effect=durations),
    ):
        result = server._publish_blockers(args["post"])
    return {"result": result, "lookups": lookups}


def _dispatch_guards(args: dict) -> dict:
    """`server._campaign_dispatch_guards` minus account health (it stays in Python)."""
    lookups: list[dict] = []
    library_types: dict = LIBRARY_TYPES
    library_durations: dict = args["libraryDurations"] or {}

    def types(wid: str, urls: list[str]) -> dict:
        lookups.append({"kind": "types", "workspaceId": wid, "urls": list(urls)})
        return {u: library_types[u] for u in urls if u in library_types} if wid else {}

    def durations(wid: str, urls: list[str]) -> dict:
        lookups.append({"kind": "durations", "workspaceId": wid, "urls": list(urls)})
        return {u: library_durations[u] for u in urls if u in library_durations} if wid else {}

    async def healthy(*_a: Any, **_k: Any) -> list:
        return []

    with (
        patch.object(server, "get_media_types_by_url", side_effect=types),
        patch.object(server, "get_media_durations_by_url", side_effect=durations),
        patch.object(server, "_check_account_health", side_effect=healthy),
    ):
        result = asyncio.run(server._campaign_dispatch_guards(args["post"], WID, verb="publish"))
    return {"result": result, "lookups": lookups}


def _draft_assessment(args: dict) -> dict:
    """The hint block `_draft_one_post` builds after the write. Kept line for line with it."""
    platform = args["platform"]
    text = args.get("text")
    media_urls = args.get("mediaUrls")
    platform_metadata = args.get("platformMetadata")
    user_tags = args.get("userTags")
    post_id = args.get("postId", PID)
    links = server._post_links(WID, post_id)

    media_notice = platform_rules.draft_media_notice(platform, media_urls or [])
    if media_notice:
        media_notice["mediaUrl"] = links.get("mediaUrl")
        media_notice["nextStep"] = platform_rules.media_next_step(platform, links.get("mediaUrl"))
    settings_notice = platform_rules.draft_settings_notice(
        platform, {"accountId": ACC, "platformMetadata": platform_metadata}, links.get("settingsUrl")
    )
    rules = platform_rules.media_rules_for(platform)
    title_notice = platform_rules.derived_title_notice(
        platform, text, has_explicit_title=bool(args.get("hasExplicitTitle"))
    )
    mention_notice = platform_rules.draft_mention_notice(platform, text, user_tags)
    blocked = bool(media_notice or settings_notice or (mention_notice or {}).get("blocksPublish"))
    return {
        "chars": server._char_limit_info(platform, text),
        "mediaRequired": media_notice,
        "settingsRequired": settings_notice,
        "platformMediaRules": rules if rules and (media_notice or media_urls) else None,
        "derivedTitle": title_notice,
        "mentions": mention_notice,
        "blocked": blocked,
    }


RUNNERS: dict[str, Callable[[dict], Any]] = {
    "char_limit_info": lambda a: server._char_limit_info(a["platform"], a["text"]),
    "check_text_for_publish": lambda a: platform_rules.check_text_for_publish(a["platform"], a["text"]),
    "check_media_for_publish": lambda a: platform_rules.check_media_for_publish(
        a["platform"], a["mediaUrls"], LIBRARY_TYPES if a["libraryTypes"] else None, a["durations"]
    ),
    "draft_media_notice": lambda a: platform_rules.draft_media_notice(a["platform"], a["mediaUrls"]),
    "media_next_step": lambda a: platform_rules.media_next_step(a["platform"], a["mediaUrl"]),
    "media_rules_for": lambda a: platform_rules.media_rules_for(a["platform"]),
    "check_platform_settings_for_publish": lambda a: platform_rules.check_platform_settings_for_publish(
        a["platform"], a["post"], a["settingsUrl"]
    ),
    "draft_settings_notice": lambda a: platform_rules.draft_settings_notice(
        a["platform"], a["post"], a["settingsUrl"]
    ),
    "mention_limit_problem": lambda a: platform_rules.mention_limit_problem(a["platform"], a["text"]),
    "draft_mention_notice": lambda a: platform_rules.draft_mention_notice(
        a["platform"], a["text"], a["userTags"]
    ),
    "derived_title_notice": lambda a: platform_rules.derived_title_notice(
        a["platform"], a["text"], has_explicit_title=a["hasExplicitTitle"]
    ),
    "has_explicit_youtube_title": lambda a: server._has_explicit_youtube_title(a["post"]),
    "fold_for_platform": lambda a: list(
        hashtag_mod.fold_for_platform(a["platform"], a["text"], a["hashtags"])
    ),
    "dispatch_text": lambda a: hashtag_mod.dispatch_text(a["post"]),
    "post_links": lambda a: server._post_links(a["workspaceId"], a["postId"]),
    "draft_links": lambda a: server._draft_links(a["workspaceId"], a["postId"]),
    "post_edit_url": lambda a: server._post_edit_url(a["workspaceId"], a["postId"], a["focus"]),
    "publish_blockers": _publish_blockers,
    "dispatch_guards": _dispatch_guards,
    "draft_assessment": _draft_assessment,
}


def build_contract() -> dict:
    with patch("app.config.NEXTJS_PUBLIC_URL", BASE_URL):
        cases = build_cases()
        ids = [c["id"] for c in cases]
        assert len(ids) == len(set(ids)), "duplicate case ids"
        for case in cases:
            # Run on expanded inputs, store the compact ones.
            case["expected"] = RUNNERS[case["fn"]](expand(json.loads(json.dumps(case["args"]))))
    return {
        "about": (
            "Generated by agent-service/tests/mcp/test_write_contract_capture.py from the "
            "Python MCP helpers. Do not edit by hand; checked by "
            "test/unit/post-readiness-contract.test.ts."
        ),
        "baseUrl": BASE_URL,
        "workspaceId": WID,
        "libraryTypes": LIBRARY_TYPES,
        "caseCount": len(cases),
        "cases": cases,
    }


def _serialize(contract: dict) -> str:
    """One case per line: small enough to commit, and a drift shows as the lines that moved."""
    head = {k: v for k, v in contract.items() if k != "cases"}
    lines = [json.dumps(c, ensure_ascii=False, sort_keys=True) for c in contract["cases"]]
    body = ",\n".join(lines)
    header = json.dumps(head, ensure_ascii=False, sort_keys=True)[:-1]
    return f'{header}, "cases": [\n{body}\n]}}\n'



@pytest.mark.skipif(not os.environ.get(_CAPTURE_FLAG), reason=f"set {_CAPTURE_FLAG}=1 to rewrite the fixture")
def test_capture_write_contract():
    _FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    _FIXTURE.write_text(_serialize(build_contract()))


@pytest.mark.skipif(
    not _FIXTURE.exists(),
    reason="fixture lives in the Next.js tree, absent from the agent Docker image",
)
def test_write_contract_has_not_drifted():
    if os.environ.get(_CAPTURE_FLAG):
        pytest.skip("capturing")
    committed = json.loads(_FIXTURE.read_text())
    fresh = json.loads(_serialize(build_contract()))
    if committed == fresh:
        return
    committed_by_id = {c["id"]: c for c in committed["cases"]}
    fresh_by_id = {c["id"]: c for c in fresh["cases"]}
    changed = [i for i in fresh_by_id if committed_by_id.get(i) != fresh_by_id[i]]
    missing = [i for i in committed_by_id if i not in fresh_by_id]
    pytest.fail(
        "The Python MCP write helpers no longer produce test/fixtures/mcp-write-contract.json "
        f"({len(changed)} changed/new, {len(missing)} removed; first: {(changed or missing)[:5]}). "
        f"Rerun with {_CAPTURE_FLAG}=1, then make test/unit/post-readiness-contract.test.ts pass."
    )
