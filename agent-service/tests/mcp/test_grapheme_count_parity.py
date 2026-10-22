"""Bluesky's 300-grapheme limit: the Python and TypeScript counters must agree.

`test/unit/bluesky-grapheme-count.test.ts` owns the cases (and checks them
against Intl.Segmenter) and writes `test/fixtures/grapheme-count.json`. This
applies the Python port to every one. Committed, so it runs without the TS
side, and skipped in the agent image where the Next.js tree is absent.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.mcp import platform_rules
from app.mcp.weighted_count import grapheme_length, weighted_length

_FIXTURE = Path(__file__).resolve().parents[3] / "test" / "fixtures" / "grapheme-count.json"
CASES = json.loads(_FIXTURE.read_text())["cases"] if _FIXTURE.exists() else []


@pytest.mark.skipif(not _FIXTURE.exists(), reason="fixture lives in the Next.js tree")
@pytest.mark.parametrize("case", CASES, ids=lambda c: c["why"])
def test_matches_the_typescript_counter(case):
    assert grapheme_length(case["text"]) == case["expected"]


def test_bluesky_counts_graphemes_not_code_points():
    family = "\U0001F468‍\U0001F469‍\U0001F467‍\U0001F466"
    assert len(family) == 7
    assert weighted_length("bluesky", family) == 1
    # Everyone else is unchanged.
    assert weighted_length("threads", family) == 7


def test_bluesky_limit_is_300():
    assert platform_rules.PLATFORM_CHAR_LIMITS["bluesky"] == 300
