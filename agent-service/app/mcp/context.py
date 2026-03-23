"""Request-scoped context for MCP tools.

The auth middleware sets workspace_id/user_id per request via contextvars.
MCP tool functions read from here instead of requiring explicit parameters.
"""

from __future__ import annotations

from contextvars import ContextVar
from typing import Any

_workspace_id: ContextVar[str] = ContextVar("mcp_workspace_id")
_user_id: ContextVar[str] = ContextVar("mcp_user_id")


def set_auth_context(workspace_id: str, user_id: str) -> None:
    _workspace_id.set(workspace_id)
    _user_id.set(user_id)


def get_workspace_id() -> str:
    return _workspace_id.get()


def get_user_id() -> str:
    return _user_id.get()
