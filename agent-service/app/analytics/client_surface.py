"""Which app a person is actually using, for analytics.

`client_name` on MCP events is the OAuth REGISTRATION name, and that hides the
terminal. A Claude Code user can connect through the connector they added on
claude.ai, so the registration name is plain "Claude"; only the MCP handshake
(`clientInfo.name`) says `claude-code`.
handshake `claude-code`, against the others on `claude-ai`, while every per-client

`client_surface` is the grouping key that question needs: one stable label per
app, derived from the handshake name. It does not replace `client_name`, which
still groups one connection as one client (see `_canonical_client_name`).
"""

from __future__ import annotations

import re

# Checked in order: "claude" is a prefix of "claude-code", so the terminal goes
# first. Matched against lowercase alphanumerics only, the same normalization
# `app.mcp.context` uses, so `Claude Code (antwork)`, `claude-code` and
# `ClaudeCode` all land together.
_SURFACES: tuple[tuple[str, str], ...] = (
    ("claudecode", "claude_code"),
    ("codex", "codex"),
    ("cursor", "cursor"),
    ("visualstudiocode", "vscode"),
    ("vscode", "vscode"),
    # Antigravity CLI replaced Gemini CLI for personal Google accounts on
    # 2026-06-18; checked first in case its handshake name also says Gemini.
    ("antigravity", "antigravity_cli"),
    # Gemini CLI shakes hands as `gemini-cli-mcp-client`. Any other name with
    # Gemini in it is the Gemini app (gemini.google.com custom apps): a client
    # registering as "Google" with handshake "Gemini" (1.0.0) is the app, and
    # was labelled gemini_cli until this split.
    ("geminicli", "gemini_cli"),
    # Code Assist users run the CLI (or its IDE agent), not the app.
    ("geminicodeassist", "gemini_cli"),
    ("gemini", "gemini_app"),
    ("openclaw", "openclaw"),
    # Workflow tools. Make's MCP Client app shakes hands as
    # `make-app-mcp-client`; a bare "make" would catch
    # any name containing the word, so the needle is "makeapp". For n8n's MCP Client
    # Tool, "n8n" is specific enough alone.
    ("makeapp", "make"),
    ("n8n", "n8n"),
    ("claudeios", "claude_mobile"),
    ("claudeandroid", "claude_mobile"),
    ("chatgpt", "chatgpt"),
    ("openai", "chatgpt"),
    ("antworkcli", "antwork_cli"),
    # From vendor docs: assumed to carry the vendor's name. Mistral's app was Le Chat
    # until 2026-08-12 and is now Vibe; "vibe" alone is too generic to match.
    ("perplexity", "perplexity"),
    ("mistral", "mistral"),
    ("lechat", "mistral"),
    ("claude", "claude_web"),
    ("anthropic", "claude_web"),
)


# Grok Bot connects through Cursor's MCP client, so its handshake name is
# "Cursor" too. The HTTP User-Agent tells them apart: the Cursor app sends
# `Cursor/3.27.14 (darwin arm64)`, Grok Bot a bare `Cursor/1.0.0`.
# practice both forms occur,
_GROK_BOT_USER_AGENT = re.compile(r"^Cursor/\d+(\.\d+)*$")


def client_surface(handshake_name: str | None, user_agent: str | None = None) -> str:
    """A stable app label from the MCP handshake name; "unknown" when absent.

    `user_agent` (the request's HTTP User-Agent) only splits Grok Bot out of
    Cursor, see `_GROK_BOT_USER_AGENT`.
    """
    if not handshake_name:
        return "unknown"
    normalized = "".join(c for c in handshake_name.lower() if c.isalnum())
    for needle, label in _SURFACES:
        if needle in normalized:
            if label == "cursor" and user_agent and _GROK_BOT_USER_AGENT.match(user_agent.strip()):
                return "grok_bot"
            return label
    return "other"
