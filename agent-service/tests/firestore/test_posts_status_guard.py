"""The agent service must not be able to commit a post on its own.

`scheduled` and `published` consume plan quota, which is enforced in one place in
the Next.js app. This module used to write either straight to Firestore, which
bypassed the limit and — when no reschedule was needed — also skipped minting the
Cloud Task, leaving a post that read as scheduled and never published.
"""

from unittest.mock import MagicMock

import pytest

from app.firestore import posts


def _mock_db():
    mock_db = MagicMock()
    doc_ref = mock_db.collection.return_value.document.return_value
    return mock_db, doc_ref


@pytest.mark.parametrize("status", ["scheduled", "published"])
def test_committing_statuses_are_refused(monkeypatch, status):
    mock_db, doc_ref = _mock_db()
    monkeypatch.setattr(posts, "get_db", lambda: mock_db)

    with pytest.raises(ValueError) as excinfo:
        posts.update_post(post_id="p1", updated_by="u1", status=status)

    # The message has to name the way out, since a caller hitting this is code
    # that needs rerouting rather than a user who did something wrong.
    assert "schedule-post" in str(excinfo.value)
    doc_ref.update.assert_not_called()


def test_draft_status_still_writes(monkeypatch):
    mock_db, doc_ref = _mock_db()
    monkeypatch.setattr(posts, "get_db", lambda: mock_db)

    posts.update_post(post_id="p1", updated_by="u1", status="draft")

    doc_ref.update.assert_called_once()
    assert doc_ref.update.call_args[0][0]["status"] == "draft"


def test_field_only_update_is_unaffected(monkeypatch):
    mock_db, doc_ref = _mock_db()
    monkeypatch.setattr(posts, "get_db", lambda: mock_db)

    posts.update_post(post_id="p1", updated_by="u1", text="new copy")

    written = doc_ref.update.call_args[0][0]
    assert written["content.text"] == "new copy"
    assert "status" not in written


def test_create_draft_post_is_still_a_draft():
    # The one direct write that stays: drafts are free and have no Next.js
    # endpoint of their own.
    assert "draft" in posts._DIRECT_WRITABLE_STATUSES
    assert posts._COMMITTING_STATUSES == frozenset({"scheduled", "published"})
