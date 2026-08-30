"""Unit tests for MCP request context: client-name normalization, UI-host
detection, and the workspace-resolution ladder."""

from __future__ import annotations

import pytest

from app.mcp import context


class TestNormalizeClientName:
    def test_lowercases_and_strips_non_alphanumerics(self):
        assert context._normalize_client_name("Claude.ai") == "claudeai"
        assert context._normalize_client_name("claude-ai") == "claudeai"
        assert context._normalize_client_name("anthropic-claude-web") == "anthropicclaudeweb"
        assert context._normalize_client_name("Anthropic/ClaudeAI") == "anthropicclaudeai"

    def test_all_punctuation_normalizes_to_empty(self):
        assert context._normalize_client_name("") == ""
        assert context._normalize_client_name("  -/. ") == ""


class TestClientNameContextvar:
    def test_set_get_roundtrip(self):
        context.set_client_name("Foo")
        assert context.get_client_name() == "Foo"

    def test_none(self):
        context.set_client_name(None)
        assert context.get_client_name() is None


class TestHostSupportsUi:
    @pytest.mark.parametrize(
        "name",
        [
            "claude.ai",
            "claude-ai",
            "Anthropic/ClaudeAI",
            "anthropic-claude-web",
            "claudeweb",
            "openai-mcp",
            "ChatGPT",
            "openai/chatgpt-connectors",
        ],
    )
    def test_ui_capable_hosts(self, name):
        context.set_client_name(name)
        assert context.host_supports_ui() is True

    @pytest.mark.parametrize(
        "name",
        ["Claude Code", "claude-code", "mcp", "cursor", "Some Random Client"],
    )
    def test_non_ui_hosts(self, name):
        context.set_client_name(name)
        assert context.host_supports_ui() is False

    def test_missing_or_empty_is_false(self):
        context.set_client_name(None)
        assert context.host_supports_ui() is False
        context.set_client_name("")
        assert context.host_supports_ui() is False
        context.set_client_name("---")  # normalizes to empty string
        assert context.host_supports_ui() is False


class TestObservedProductionClients:
    """The client names sent in `mcp_session_started`.

    The previous lists were built from spellings nobody sends. `claude.ai`,
    `claude-ai` and `Anthropic/ClaudeAI` have never once appeared; every
    Anthropic app reports the bare string `Claude`, which matched none of them.
    Testing hypothetical names is what let that survive, so these cases are
    pinned to observed traffic.
    """

    # (client name, expects_ui, expects_ui_actions)
    OBSERVED = [
        ("Claude", True, True),                   # the busiest
        ("ChatGPT", True, False),                 # renders widgets, inert buttons
        ("Claude Code (antwork)", False, False),  # terminal: shell, no iframe
        ("claude-code", False, False),
        ("Cursor", False, False),
        ("Antwork CLI", False, False),
        ("Glama", False, False),
    ]

    @pytest.mark.parametrize("name,ui,actions", OBSERVED)
    def test_observed_client(self, name, ui, actions):
        context.set_client_name(name)
        assert context.host_supports_ui() is ui
        assert context.host_supports_ui_actions() is actions

    def test_claude_is_ui_capable(self):
        """The regression. `Claude` must not fall through to the no-UI path.

        When it did, the model was told the post card had not rendered — it
        had — and routed to the signed-URL flow, which needs a shell the
        Claude apps do not have. Real users uploaded through the card's
        picker during exactly that window; the picker works because it tags
        its own calls `from_ui_bridge=True` and skips this check entirely.
        """
        context.set_client_name("Claude")
        assert context.host_supports_ui() is True
        assert context.host_supports_ui_actions() is True

    def test_claude_code_is_not_dragged_in_by_the_claude_prefix(self):
        """`claude` is a prefix of `claudecode`; the exclusion has to win.

        Claude Code has a shell and no iframe, so it wants the signed-URL
        flow. Classifying it as UI would send it to a button that is not
        there.
        """
        for name in ("Claude Code", "claude-code", "Claude Code (antwork)"):
            context.set_client_name(name)
            assert context.host_supports_ui() is False, name
            assert context.host_supports_ui_actions() is False, name


class TestHostSupportsUiActions:
    """Rendering a panel and being able to press a button in it are different.

    `ui-bridge.ts` speaks only the MCP Apps postMessage protocol, so a host
    that renders our widget through some other mechanism gets an inert card.
    """

    @pytest.mark.parametrize(
        "name",
        ["claude.ai", "claude-ai", "Anthropic/ClaudeAI", "anthropic-claude-web"],
    )
    def test_mcp_apps_hosts_can_act(self, name):
        context.set_client_name(name)
        assert context.host_supports_ui_actions() is True

    @pytest.mark.parametrize(
        "name",
        ["openai-mcp", "ChatGPT", "openai/chatgpt-connectors"],
    )
    def test_chatgpt_renders_but_cannot_act(self, name):
        """The regression this exists to prevent.

        ChatGPT renders the widget via the Apps SDK, which our bridge does not
        speak, so its Add media button never reaches the server. Routing media
        on `host_supports_ui()` alone sent it to that button and left it with
        no upload path at all.
        """
        context.set_client_name(name)
        assert context.host_supports_ui() is True
        assert context.host_supports_ui_actions() is False

    @pytest.mark.parametrize(
        "name",
        ["Claude Code", "claude-code", "mcp", "cursor", "Some Random Client"],
    )
    def test_non_ui_hosts_cannot_act(self, name):
        context.set_client_name(name)
        assert context.host_supports_ui_actions() is False

    def test_missing_or_empty_is_false(self):
        for name in (None, "", "---"):
            context.set_client_name(name)
            assert context.host_supports_ui_actions() is False

    def test_action_capable_is_a_subset_of_ui_capable(self):
        """A host that can act must also be one we believe renders at all."""
        assert set(context._UI_ACTION_CAPABLE_NORMALIZED_SUBSTRINGS).issubset(
            set(context._UI_CAPABLE_NORMALIZED_SUBSTRINGS)
        )



def _async_return(value):
    async def _f(*_a, **_k):
        return value

    return _f


class TestResolveWorkspaceId:
    async def test_explicit_id_exact_match(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        # Default already set → skips the auto-promotion Firestore write.
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return("w1"))
        assert await context.resolve_workspace_id("w1") == "w1"

    async def test_case_insensitive_name_match(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return("w1"))
        assert await context.resolve_workspace_id("alpha") == "w1"

    async def test_unique_partial_name_match(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha Corp"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return("w1"))
        assert await context.resolve_workspace_id("alph") == "w1"

    async def test_no_match_returns_none(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        assert await context.resolve_workspace_id("nonexistent") is None

    async def test_single_workspace_auto_selects(self, monkeypatch):
        monkeypatch.setattr(context, "get_user_workspaces", _async_return([{"id": "only", "name": "Solo"}]))
        assert await context.resolve_workspace_id(None) == "only"

    async def test_multi_no_id_uses_persisted_default(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return("w2"))
        assert await context.resolve_workspace_id(None) == "w2"

    async def test_multi_no_id_no_default_is_ambiguous(self, monkeypatch):
        ws = [{"id": "w1", "name": "Alpha"}, {"id": "w2", "name": "Beta"}]
        monkeypatch.setattr(context, "get_user_workspaces", _async_return(ws))
        monkeypatch.setattr(context, "get_user_default_workspace_id", _async_return(None))
        assert await context.resolve_workspace_id(None) is None
