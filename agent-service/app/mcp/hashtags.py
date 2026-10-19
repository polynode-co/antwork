"""Hashtags live in the post text, as `#tag`.

`create_post` / `create_campaign` / `update_post` take `hashtags` apart from
the copy and used to store them in `content.hashtags`. No text publisher reads
that array (only YouTube, as video tags), so they never reached the platform.
They are now folded into the text at write time: the text is the only copy,
and the one the character limit is counted on.

Port of `src/lib/posts/fold-hashtags.ts`, which the composer and the publish
route use for drafts that still store the array. `test_fold_hashtags_parity.py`
checks this against the cases the TypeScript test writes.
"""

from __future__ import annotations

import re
from typing import Any

#: Platforms that read `content.hashtags` as a field of their own (YouTube video
#: tags). Their text is left alone: it doubles as YouTube's title fallback.
HASHTAG_FIELD_PLATFORMS = frozenset({"youtube"})


def fold_hashtags(text: str, hashtags: Any) -> str:
    """`text` with each tag it does not already carry appended after a blank line."""
    if not isinstance(hashtags, list) or not hashtags:
        return text

    seen: set[str] = set()
    missing: list[str] = []
    for raw in hashtags:
        if not isinstance(raw, str):
            continue
        # A hashtag ends at whitespace, so "social media" posts as one tag.
        tag = re.sub(r"^#+", "", re.sub(r"\s+", "", raw))
        if not tag:
            continue
        key = tag.lower()
        if key in seen:
            continue
        seen.add(key)
        if not _text_has_hashtag(text, tag):
            missing.append(f"#{tag}")
    if not missing:
        return text

    body = text.rstrip()
    joined = " ".join(missing)
    return f"{body}\n\n{joined}" if body else joined


def _text_has_hashtag(text: str, tag: str) -> bool:
    # `\w` is Unicode letters, digits and `_`: the TS `[\p{L}\p{N}_]`.
    return re.search(rf"(?<!\w)#{re.escape(tag)}(?!\w)", text, re.IGNORECASE) is not None


def fold_for_platform(
    platform: str, text: str, hashtags: list[str] | None
) -> tuple[str, list[str] | None]:
    """The text and the hashtag list to store for a post on `platform`.

    Folded into the text everywhere but YouTube, where the list stays as the
    video's tags. A folded list is returned empty, so the array is cleared.
    """
    if hashtags is None or platform in HASHTAG_FIELD_PLATFORMS:
        return text, hashtags
    return fold_hashtags(text or "", hashtags), []


def dispatch_text(post: dict) -> str:
    """The text a stored post publishes with, for the pre-dispatch checks.

    Mirrors the publish route, which folds a leftover `content.hashtags` from a
    draft written before write-time folding.
    """
    text = post.get("text") or ""
    if (post.get("platform") or "") in HASHTAG_FIELD_PLATFORMS:
        return text
    return fold_hashtags(text, post.get("hashtags"))
