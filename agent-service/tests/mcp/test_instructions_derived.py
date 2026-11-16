"""The instruction block quotes limits it derives, never limits it was typed.

`instructions=` is not documentation. It is the text the drafting model reads
before it writes anything, so a wrong number there does not merely mislead a
human — it produces posts the publisher then refuses.

That is exactly what had happened: the dicts in `server.py` were de-duplicated
from the TypeScript at some point, but the prose beside them was left behind
and said TikTok 4000 against a real cap of 2200. `automation-pages.ts` already
carries the epitaph for this class of bug — "a hardcoded table is how TikTok's
limit was published as 4000 for months when the real cap is 2200" — and it was
still live in the MCP server on 2026-08-31.

These tests are about the SOURCE of the numbers, not their values. A test that
asserted "TikTok 2200" would need editing the day TikTok changes, which is the
same maintenance burden that produced the drift.
"""

from __future__ import annotations

import re

from app.mcp import platform_rules
from app.mcp.server import mcp

INSTRUCTIONS = mcp.instructions


def test_every_platform_limit_appears_exactly_as_the_rules_state_it():
    # Every public platform; a gated one (`gatedPlatforms`) is never named.
    for platform, limit in platform_rules.PLATFORM_CHAR_LIMITS.items():
        if platform in platform_rules.GATED_PLATFORMS:
            continue
        name = platform_rules.PLATFORM_MEDIA_RULES[platform]["displayName"]
        assert f"{name} {limit}" in INSTRUCTIONS, (
            f"{platform} is missing from the character-limit sentence, or is "
            f"quoted with a number other than {limit}"
        )


def test_no_stale_limit_survives_anywhere_in_the_block():
    # The generalisation of the TikTok bug: any number formatted like a
    # character limit that is not one. Catches a second hand-typed table
    # appearing elsewhere in the prose, which is how the first one arrived.
    real = {str(v) for v in platform_rules.PLATFORM_CHAR_LIMITS.values()}
    real |= {str(v) for v in platform_rules.PLATFORM_CAPTION_LIMITS.values()}
    real |= {str(v) for v in platform_rules.PLATFORM_SUBSCRIBER_LIMITS.values()}
    quoted = set(re.findall(r"\b(\d{3,6})\b", INSTRUCTIONS))

    # Numbers the block legitimately mentions that are not character limits.
    allowed = real | {
        "100",  # derived title limit (YouTube)
    }
    assert quoted <= allowed, (
        f"unexplained numbers in the instruction block: {sorted(quoted - allowed)}. "
        "If one is a platform limit, derive it; if it is something else, add it here."
    )


def test_the_sentence_is_built_not_written():
    # Guards the fix itself. If someone inlines the string back into the
    # literal, every assertion above still passes on the day they do it and
    # starts failing silently whenever the rules next change — so assert the
    # derivation exists, not just its output.
    source = (
        __import__("pathlib")
        .Path(platform_rules.__file__)
        .parent.joinpath("server.py")
        .read_text()
    )
    assert "_char_limit_sentence()" in source
    assert "PLATFORM_CHAR_LIMITS" in source


def test_ordering_is_stable_across_boots():
    # Instagram and TikTok are both 2200. Without the secondary sort the two
    # could swap between runs, which would make the instruction string churn
    # in diffs and in any snapshot of it.
    from app.mcp.server import _char_limit_sentence

    assert _char_limit_sentence() == _char_limit_sentence()
    assert INSTRUCTIONS.count("Instagram 2200, TikTok 2200") == 1
