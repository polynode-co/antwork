"""Uploading a file to a post adds it; it never wipes what is already there.

`attach_chatgpt_file` and `register_uploaded_media` (both folded into
`add_media` on 2026-10-16) used to call `attach_media_to_post(post, [url])`,
which SETS the list. Uploading the second image of a carousel therefore
silently removed the first, which made `register_uploaded_media`
destructive in effect.

`attach_media` is the one tool meant to set the whole list (an empty list
clears it), and it is annotated destructive. Every other path appends.
"""

import ast
import inspect

from google.cloud.firestore_v1 import ArrayUnion

from app.firestore import posts
from app.mcp import server


class _Doc:
    def __init__(self, writes):
        self._writes = writes

    def update(self, fields):
        self._writes.append(fields)


class _Db:
    def __init__(self, writes):
        self._writes = writes

    def collection(self, _name):
        return self

    def document(self, _post_id):
        return _Doc(self._writes)


def test_append_media_to_post_is_an_atomic_union(monkeypatch):
    writes: list[dict] = []
    monkeypatch.setattr(posts, "get_db", lambda: _Db(writes))

    posts.append_media_to_post("p1", "https://example.com/b.jpg", "u1")

    (fields,) = writes
    value = fields["content.mediaUrls"]
    assert isinstance(value, ArrayUnion)
    assert list(value.values) == ["https://example.com/b.jpg"]


def test_append_takes_several_urls_in_one_write(monkeypatch):
    writes: list[dict] = []
    monkeypatch.setattr(posts, "get_db", lambda: _Db(writes))

    posts.append_media_to_post("p1", ["https://x/a.jpg", "https://x/b.jpg"], "u1")

    (fields,) = writes
    assert list(fields["content.mediaUrls"].values) == ["https://x/a.jpg", "https://x/b.jpg"]


def _tools_calling(name: str) -> set[str]:
    """Names of the async functions in server.py that reference `name`."""
    tree = ast.parse(inspect.getsource(server))
    found = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef):
            for inner in ast.walk(node):
                if isinstance(inner, ast.Name) and inner.id == name:
                    found.add(node.name)
    return found


def test_only_attach_media_replaces_a_posts_media():
    assert _tools_calling("attach_media_to_post") == {"attach_media"}


def test_every_add_media_source_appends():
    # One shared helper appends for all of them, so they answer in one shape.
    assert _tools_calling("append_media_to_post") == {"_attach_to_posts"}
    assert {"_stored_response", "_add_library_items"} <= _tools_calling("_attach_to_posts")
    assert {"_add_chatgpt_file", "_add_from_url"} <= _tools_calling("_stored_response")


def test_the_upload_endpoint_appends_through_the_same_helper():
    from app.uploads import router

    source = inspect.getsource(router)
    assert "_attach_to_posts" in source
    assert "attach_media_to_post" not in source
