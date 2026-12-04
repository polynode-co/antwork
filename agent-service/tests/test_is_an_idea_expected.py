"""`get_post` / `delete_post` on a saved idea's id is a designed refusal (`failure_class`).

The answer names the idea calls to make instead, so it scores `expected`, as the
plain "Post not found" it replaced did.
"""

from app.analytics.mcp_results import ToolOutcome, _reported_error


def test_is_an_idea_code_is_expected():
    assert ToolOutcome(ok=False, kind="tool_reported", code="is_an_idea", message="is_an_idea").expected


def test_get_post_is_an_idea_result_is_expected():
    result = {
        "structuredContent": {
            "error": "is_an_idea",
            "message": (
                'idea-3 is a saved idea, not a post. To read it: list_posts(status="idea"); '
                'to change it: update_post(idea_id="idea-3", ...).'
            ),
            "ideaId": "idea-3",
        }
    }
    outcome = _reported_error(result)
    assert outcome is not None
    assert outcome.code == "is_an_idea"
    assert outcome.expected
