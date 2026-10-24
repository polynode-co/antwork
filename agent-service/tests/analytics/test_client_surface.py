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
        # Not yet seen in prd: the handshake name Antigravity CLI sends is
        # assumed to carry "antigravity", and must not fall through to gemini.
        ("antigravity-gemini-mcp", "antigravity_cli"),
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
