"""Post results carry their base64 thumbnails once, and only to an iframe.

An `update_post` with two images came back at 184K characters on a CLI host
(2026-10-12): `mediaPreviews` was built for a host that renders no iframe, and
sent twice, under `post` and again spread at the top level.
"""

from unittest.mock import MagicMock

import pytest

from app.firestore import posts as posts_mod
from app.mcp import server


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


def test_get_post_by_id_skips_previews_when_asked(monkeypatch):
    doc = MagicMock(exists=True, id="p1")
    doc.to_dict.return_value = {"workspaceId": "ws1", "content": {"text": "hi", "mediaUrls": ["https://x/a.png"]}}
    db = MagicMock()
    db.collection.return_value.document.return_value.get.return_value = doc
    monkeypatch.setattr(posts_mod, "get_db", lambda: db)
    inline = MagicMock(return_value=["data:image/png;base64,AAAA"])
    monkeypatch.setattr(posts_mod, "_parallel_inline", inline)

    assert posts_mod.get_post_by_id("p1", inline_previews=False)["mediaPreviews"] == []
    inline.assert_not_called()
    assert posts_mod.get_post_by_id("p1")["mediaPreviews"] == ["data:image/png;base64,AAAA"]


@pytest.mark.parametrize("ui", [False, True])
async def test_update_post_previews_follow_the_host_and_are_not_duplicated(monkeypatch, ui):
    post = {"id": "p1", "workspaceId": "ws1", "status": "draft", "platform": "x", "text": "hi", "mediaUrls": ["https://x/a.png"]}
    calls: list[bool] = []

    def _get(_pid, inline_previews=True):
        calls.append(inline_previews)
        return {**post, "mediaPreviews": ["data:..."] if inline_previews else []}

    monkeypatch.setattr(server, "get_post_by_id", _get)
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "update_post", lambda **kw: True)
    monkeypatch.setattr(server, "host_supports_ui", lambda: ui)
    monkeypatch.setattr(server, "_stamp_connections", lambda r, *a, **k: _async(r)())

    result = await server.update_post_tool(post_id="p1", text="edited")

    assert calls == [False, ui]
    assert "post" not in result
    assert result["mediaPreviews"] == (["data:..."] if ui else [])
