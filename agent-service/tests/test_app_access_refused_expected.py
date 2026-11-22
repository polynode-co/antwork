"""`app_access_refused` is Pinterest refusing Antwork's app, not a defect.

A live pin edit answered 401 `code 3` on 2026-11-22 (#3231) and scored
`unexpected` as `platform_error`. The refusal is the answer; the user's
connection is fine.
"""

from app.analytics.mcp_results import ToolOutcome


def test_app_access_refused_is_expected():
    outcome = ToolOutcome(ok=False, kind="tool_reported", code="app_access_refused")
    assert outcome.expected
