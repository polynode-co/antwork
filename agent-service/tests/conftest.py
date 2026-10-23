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
def _no_real_firestore(monkeypatch):
    """Fail fast on any read that reaches a real Firestore client.

    An unmocked read used to depend on the developer's gcloud: with expired
    credentials it errored instantly, with valid ones it reached Firestore over
    gRPC and stalled the run with no output (2026-10-17). The fixtures below
    each patched one such read after it had hung someone. This closes the
    class: every client goes through `get_db` -> `_ensure_app` ->
    `credentials.ApplicationDefault()`, so refusing the credential turns a
    missing mock into an immediate, named failure. Tests of the client itself
    patch `ApplicationDefault` on top of this and are unaffected.
    """
    from app.firestore import client as client_mod

    def _refuse(*_args, **_kwargs):
        raise RuntimeError(
            "This test reached a real Firestore client. Patch the read it makes "
            "(the traceback names it); tests never talk to Firestore."
        )

    monkeypatch.setattr(client_mod.credentials, "ApplicationDefault", _refuse)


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


_VIA_NEXT_SWITCHES = (
    "MEDIA_WRITES_VIA_NEXT",
    "DRAFT_WRITES_VIA_NEXT",
    "UPDATE_WRITES_VIA_NEXT",
    "GUARDS_VIA_NEXT",
    "MEDIA_INGEST_VIA_NEXT",
    "ENGAGEMENT_HISTORY_VIA_NEXT",
    "WORKSPACE_WRITES_VIA_NEXT",
    "MEDIA_LIBRARY_VIA_NEXT",
    "POST_READS_VIA_NEXT",
    "WORKSPACE_READS_VIA_NEXT",
    "PERFORMANCE_VIA_NEXT",
    "CONTEXT_VIA_NEXT",
)


@pytest.fixture(autouse=True)
def _old_python_write_paths(request, monkeypatch):
    """Run the suite on the agent's own write paths, as before the flip.

    The four switches ship ON, so the tools write through the Next.js routes.
    The Python paths stay until PR 5 deletes them, and the tests written for
    them run against an in-memory Firestore, not a route. The `*_via_next`
    suites turn a switch on themselves to compare the two; only
    `test_the_switch_is_on` reads the shipped value.
    """
    if request.node.name == "test_the_switch_is_on":
        return
    from app.mcp import server

    for name in _VIA_NEXT_SWITCHES:
        monkeypatch.setattr(server, name, False)
