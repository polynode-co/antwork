"""`ensure_default_workspace` — the first workspace an MCP-first account gets.

The account is created at the OAuth consent screen and its owner may never open
the web app, so `/workspace/new` never runs for them. Without this they connect
an AI client to an account with no workspace, and every workspace-scoped tool
refuses.

The idempotence is the app's, not this module's: these pin that the call is made
with `provision=True`, that an adopted workspace reads as `has_workspace`, and
that a failure costs the workspace rather than the connection.
"""

from __future__ import annotations

import pytest

from app.oauth import provisioning


@pytest.fixture
def calls(monkeypatch):
    """Record every workspace-create call made to the app."""
    recorded: list[dict] = []
    result: dict = {"workspaceId": "ws_new", "name": "My brand"}

    def _create(user_id, *, name=None, provision=False):
        recorded.append({"user_id": user_id, "name": name, "provision": provision})
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(provisioning.nextjs_client, "create_workspace", _create)
    return recorded


class TestEnsureDefaultWorkspace:
    def test_asks_the_app_to_provision(self, calls):
        assert provisioning.ensure_default_workspace("u1") == "created"
        # `provision=True` is what makes a second call harmless, and no name:
        # the default belongs to the app, beside the browser's copy of it.
        assert calls == [{"user_id": "u1", "name": None, "provision": True}]

    def test_an_adopted_workspace_is_not_a_new_one(self, monkeypatch, calls):
        monkeypatch.setattr(
            provisioning.nextjs_client,
            "create_workspace",
            lambda uid, **kw: {"workspaceId": "ws_old", "name": "Mine", "adopted": True},
        )

        # Reported as `has_workspace` so `ai_client_connected.workspace_status`
        # counts only accounts that would otherwise have connected into nothing.
        assert provisioning.ensure_default_workspace("u1") == "has_workspace"

    def test_never_raises_when_the_app_is_unreachable(self, monkeypatch):
        def _boom(uid, **kw):
            raise RuntimeError("internal service unreachable")

        monkeypatch.setattr(provisioning.nextjs_client, "create_workspace", _boom)

        # Sits on the OAuth token-exchange path — a failure here must cost the
        # workspace, never the connection.
        assert provisioning.ensure_default_workspace("u1") == "error"
