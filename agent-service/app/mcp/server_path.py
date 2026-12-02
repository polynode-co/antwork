"""Serve a slightly mistyped server address as `/mcp`.

A server address copied out of a sentence or a chat message can bring
something along: a trailing period, an invisible word joiner (U+2060), or the
rest of a Markdown link (`https://…/mcp](https://…/mcp)`). The client still
finds the OAuth metadata, because `/.well-known/oauth-protected-resource/{path}`
answers for any suffix, so the person signs in, and then every call to the
mistyped path answered 404 with nothing saying why.

`MistypedMcpPathMiddleware` rewrites those paths to `/mcp` before anything
else sees the request, so the same auth, origin and analytics checks apply. It
rewrites rather than redirects: a client may not follow a redirect with its
token. Any other path, `/mcpx` and `/mcp/other` included, is left alone.
"""

from __future__ import annotations

import logging
import unicodedata

from starlette.types import ASGIApp, Receive, Scope, Send

logger = logging.getLogger(__name__)

MCP_PATH = "/mcp"

# Characters a sentence or a chat message puts right after an address.
_TRAILING_PUNCTUATION = frozenset(".,;:!?)]}>'\"`*_")
# Invisible characters: format (U+200B–U+200F, U+2060, U+FEFF…), spaces,
# controls, line and paragraph separators.
_INVISIBLE_CATEGORIES = frozenset({"Cf", "Zs", "Zl", "Zp", "Cc"})
# What follows the address in a pasted `[address](address)` Markdown link.
_MARKDOWN_LINK_TAIL = "]("


def _is_stray(char: str) -> bool:
    return char in _TRAILING_PUNCTUATION or unicodedata.category(char) in _INVISIBLE_CATEGORIES


def is_mistyped_mcp_path(path: str) -> bool:
    """`/mcp` followed only by stray punctuation or invisible characters, or by
    a Markdown link tail. `/mcp` itself is not mistyped."""
    if not path.startswith(MCP_PATH) or path == MCP_PATH:
        return False
    tail = path[len(MCP_PATH) :]
    for i, char in enumerate(tail):
        # Whatever follows a link tail is the link's target: accept it as is.
        if tail.startswith(_MARKDOWN_LINK_TAIL, i):
            return True
        if not _is_stray(char):
            return False
    return True


class MistypedMcpPathMiddleware:
    """Outermost: rewrite a mistyped `/mcp` path before the MCP middlewares match it."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and is_mistyped_mcp_path(scope.get("path", "")):
            # Log tier: known and recovered. The tail is a URL fragment the
            # client sent, cut short so a long Markdown tail stays one line.
            logger.info(
                "[mcp] mistyped server address served as /mcp: tail=%r",
                scope["path"][len(MCP_PATH) :][:40],
            )
            scope = {**scope, "path": MCP_PATH, "raw_path": MCP_PATH.encode()}
        await self.app(scope, receive, send)
