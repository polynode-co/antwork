"""The Python and TypeScript weighted counters must agree.

X counts weight, not characters, and both surfaces have to reach the same
number for the same post — otherwise the composer tells the user 260 and the
MCP tool tells the model 280, and one of them refuses a post the other accepts.

`test/unit/weighted-count.test.ts` owns the cases and writes them to
`test/fixtures/weighted-count.json` when it runs. This reads that file and
applies the Python port to every one. The fixture is committed, so this still
runs when the TypeScript side has not been executed.

If this fails, the two implementations have drifted: fix whichever is wrong in
`weighted_count.py` / `weighted-count.ts`, run `npm test` to refresh the
fixture, and commit both.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.mcp.weighted_count import weighted_length

_FIXTURE = (
    Path(__file__).resolve().parents[3] / "test" / "fixtures" / "weighted-count.json"
)


def _cases() -> list[dict]:
    if not _FIXTURE.exists():
        return []
    return json.loads(_FIXTURE.read_text())["cases"]


CASES = _cases()


@pytest.mark.skipif(
    not _FIXTURE.exists(),
    reason="fixture lives in the Next.js tree, absent from the agent Docker image",
)
@pytest.mark.parametrize("case", CASES, ids=lambda c: c["why"])
def test_matches_the_typescript_counter(case):
    assert weighted_length("x", case["text"]) == case["expected"], (
        f'{case["why"]}: TypeScript says {case["expected"]}, Python says '
        f'{weighted_length("x", case["text"])} for {case["text"]!r}'
    )


@pytest.mark.skipif(not _FIXTURE.exists(), reason="fixture absent")
def test_fixture_is_not_empty():
    # A fixture that silently emptied would make every assertion above vacuous.
    assert len(CASES) > 20


class TestWithoutTheFixture:
    """Behaviour the Python side owns regardless of the fixture."""

    def test_unweighted_platforms_count_code_points(self):
        assert weighted_length("linkedin", "こんにちは") == 5
        assert weighted_length("linkedin", "https://example.com/very/long/url") == 33

    def test_unknown_platform_counts_code_points(self):
        assert weighted_length("myspace", "hello") == 5

    def test_none_and_empty(self):
        assert weighted_length("x", None) == 0
        assert weighted_length("x", "") == 0

    def test_astral_character_counts_once(self):
        # Python strings are code points, so this is free here — it is the
        # TypeScript side that has to work for it.
        assert weighted_length("linkedin", "\U0001f680") == 1
