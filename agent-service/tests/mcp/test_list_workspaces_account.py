"""`list_workspaces` carries the user's account: profile, plan and post quota, best-effort.

Folded in from `whoami` (2026-10-16), which list_workspaces now answers as
`account`. There is no usage display anywhere in the product, so this is the
only place the model can learn how much room is left before it starts drafting
a batch. It is also the call a session opens with, so neither the profile read
nor the quota lookup may fail it.
"""

from unittest.mock import MagicMock

import pytest

from app.mcp import server


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture(autouse=True)
def workspaces(monkeypatch):
    """One workspace, the default; the stamp and hint stay off Firestore."""
    monkeypatch.setattr(server, "get_user_workspaces", _async([{"id": "ws_1", "name": "Mine"}]))
    monkeypatch.setattr(server, "get_user_default_workspace_id", _async("ws_1"))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(None))


async def _call():
    result = await server.list_workspaces()
    return result["account"]


@pytest.fixture
def user_doc(monkeypatch):
    """Seed a users/<uid> document for list_workspaces to read."""
    snap = MagicMock()
    snap.exists = True
    snap.to_dict.return_value = {
        "email": "someone@example.com",
        "displayName": "Someone",
        "plan": "free",
        "subscriptionStatus": "active",
        "defaultWorkspaceId": "ws_1",
    }
    mock_db = MagicMock()
    mock_db.collection.return_value.document.return_value.get.return_value = snap
    monkeypatch.setattr("app.firestore.client.get_db", lambda: mock_db)
    return snap


def test_whoami_is_gone():
    names = {t.name for t in server.mcp._tool_manager.list_tools()}
    assert "whoami" not in names
    assert not hasattr(server, "whoami")
