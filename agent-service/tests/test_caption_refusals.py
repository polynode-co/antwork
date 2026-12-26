"""A malformed `captions` list scores `expected`, on a draft and on a live video.

The Next.js routes check the tracks (`src/lib/platforms/youtube/captions.ts`).
A draft's refusal is the sentence with `invalid_arguments` beside it
(`checkSetting` in `src/lib/posts/draft-input.ts`); a live video's is
`invalid_change` with the sentence as its message.
"""

from app.analytics.mcp_results import ToolOutcome, _reported_error
from app.mcp.server import _no_posts_created

SRT = "captions: each caption needs `srt`, the SRT or WebVTT file's text."


def _outcome(payload: dict) -> ToolOutcome:
    outcome = _reported_error({"structuredContent": payload})
    assert outcome is not None
    return outcome


def test_a_draft_caption_refusal_is_expected():
    outcome = _outcome({"error": SRT, "code": "invalid_arguments", "postId": "p1"})
    assert outcome.code == "invalid_arguments"
    assert outcome.message == SRT
    assert outcome.expected


def test_a_caption_refusal_in_a_posts_call_is_expected():
    outcome = _outcome(
        _no_posts_created([{"accountId": "a1", "status": "rejected", "error": SRT, "code": "invalid_arguments"}])
    )
    assert outcome.code == "invalid_arguments"
    assert outcome.expected


def test_a_live_video_caption_refusal_is_expected():
    outcome = _outcome({"error": "invalid_change", "message": f"{SRT} Nothing was changed.", "postId": "p1"})
    assert outcome.code == "invalid_change"
    assert outcome.expected


def test_the_sentence_without_a_code_is_unexpected():
    # The code, not a prose pattern, makes the difference.
    assert not _outcome({"error": SRT}).expected
