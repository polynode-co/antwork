"""Uploading a file to a post adds it; it never wipes what is already there.

`attach_chatgpt_file` and `register_uploaded_media` both take an
`attach_to_post_id`, and both used to call `attach_media_to_post(post, [url])`,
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


def test_both_upload_paths_append():
    assert {"attach_chatgpt_file", "register_uploaded_media"} <= _tools_calling("append_media_to_post")
