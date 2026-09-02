"""Unit tests for workspace Firestore operations (get_db mocked).

Covers `update_workspace`'s brandVersion bump, and `ensure_default_workspace` —
the provisioning that stops an MCP-first account connecting into a dead end.
"""

from __future__ import annotations

from unittest.mock import MagicMock

from google.cloud.firestore_v1 import Increment

from app.firestore import workspace


class TestUpdateWorkspace:
    def test_bumps_brand_version_with_increment(self, monkeypatch):
        mock_db = MagicMock()
        monkeypatch.setattr(workspace, "get_db", lambda: mock_db)

        workspace.update_workspace("w1", {"name": "New Name"})

        update = mock_db.collection.return_value.document.return_value.update
        update.assert_called_once()
        payload = update.call_args[0][0]
        assert payload["name"] == "New Name"
        assert "updatedAt" in payload
        assert isinstance(payload["brandVersion"], Increment)

    def test_targets_the_right_document(self, monkeypatch):
        mock_db = MagicMock()
        monkeypatch.setattr(workspace, "get_db", lambda: mock_db)

        workspace.update_workspace("wid-42", {"website": "example.com"})

        mock_db.collection.assert_called_with("workspaces")
        mock_db.collection.return_value.document.assert_called_with("wid-42")


def _membership_db(workspaces: list[dict] | None):
    """Mock db whose members-array query yields *workspaces* as snapshots."""
    mock_db = MagicMock()
    docs = []
    for i, data in enumerate(workspaces or []):
        doc = MagicMock()
        doc.id = f"w{i}"
        doc.to_dict.return_value = data
        docs.append(doc)
    query = mock_db.collection.return_value.where.return_value.limit.return_value
    query.get.return_value = docs
    return mock_db


class TestEnsureDefaultWorkspace:
    def test_creates_one_when_the_account_has_none(self, monkeypatch):
        monkeypatch.setattr(workspace, "get_db", lambda: _membership_db([]))
        created = MagicMock(return_value="new-wid")
        monkeypatch.setattr(workspace, "create_workspace", created)

        assert workspace.ensure_default_workspace("u1") == "created"
        created.assert_called_once_with("u1", workspace.DEFAULT_WORKSPACE_NAME)

    def test_noop_when_the_account_already_belongs_to_one(self, monkeypatch):
        monkeypatch.setattr(
            workspace, "get_db", lambda: _membership_db([{"name": "Theirs"}])
        )
        created = MagicMock()
        monkeypatch.setattr(workspace, "create_workspace", created)

        # Membership, not ownership: a workspace someone else owns still gives
        # tools somewhere to act, and a second one would make every
        # `_resolve_wid` call ambiguous.
        assert workspace.ensure_default_workspace("u1") == "has_workspace"
        created.assert_not_called()

    def test_soft_deleted_workspaces_do_not_count(self, monkeypatch):
        monkeypatch.setattr(
            workspace,
            "get_db",
            lambda: _membership_db([{"isActive": False, "deletedAt": object()}]),
        )
        created = MagicMock(return_value="new-wid")
        monkeypatch.setattr(workspace, "create_workspace", created)

        assert workspace.ensure_default_workspace("u1") == "created"
        created.assert_called_once()

    def test_unset_is_active_counts_as_live(self, monkeypatch):
        # Docs predating the field. Treating them as deleted would hand a
        # long-standing account a second, empty workspace.
        monkeypatch.setattr(
            workspace, "get_db", lambda: _membership_db([{"name": "Old"}])
        )
        created = MagicMock()
        monkeypatch.setattr(workspace, "create_workspace", created)

        assert workspace.ensure_default_workspace("u1") == "has_workspace"
        created.assert_not_called()

    def test_never_raises_on_db_error(self, monkeypatch):
        def _boom():
            raise RuntimeError("firestore down")

        monkeypatch.setattr(workspace, "get_db", _boom)
        # Sits on the OAuth token-exchange path — a failure here must cost the
        # workspace, never the connection.
        assert workspace.ensure_default_workspace("u1") == "error"
