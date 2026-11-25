"""`create_post` length refusals score `expected` (#3326).

Two kinds scored `unexpected`: an X thread part over 280 (in a
`posts=` call, so through `_no_posts_created`) and YouTube tags over 500. The
Next.js drafts route now answers each with its machine code beside the
sentence (`checkSetting` in `src/lib/posts/draft-input.ts`), which is what
these feed in.
"""

from app.analytics.mcp_results import ToolOutcome, _reported_error
from app.mcp.server import _no_posts_created

THREAD = "Part 2 of the thread is 327 characters. X allows 280. Shorten it."
TAGS = "tags come to 534 characters (commas, and quotes around a tag with a space, count); the limit is 500."


def _outcome(payload: dict) -> ToolOutcome:
    outcome = _reported_error({"structuredContent": payload})
    assert outcome is not None
    return outcome


def test_a_thread_part_over_the_limit_in_a_posts_call_is_expected():
    rows = [
        {"accountId": "a1", "status": "rejected", "error": THREAD, "code": "invalid_thread"},
        {"accountId": "a1", "status": "rejected", "error": THREAD.replace("327", "283"), "code": "invalid_thread"},
    ]
    payload = _no_posts_created(rows)
    assert payload["error"].startswith("No posts were created. a1: Part 2 of the thread is 327 characters.")
    outcome = _outcome(payload)
    assert outcome.code == "invalid_thread"
    assert outcome.expected


def test_youtube_tags_over_the_limit_are_expected():
    outcome = _outcome({"error": TAGS, "code": "over_character_limit"})
    assert outcome.code == "over_character_limit"
    assert outcome.expected


def test_the_same_sentences_without_a_code_were_unexpected():
    # What prd recorded: proof the code, not a prose pattern, makes the difference.
    assert not _outcome({"error": TAGS}).expected
    assert not _outcome(_no_posts_created([{"accountId": "a1", "status": "rejected", "error": THREAD}])).expected
