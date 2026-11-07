"""Comment refusals are the product answering, not a defect (`failure_class`).

`reply_to_comment` on a network whose comments are not live answers
``{"error": "comments_unsupported", "reason": "coming_soon"}``; such calls scored `unexpected`.
"""

import pytest

from app.analytics.mcp_results import ToolOutcome, _reported_error


@pytest.mark.parametrize("code", ["comments_unsupported", "reconnect_for_comments", "comments_requires_upgrade"])
def test_comment_refusal_codes_are_expected(code):
    assert ToolOutcome(ok=False, kind="tool_reported", code=code, message=code).expected


def test_reply_to_comment_coming_soon_result_is_expected():
    result = {
        "structuredContent": {
            "error": "comments_unsupported",
            "reason": "coming_soon",
            "message": "Comments on Instagram are coming soon.",
        }
    }
    outcome = _reported_error(result)
    assert outcome is not None
    assert outcome.code == "comments_unsupported"
    assert outcome.expected
