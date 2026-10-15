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
            app="post-preview",
        )

        assert reported[0]["fingerprint"] == "mcp_app:post-preview:post_card.attach_media"

    def test_ignores_the_message_entirely(self, reported):
        for message in ("failed for post abc123", "failed for post def456"):
            ui_errors.report_ui_error(
                message=message, scope="post_card.attach_media", app="post-preview"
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
            ui_errors.report_ui_error(message="x", scope=bad, app="post-preview")

        assert {r["fingerprint"] for r in reported} == {"mcp_app:post-preview:unknown"}

    def test_a_dotted_identifier_scope_is_kept(self, reported):
        ui_errors.report_ui_error(
            message="x", scope="post_card.attach_media", app="post-preview"
        )

        assert reported[0]["fingerprint"] == "mcp_app:post-preview:post_card.attach_media"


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
            message="invented", scope="made.up", app="post-preview"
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
            app="post-preview",
            from_ui_bridge=True,
        )

        assert result == {"ok": True}
        assert reported[0]["fingerprint"] == "mcp_app:post-preview:post_card.attach_media"
        assert reported[0]["distinct_id"] == "uid-1"


class TestTheClientAndServerAgreeOnAppNames:
    """The bug this class exists for: the client sent display names
    ("Antwork Calendar") while the server validated against slugs ("calendar"),
    so 100% of iframe reports folded to `app="unknown"` and every app shared one
    bucket. The original test could not see it because it only ever passed the
    literal `app="post-preview"` — a value no client ever sends.

    So this reads the slugs out of the TypeScript source rather than restating
    them, and the two sets have to match exactly.
    """

    @staticmethod
    def _bridge_slugs() -> set[str]:
        """`AppSlug` union members, parsed from `ui-bridge.ts`."""
        import re
        from pathlib import Path

        bridge = (
            Path(__file__).resolve().parents[2]
            / "app/mcp/apps/_shared/ui-bridge.ts"
        ).read_text(encoding="utf8")
        union = re.search(r"export type AppSlug =(.*?);", bridge, re.S)
        assert union, "AppSlug union not found in ui-bridge.ts"
        return set(re.findall(r'"([a-z-]+)"', union.group(1)))

    @staticmethod
    def _connect_slugs() -> dict[str, str]:
        """The `appSlug` each app actually passes to `connect()`."""
        import re
        from pathlib import Path

        apps_dir = Path(__file__).resolve().parents[2] / "app/mcp/apps"
        found = {}
        for entry in sorted(apps_dir.iterdir()):
            source = entry / "src" / "mcp-app.ts"
            if not source.exists():
                continue
            match = re.search(r'appSlug:\s*"([a-z-]+)"', source.read_text(encoding="utf8"))
            assert match, f"{entry.name} calls connect() without an appSlug"
            found[entry.name] = match.group(1)
        return found

    def test_every_app_declares_a_slug(self):
        connect_slugs = self._connect_slugs()

        # Every app, not one fewer — `post-preview` was missing from the server
        # set entirely on the first pass.
        assert set(connect_slugs) == {"calendar", "media-gallery", "post-preview"}

    def test_the_slug_matches_the_directory_name(self):
        for directory, slug in self._connect_slugs().items():
            assert slug == directory, f"{directory} declares appSlug={slug!r}"

    def test_server_accepts_exactly_the_declared_slugs(self):
        assert ui_errors._KNOWN_APPS == self._bridge_slugs()
        assert ui_errors._KNOWN_APPS == set(self._connect_slugs().values())

    def test_no_declared_slug_folds_to_unknown(self, reported):
        # The end-to-end assertion: push each real value through the real
        # function and require a real fingerprint out the other side.
        for slug in sorted(self._connect_slugs().values()):
            ui_errors.report_ui_error(
                message="boom", scope="post_card.attach_media", app=slug
            )

        fingerprints = [r["fingerprint"] for r in reported]
        assert fingerprints == [
            f"mcp_app:{slug}:post_card.attach_media"
            for slug in sorted(self._connect_slugs().values())
        ]
        assert not any("unknown" in f for f in fingerprints)

    def test_connect_reports_the_slug_and_not_the_display_name(self):
        """Pins the wiring, not just the two vocabularies.

        Checking that the slug sets agree is not enough on its own: the original
        bug was that `connect()` assigned `_appName` from `appInfo.name` while
        both sets were perfectly consistent with each other. Reverting that one
        line has to fail here.
        """
        import re
        from pathlib import Path

        bridge = (
            Path(__file__).resolve().parents[2]
            / "app/mcp/apps/_shared/ui-bridge.ts"
        ).read_text(encoding="utf8")

        assignments = re.findall(r"_appName\s*=\s*([^;]+);", bridge)
        # One assignment in `connect()`, plus the declaration's initialiser.
        assert "opts.appSlug" in assignments, assignments
        assert not any("appInfo" in a for a in assignments), (
            f"_appName must come from appSlug, not the display name: {assignments}"
        )


class TestSuppressionIsCountedNotErased:
    """The iframe caps reports at 5 per scope; it must not lose the rest.

    Without the counter the budget erases volume rather than capping it — a
    render loop throwing every frame arrives as exactly 5 occurrences, so
    anything ranking issues by how often they happen ranks it last. Same
    property, same reasoning, as the Python bridge's own token bucket.
    """

    def test_the_count_reaches_the_event(self, reported):
        ui_errors.report_ui_error(
            message="boom",
            scope="post_card.attach_media",
            app="post-preview",
            suppressed_since_last=317,
        )

        assert reported[0]["suppressed_since_last"] == 317

    def test_defaults_to_zero(self, reported):
        ui_errors.report_ui_error(message="boom", scope="s", app="calendar")

        assert reported[0]["suppressed_since_last"] == 0

    def test_a_negative_count_cannot_be_injected(self, reported):
        ui_errors.report_ui_error(
            message="boom", scope="s", app="calendar", suppressed_since_last=-5
        )

        assert reported[0]["suppressed_since_last"] == 0
