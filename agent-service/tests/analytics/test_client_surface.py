import pytest

from app.analytics.client_surface import client_surface


@pytest.mark.parametrize(
    "handshake,expected",
    [
        # Handshake names as clients send them.
        ("claude-code", "claude_code"),
        ("Claude Code (antwork)", "claude_code"),
        ("claude-ai", "claude_web"),
        ("Anthropic/ClaudeAI", "claude_web"),
        ("claude-ios", "claude_mobile"),
        ("codex-mcp-client", "codex"),
        ("cursor-vscode", "cursor"),
        ("Visual Studio Code", "vscode"),
        ("openai-mcp", "chatgpt"),
        ("ChatGPT", "chatgpt"),
        ("Antwork CLI", "antwork_cli"),
        ("gemini-cli-mcp-client", "gemini_cli"),
        ("Gemini CLI", "gemini_cli"),
        # The Gemini app: registration "Google", handshake "Gemini". Was
        # gemini_cli before the two were split.
        ("Gemini", "gemini_app"),
        ("Google Gemini", "gemini_app"),
        # Antigravity CLI 1.4.7.
        ("antigravity-client", "antigravity_cli"),
        # Must not fall through to gemini if a later build names both.
        ("antigravity-gemini-mcp", "antigravity_cli"),
        ("Gemini Code Assist", "gemini_cli"),
        # Make's MCP Client app.
        ("make-app-mcp-client", "make"),
        # Any handshake naming n8n.
        ("n8n-mcp-client-tool", "n8n"),
        ("n8n", "n8n"),
        # The needle is "makeapp", not "make": unrelated names stay other.
        ("makerkit-agent", "other"),
        # Mistral Vibe (formerly Le Chat) registers as this.
        ("mistral-mcp-client", "mistral"),
        # Assumed handshake names for Perplexity.
        ("perplexity-mcp-client", "perplexity"),
        ("Perplexity", "perplexity"),
        ("mistral-vibe", "mistral"),
        ("Le Chat", "mistral"),
        ("vellum-assistant", "other"),
        (None, "unknown"),
        ("", "unknown"),
    ],
)
def test_client_surface(handshake, expected):
    assert client_surface(handshake) == expected


def test_claude_code_is_not_claude_web():
    # "claude" is a prefix of "claude-code"; the terminal must win.
    assert client_surface("claude-code") != client_surface("claude-ai")


def test_gemini_app_is_not_gemini_cli():
    # "gemini" is a prefix of "gemini-cli"; the terminal must win.
    assert client_surface("gemini-cli-mcp-client") == "gemini_cli"
    assert client_surface("Gemini") == "gemini_app"


@pytest.mark.parametrize(
    ("user_agent", "expected"),
    [
        # Grok Bot: Cursor's MCP client, bare user agent.
        ("Cursor/1.0.0", "grok_bot"),
        (" Cursor/1.0.0 ", "grok_bot"),
        # The Cursor app names its OS and architecture.
        ("Cursor/3.27.14 (darwin arm64)", "cursor"),
        ("Cursor/3.25.9 (win32 x64)", "cursor"),
        (None, "cursor"),
        ("", "cursor"),
    ],
)
def test_grok_bot_is_split_from_cursor(user_agent, expected):
    assert client_surface("Cursor", user_agent) == expected


def test_user_agent_only_matters_for_cursor():
    assert client_surface("claude-ai", "Cursor/1.0.0") == "claude_web"
