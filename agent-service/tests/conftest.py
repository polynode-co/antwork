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

    Without this, `get_user_id()` raises LookupError and `get_client_name()`
    reads an unset client name. Tests that care about a specific client name
    call `set_client_name(...)` themselves to override this baseline.
    """
    context.set_user_context("test-user", ["read", "write"])
    context.set_client_name("test-client")
    yield


@pytest.fixture(autouse=True)
def _no_pending_payment_read(monkeypatch):
    """Keep the pending-payment lookup off Firestore unless a test opts in.

    `_stamp_connections` runs it on every workspace-scoped result, and most
    tests patch only the reads they care about. Unpatched, it would reach a
    real Firestore client, which stalls on this machine rather than failing.
    """
    from app.firestore import social_accounts

    monkeypatch.setattr(
        social_accounts, "get_workspace_pending_payment_accounts", lambda _wid: []
    )


@pytest.fixture(autouse=True)
def _no_active_account_read(monkeypatch):
    """Keep the stamp's one-document "anything connected?" read off Firestore.

    `_stamp_connections` asks it on every workspace-scoped result whose
    request has not already loaded the account list. Tests that care patch it
    (or `peek_social_accounts`) themselves; everywhere else the workspace
    reads as having an account, so no `workspaceSetup` note appears.
    """
    from app.mcp import server

    monkeypatch.setattr(server, "workspace_has_active_social_account", lambda _wid: True)
