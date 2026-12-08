"""The saved-idea engine's designed refusals score `expected` (`failure_class`).

`IdeaRefusalCode` in `src/lib/ideas/ideas.ts` names them; the internal ideas
route answers `{"error": <code>, "message": ...}` and the MCP tools relay that
payload as it is. `no_drafts_created` stays unexpected: it carries the
per-account draft errors, which can be failures of ours.
"""

import pytest

from app.analytics.mcp_results import ToolOutcome, _reported_error

_DESIGNED = [
    "invalid_idea",
    "idea_limit_reached",
    "idea_already_converted",
    "accounts_required",
    "invalid_posts",
    "idea_not_found",
]


@pytest.mark.parametrize("code", _DESIGNED)
def test_idea_refusal_code_is_expected(code):
    assert ToolOutcome(ok=False, kind="tool_reported", code=code, message=code).expected


def test_update_post_invalid_idea_result_is_expected():
    result = {
        "structuredContent": {
            "error": "invalid_idea",
            "message": "Notes are up to 5000 characters. Nothing was saved. Split them into two ideas.",
        }
    }
    outcome = _reported_error(result)
    assert outcome is not None
    assert outcome.code == "invalid_idea"
    assert outcome.expected


def test_no_drafts_created_is_not_expected():
    outcome = ToolOutcome(
        ok=False, kind="tool_reported", code="no_drafts_created", message="no_drafts_created"
    )
    assert not outcome.expected
