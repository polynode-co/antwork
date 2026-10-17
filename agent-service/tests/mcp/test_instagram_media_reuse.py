"""Attaching media an Instagram account has already posted.

Instagram has demoted reposted media since 2026-04-30 under its originality
rules. Reuse is sometimes deliberate, so `attach_media` warns rather than
refuses: the attach still happens, and the model gets `originalityWarning` to
pass on. Only scheduled or published posts on the same account count — a draft
has not been seen by anyone.
"""

import pytest

from app.firestore import posts
from app.mcp import server

PATH = "https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fws1%2Fmedia%2Fshot.jpg"


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


class _Doc:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self._data = data

    def to_dict(self):
        return self._data


def _with_posts(monkeypatch, docs):
    class _Query:
        def where(self, **_kwargs):
            return self

        def stream(self):
            return iter(docs)

    class _DB:
        def collection(self, _name):
            return _Query()

    monkeypatch.setattr(posts, "get_db", lambda: _DB())


def test_matches_a_published_post_on_the_storage_path(monkeypatch):
    _with_posts(
        monkeypatch,
        [
            _Doc("old", {"status": "published", "content": {"mediaUrls": [f"{PATH}?alt=media&token=T"]}}),
            _Doc("draft", {"status": "draft", "content": {"mediaUrls": [PATH]}}),
            _Doc("gone", {"status": "scheduled", "deletedAt": 1, "content": {"mediaUrls": [PATH]}}),
            _Doc("self", {"status": "scheduled", "content": {"mediaUrls": [PATH]}}),
        ],
    )
    found = posts.find_media_reuse_on_account("acc1", "self", [f"{PATH}?alt=media"])
    assert [r["id"] for r in found] == ["old"]


def test_a_failed_lookup_means_no_warning(monkeypatch):
    def _boom():
        raise RuntimeError("firestore down")

    monkeypatch.setattr(posts, "get_db", _boom)
    assert posts.find_media_reuse_on_account("acc1", "p1", [PATH]) == []


@pytest.fixture
def instagram_post(monkeypatch):
    post = {
        "id": "p1",
        "workspaceId": "ws1",
        "status": "draft",
        "platform": "instagram",
        "accountId": "acc1",
        "content": {"mediaUrls": []},
    }
    writes: list[list[str]] = []
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_a, **_k: post)
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    # Every URL here stands for a library file (attach_media takes no others).
    monkeypatch.setattr(server, "get_media_types_by_url", lambda _wid, urls: {u: "image" for u in urls})
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(
        server, "attach_media_to_post", lambda _pid, urls, _by: writes.append(list(urls))
    )
    return post, writes


async def test_reused_media_attaches_and_warns(monkeypatch, instagram_post):
    _post, writes = instagram_post
    monkeypatch.setattr(
        server,
        "find_media_reuse_on_account",
        lambda *_a: [{"id": "old", "status": "published", "scheduledFor": None}],
    )
    result = await server.attach_media(post_id="p1", media_urls=[PATH])
    assert writes == [[PATH]]
    assert result["success"] is True
    assert result["originalityWarning"]["reusedIn"][0]["id"] == "old"


async def test_fresh_media_carries_no_warning(monkeypatch, instagram_post):
    monkeypatch.setattr(server, "find_media_reuse_on_account", lambda *_a: [])
    result = await server.attach_media(post_id="p1", media_urls=[PATH])
    assert "originalityWarning" not in result


async def test_other_platforms_are_not_looked_up(monkeypatch, instagram_post):
    post, _writes = instagram_post
    post["platform"] = "linkedin"

    def _never(*_a):
        raise AssertionError("looked up media reuse for a LinkedIn post")

    monkeypatch.setattr(server, "find_media_reuse_on_account", _never)
    result = await server.attach_media(post_id="p1", media_urls=[PATH])
    assert "originalityWarning" not in result
