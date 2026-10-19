"""The Python and TypeScript hashtag folds must agree.

`test/unit/fold-hashtags.test.ts` owns the cases and writes them to
`test/fixtures/fold-hashtags.json`. If this fails, fix whichever of
`app/mcp/hashtags.py` / `src/lib/posts/fold-hashtags.ts` is wrong, run
`npm test` to refresh the fixture, and commit both.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.mcp.hashtags import fold_hashtags

_FIXTURE = Path(__file__).resolve().parents[3] / "test" / "fixtures" / "fold-hashtags.json"

CASES = json.loads(_FIXTURE.read_text())["cases"] if _FIXTURE.exists() else []


@pytest.mark.skipif(
    not _FIXTURE.exists(),
    reason="fixture lives in the Next.js tree, absent from the agent Docker image",
)
@pytest.mark.parametrize("case", CASES, ids=lambda c: c["why"])
def test_matches_the_typescript_fold(case):
    got = fold_hashtags(case["text"], case["hashtags"])
    assert got == case["expected"], f'{case["why"]}: TS {case["expected"]!r}, Python {got!r}'
    assert fold_hashtags(got, case["hashtags"]) == got
