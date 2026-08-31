"""Deleting a media file a post is still using.

The web media library refuses this — its bulk delete only offers files it
computes as unused — but `delete_media` over MCP did not, so the same operation
had two safety levels and the looser one was the one a model drives on its own
from "tidy up my media library".

The interesting part is not the check, it is what it compares. Firebase Storage
URLs are stored in two different shapes:

    library document   .../file.mp4?alt=media
    post attachment    .../file.mp4?alt=media&token=<uuid>

`ensure_firebase_token` adds the token on read, and posts keep the tokenised
form. So the obvious implementations — `==` or an `array_contains` query on the
library URL — match nothing, for every file, always. That failure is silent and
looks exactly like "not attached", which is worse than having no guard at all.
"""

from __future__ import annotations

from unittest.mock import patch

from app.firestore import posts

PATH = (
    "https://firebasestorage.googleapis.com/v0/b/antwork-app-prd-01"
    ".firebasestorage.app/o/workspaces%2Fws1%2Fmedia%2F1788086924696-clip.mp4"
)
LIBRARY_URL = f"{PATH}?alt=media"
# Placeholder, not a real download token: the match is on the path, so the
# value is never read. A realistic-looking UUID here trips secret scanners.
POST_URL = f"{PATH}?alt=media&token=FAKE-DOWNLOAD-TOKEN"


class _Doc:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self._data = data

    def to_dict(self):
        return self._data


def _with_posts(docs):
    """Patch get_db() so the workspace query streams `docs`."""

    class _Query:
        def where(self, **_kwargs):
            return self

        def stream(self):
            return iter(docs)

    class _DB:
        def collection(self, _name):
            return _Query()

    return patch.object(posts, "get_db", lambda: _DB())


def _post(doc_id, urls, status="scheduled"):
    return _Doc(doc_id, {"content": {"mediaUrls": urls}, "status": status})


class TestFindPostsUsingMedia:
    def test_matches_across_the_token_query_string(self):
        # THE WHOLE POINT. The library URL carries no token and the post's does;
        # comparing the full strings finds nothing.
        with _with_posts([_post("p1", [POST_URL])]):
            found = posts.find_posts_using_media("ws1", LIBRARY_URL)
        assert [p["id"] for p in found] == ["p1"]

    def test_ignores_a_different_file_in_the_same_workspace(self):
        other = f"{PATH.replace('clip.mp4', 'other.mp4')}?alt=media&token=abc"
        with _with_posts([_post("p1", [other])]):
            assert posts.find_posts_using_media("ws1", LIBRARY_URL) == []

    def test_finds_every_post_holding_the_file(self):
        # A file can be attached to several posts; the message tells the user
        # how many places to detach it from.
        with _with_posts([_post("p1", [POST_URL]), _post("p2", [POST_URL])]):
            found = posts.find_posts_using_media("ws1", LIBRARY_URL)
        assert {p["id"] for p in found} == {"p1", "p2"}

    def test_carries_status_so_the_answer_is_actionable(self):
        with _with_posts([_post("p1", [POST_URL], status="failed")]):
            found = posts.find_posts_using_media("ws1", LIBRARY_URL)
        assert found[0]["status"] == "failed"

    def test_survives_posts_with_no_media_or_no_content(self):
        docs = [_post("p1", []), _Doc("p2", {}), _Doc("p3", {"content": None})]
        with _with_posts(docs):
            assert posts.find_posts_using_media("ws1", LIBRARY_URL) == []

    def test_empty_inputs_do_not_query(self):
        assert posts.find_posts_using_media("", LIBRARY_URL) == []
        assert posts.find_posts_using_media("ws1", "") == []

    def test_a_lookup_failure_reports_not_in_use_rather_than_blocking(self):
        # Best-effort by design: the storage blob outlives a deleted library
        # document either way, so refusing every deletion because Firestore
        # hiccuped is the worse trade.
        class _Boom:
            def collection(self, _name):
                raise RuntimeError("firestore unavailable")

        with patch.object(posts, "get_db", lambda: _Boom()):
            assert posts.find_posts_using_media("ws1", LIBRARY_URL) == []
