"""`post_already_published` is the product refusing, not a defect.

Republishing a live post is something a model tries after editing it; on
2026-10-12 a ChatGPT session did it three times. The refusal is the answer.
"""

from app.analytics.mcp_results import ToolOutcome


def test_already_published_is_expected():
    outcome = ToolOutcome(ok=False, kind="tool_reported", code="post_already_published")
    assert outcome.expected
