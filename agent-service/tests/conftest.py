"""Shared fixtures for the agent-service test suite.

Deterministic secrets are set BEFORE any `app.*` import so modules that snapshot
config at import time (e.g. `app.mcp.connect_token` reads `MCP_CONNECT_SECRET`
from `app.config`) see the test values.
"""

from __future__ import annotations

import os

# Runs when pytest imports this conftest — before any test module imports app.*.
os.environ.setdefault("OAUTH_JWT_SECRET", "test-oauth-jwt-secret")
os.environ.setdefault("MCP_CONNECT_SECRET", "test-mcp-connect-secret")
os.environ.setdefault("OAUTH_ISSUER", "https://api.antwork.io")

import pytest  # noqa: E402  (must import after the env is seeded)

from app.mcp import context  # noqa: E402


@pytest.fixture(autouse=True)
def _seed_request_context():
    """Seed the per-request contextvars every MCP path expects.

    Without this, `get_user_id()` raises LookupError and `host_supports_ui()`
    reads an unset client name. Tests that care about a specific client name
    call `set_client_name(...)` themselves to override this baseline.
    """
    context.set_user_context("test-user", ["read", "write"])
    context.set_client_name("test-client")
    yield
