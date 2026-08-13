"""X's weighted character count — a direct port of `weighted-count.ts`.

X counts weight, not characters. Latin text costs 1 per character; CJK, Arabic,
Cyrillic and emoji cost 2; every link costs a flat 23 whatever its real length;
and an emoji costs 2 however many code points it is built from.

Counting naively gets all three wrong, in both directions: a 280-character
Japanese post is really 560 and gets rejected after we said it was fine, while a
post carrying two long tracking URLs is well under the limit and we refuse it.

The two implementations must agree, or the composer and the MCP surface tell the
user different things about the same post. `test_weighted_count_parity.py` runs
both over a shared fixture and fails the build if they diverge. Change this file
and `weighted-count.ts` together, then regenerate the fixture.
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path

_RULES = json.loads(Path(__file__).with_name("platform_rules.json").read_text())
_CONFIG: dict[str, dict] = _RULES["textCounting"]

# Kept identical to COMMON_TLDS in weighted-count.ts. X matches links against
# the full IANA list; this covers what marketing copy actually contains, and a
# domain on a TLD outside it is counted literally.
_COMMON_TLDS = [
    "com", "org", "net", "edu", "gov", "mil", "int",
    "io", "co", "ai", "app", "dev", "me", "tv", "fm", "gg", "xyz", "sh", "so",
    "cloud", "tech", "store", "shop", "blog", "news", "site", "online", "live",
    "es", "fr", "de", "it", "nl", "pt", "be", "ch", "at", "se", "no", "dk", "fi",
    "uk", "ie", "pl", "cz", "ru", "ua", "tr", "gr",
    "us", "ca", "mx", "br", "ar", "cl", "pe",
    "jp", "cn", "kr", "in", "au", "nz", "sg", "hk", "tw", "id", "ph", "th", "vn",
    "za", "ng", "ke", "ae", "il",
]

URL_PATTERN = (
    r"(?:https?://|www\.)[^\s<>\"']+"
    r"|"
    r"\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*"
    r"\.(?:" + "|".join(_COMMON_TLDS) + r")\b(?:/[^\s<>\"']*)?"
)

_URL_RE = re.compile(URL_PATTERN, re.IGNORECASE)

_ZWJ = 0x200D
_VARIATION_SELECTOR_16 = 0xFE0F
_KEYCAP = 0x20E3
_SKIN_TONE = range(0x1F3FB, 0x1F400)
_REGIONAL = range(0x1F1E6, 0x1F200)


def _is_emoji_base(cp: int) -> bool:
    return (
        0x1F000 <= cp <= 0x1FAFF
        or 0x2600 <= cp <= 0x27BF
        or 0x2190 <= cp <= 0x21FF
        or 0x2B00 <= cp <= 0x2BFF
        or cp in _REGIONAL
        or cp == 0x203C
        or cp == 0x2049
        or 0x2122 <= cp <= 0x2139
        or 0x3030 <= cp <= 0x303D
        or 0x3297 <= cp <= 0x3299
    )


def _at(cps: list[int], i: int) -> int:
    return cps[i] if 0 <= i < len(cps) else -1


def _emoji_cluster_length(cps: list[int], i: int) -> int:
    """Code points in the emoji cluster starting at *i*, or 0 if none.

    Covers the four shapes that make an emoji more than one code point: flags
    (two regional indicators), keycaps, skin-tone modifiers, and ZWJ sequences.
    """
    cp = cps[i]

    if (
        (0x30 <= cp <= 0x39 or cp in (0x23, 0x2A))
        and _at(cps, i + 1) == _VARIATION_SELECTOR_16
        and _at(cps, i + 2) == _KEYCAP
    ):
        return 3

    if not _is_emoji_base(cp):
        return 0

    if cp in _REGIONAL:
        return 2 if _at(cps, i + 1) in _REGIONAL else 1

    length = 1
    while True:
        while _at(cps, i + length) == _VARIATION_SELECTOR_16 or _at(cps, i + length) in _SKIN_TONE:
            length += 1
        if _at(cps, i + length) == _ZWJ and _is_emoji_base(_at(cps, i + length + 1)):
            length += 2
            continue
        break
    return length


def _weigh_segment(segment: str, config: dict) -> int:
    """Weigh a stretch of text known to contain no links."""
    cps = [ord(ch) for ch in segment]
    weight = 0
    i = 0
    while i < len(cps):
        cluster = _emoji_cluster_length(cps, i)
        if cluster:
            weight += config["defaultWeight"]
            i += cluster
            continue
        cp = cps[i]
        light = any(lo <= cp <= hi for lo, hi in config["lightRanges"])
        weight += config["lightWeight"] if light else config["defaultWeight"]
        i += 1
    return weight


def weighted_length(platform: str, text: str | None) -> int:
    """Weighted length of *text* for *platform*.

    Platforms with no weighting config count code points, which is what every
    caller assumed before this existed — so it is safe everywhere, not just X.
    """
    config = _CONFIG.get((platform or "").lower())
    source = text or ""

    if not config:
        return len(source)

    normalized = unicodedata.normalize("NFC", source)

    weight = 0
    cursor = 0
    for match in _URL_RE.finditer(normalized):
        weight += _weigh_segment(normalized[cursor:match.start()], config)
        weight += config["transformedUrlLength"]
        cursor = match.end()
    weight += _weigh_segment(normalized[cursor:], config)

    return weight
