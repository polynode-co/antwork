"""An id that cannot be a Firestore document id reads as not found.

Firestore raises on an id with a slash (`A document must have an even number
of path elements`) instead of reporting it missing, so a pasted link given as
`post_id` crashed the tool. The database here is a real client that is never
asked: a lookup that reached it would raise.
"""

from __future__ import annotations

import logging
from unittest.mock import MagicMock

import pytest
from google.auth.credentials import AnonymousCredentials
from google.cloud.firestore import Client

from app.firestore import posts, social_accounts
from app.firestore.ids import is_document_id
from app.mcp import nextjs_client, server

LINK = "https://example.com/compose?postId=abc"
IMPOSSIBLE = [LINK, "posts/abc/x", "a/b", "/", ".", "..", "__placeholder__", "____", "", "x" * 1501]


@pytest.fixture
def real_client(monkeypatch):
    db = Client(project="test", credentials=AnonymousCredentials())
    monkeypatch.setattr(posts, "get_db", lambda: db)
    monkeypatch.setattr(social_accounts, "get_db", lambda: db)
    return db


@pytest.fixture
def workspace(real_client, monkeypatch):
    async def resolve(_wid=None):
        return "ws1"

    async def not_an_idea(*_a, **_k):
        return False

    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal({"error": "post_not_found", "message": "Post not found."})

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "get_posts_replacing", lambda _pid, _wid: [])
    monkeypatch.setattr(server, "get_user_identity", lambda _uid: {})
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "require_scope", lambda _scope: None)
    monkeypatch.setattr(server, "_is_idea", not_an_idea)
    monkeypatch.setattr(nextjs_client, "read_post", refuse)


@pytest.mark.parametrize("value", [*IMPOSSIBLE, None, 42])
def test_refuses_what_cannot_be_a_document_id(value):
    assert is_document_id(value) is False


@pytest.mark.parametrize("value", ["abc123", "X7gD6xYzA1b2C3d4E5f6", "_leading", "trailing__", "___"])
def test_accepts_a_document_id(value):
    assert is_document_id(value) is True


def test_the_client_raises_on_a_slash(real_client):
    # What the lookups guard against; if this stops raising, the guard is moot.
    with pytest.raises(ValueError):
        real_client.collection("posts").document("a/b")


@pytest.mark.parametrize("value", IMPOSSIBLE)
def test_lookups_answer_missing_without_a_read(monkeypatch, value):
    db = MagicMock(side_effect=AssertionError("Firestore was asked"))
    monkeypatch.setattr(posts, "get_db", db)
    monkeypatch.setattr(social_accounts, "get_db", db)
    assert posts.get_post_by_id(value) is None
    assert posts.get_media_by_id(value) is None
    assert social_accounts.get_social_account(value) is None


@pytest.mark.parametrize(
    "call",
    [
        lambda: server.get_post(post_id=LINK),
        lambda: server._post_engagement_history(LINK, 30, None),
        lambda: server._update_one(LINK, text="new caption"),
        lambda: server._delete_one(LINK, None, None, None),
        lambda: server._single_target(LINK, None),
    ],
    ids=["get_post", "get_performance", "update_post", "delete_post", "publish_or_schedule"],
)
async def test_post_tools_answer_not_found_and_log_no_exception(workspace, caplog, call):
    out = await call()
    assert out["error"] == "Post not found."
    assert "list_posts" in out["hint"]
    assert not [r for r in caplog.records if r.exc_info or r.levelno >= logging.ERROR]


async def test_a_batch_fails_only_the_impossible_id(workspace, monkeypatch):
    good = {"id": "p1", "workspaceId": "ws1"}
    lookup = posts.get_post_by_id
    monkeypatch.setattr(server, "get_post_by_id", lambda pid: good if pid == "p1" else lookup(pid))
    found, failures = await server._resolve_campaign_targets("ws1", ["p1", LINK], None)
    assert found == [good]
    assert [(f["postId"], f["status"]) for f in failures] == [(LINK, "not_found")]
