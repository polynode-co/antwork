"""Unit tests for update_workspace — asserts the brandVersion Increment(1) bump
lands in the Firestore update payload (get_db mocked)."""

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
