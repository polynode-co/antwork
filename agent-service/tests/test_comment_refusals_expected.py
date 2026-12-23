"""Comment refusals are the product answering, not a defect (`failure_class`).

`reply_to_comment` on a network whose comments are not live answers
``{"error": "comments_unsupported", "reason": "coming_soon"}``; such calls scored `unexpected`.
"""

import pytest

from app.analytics.mcp_results import ToolOutcome, _reported_error


@pytest.mark.parametrize(
    "code",
    ["comments_unsupported", "reconnect_for_comments", "comments_requires_upgrade", "not_own_post", "not_published"],
)
def test_comment_refusal_codes_are_expected(code):
    assert ToolOutcome(ok=False, kind="tool_reported", code=code, message=code).expected


def test_get_post_not_own_post_result_is_expected():
    # `get_post(account_id=...)` on another account's post (#3469).
    result = {
        "structuredContent": {
            "error": "not_own_post",
            "message": "This is not one of this account's 25 newest posts on the network.",
        }
    }
    outcome = _reported_error(result)
    assert outcome is not None
    assert outcome.code == "not_own_post"
    assert outcome.expected


def test_get_post_unknown_account_result_is_expected():
    # `get_post(account_id=...)` with an id that is not one of the workspace's accounts (#383).
    result = {
        "structuredContent": {
            "error": "account_not_found",
            "message": "No connected account with this id in this workspace.",
            "nextStep": "list_social_accounts returns the ids of the workspace's accounts.",
        }
    }
    outcome = _reported_error(result)
    assert outcome is not None
    assert outcome.code == "account_not_found"
    assert outcome.expected


def test_comment_platform_error_stays_unexpected():
    # The network refusing or failing the call may be ours to fix.
    outcome = ToolOutcome(ok=False, kind="tool_reported", code="platform_error", message="LinkedIn returned 500")
    assert not outcome.expected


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
