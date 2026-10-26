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


def test_the_upload_endpoint_appends_through_the_same_helper():
    from app.uploads import router

    source = inspect.getsource(router)
    assert "_attach_to_posts" in source
    assert "attach_media_to_post" not in source
