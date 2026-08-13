"""The iframe error-report channel.

Two properties matter here and neither is obvious from reading the tool body:

* **The LLM must not be able to file issues.** `report_ui_error` is advertised
  in `tools/list` like any other tool, because the alternative — stripping it
  from the listing in the routing middleware — would mean buffering the largest
  response on the hottest path. So the model *can* call it, and the
  `from_ui_bridge` guard is the only thing standing between a hallucinated call
  and a fabricated issue in Error Tracking.
* **The fingerprint is built server-side.** A caller-supplied grouping key is a
  caller-supplied way to file a new issue per occurrence, which is the failure
  that makes an issue never accumulate.
"""

from __future__ import annotations

import pytest

from app.mcp import ui_errors


@pytest.fixture
def reported(monkeypatch):
    calls: list[dict] = []

    def fake_report_error(exception, scope, **kwargs):
        calls.append({"exception": exception, "scope": scope, **kwargs})

    monkeypatch.setattr(ui_errors.errors, "report_error", fake_report_error)
    return calls


class TestFingerprint:
    def test_is_built_from_app_and_scope_only(self, reported):
        ui_errors.report_ui_error(
            message="Cannot read properties of null",
            scope="post_card.attach_media",
            app="post-card",
        )

        assert reported[0]["fingerprint"] == "mcp_app:post-card:post_card.attach_media"

    def test_ignores_the_message_entirely(self, reported):
        for message in ("failed for post abc123", "failed for post def456"):
            ui_errors.report_ui_error(
                message=message, scope="post_card.attach_media", app="post-card"
            )

        # Two occurrences of one defect, not two issues.
        assert reported[0]["fingerprint"] == reported[1]["fingerprint"]

    def test_an_unknown_app_cannot_mint_issues(self, reported):
        ui_errors.report_ui_error(message="x", scope="s", app="../../etc/passwd")

        # Folded to `unknown` rather than trusted into the key, so a malformed
        # or hostile `app` cannot create unbounded issues.
        assert reported[0]["fingerprint"] == "mcp_app:unknown:s"

    def test_a_scope_that_is_not_a_dotted_identifier_is_rejected(self, reported):
        # Anything reaching the grouping key is bounded by shape, not just by
        # length — otherwise a caller could file a fresh issue per occurrence.
        for bad in ("post_card. attach_media", "post card", "Post_Card.X", "a-b", ""):
            ui_errors.report_ui_error(message="x", scope=bad, app="post-card")

        assert {r["fingerprint"] for r in reported} == {"mcp_app:post-card:unknown"}

    def test_a_dotted_identifier_scope_is_kept(self, reported):
        ui_errors.report_ui_error(
            message="x", scope="post_card.attach_media", app="post-card"
        )

        assert reported[0]["fingerprint"] == "mcp_app:post-card:post_card.attach_media"


class TestPayload:
    def test_names_the_exception_type_usefully(self, reported):
        ui_errors.report_ui_error(message="boom", scope="s", app="calendar")

        exception = reported[0]["exception"]
        # `UiError` rather than a bare `Exception`, so the issue list is
        # triageable instead of a wall of identical titles.
        assert type(exception).__name__ == "UiError"
        assert "calendar" in str(exception)

    def test_carries_the_browser_stack_as_a_property(self, reported):
        ui_errors.report_ui_error(
            message="boom", scope="s", app="calendar", stack="at a\nat b"
        )

        assert reported[0]["browser_stack"] == "at a\nat b"

    def test_truncates_a_runaway_stack(self, reported):
        ui_errors.report_ui_error(
            message="boom", scope="s", app="calendar", stack="x" * 99_999
        )

        assert len(reported[0]["browser_stack"]) == ui_errors._MAX_STACK


class TestTheLlmCannotFileIssues:
    """`from_ui_bridge` is the whole guard. Without it the model could invent
    issues, which would be worse than the tool not existing."""

    def _tool_fn(self):
        """The registered callable, reached the way FastMCP reaches it.

        Going through `_tool_manager` rather than the module attribute means
        this exercises what a real `tools/call` runs, including the reporting
        wrapper `_instrument_registered_tools` installs over every tool.
        """
        from app.mcp.server import mcp

        tool = next(
            t for t in mcp._tool_manager.list_tools() if t.name == "report_ui_error"
        )
        return tool.fn

    async def test_a_call_without_the_marker_reports_nothing(self, reported, monkeypatch):
        from app.mcp import server

        monkeypatch.setattr(server, "require_scope", lambda _s: None)

        result = await self._tool_fn()(
            message="invented", scope="made.up", app="post-card"
        )

        assert reported == []
        assert "error" in result

    async def test_a_call_from_the_bridge_is_reported(self, reported, monkeypatch):
        from app.mcp import server

        monkeypatch.setattr(server, "require_scope", lambda _s: None)
        monkeypatch.setattr(server, "get_user_id", lambda: "uid-1")

        result = await self._tool_fn()(
            message="boom",
            scope="post_card.attach_media",
            app="post-card",
            from_ui_bridge=True,
        )

        assert result == {"ok": True}
        assert reported[0]["fingerprint"] == "mcp_app:post-card:post_card.attach_media"
        assert reported[0]["distinct_id"] == "uid-1"
