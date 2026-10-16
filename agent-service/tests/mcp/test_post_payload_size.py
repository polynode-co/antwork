"""Results carry plain URLs and no inline bytes: nothing renders them any more.

An `update_post` with two images came back at 184K characters on a CLI host
(2026-10-12): `mediaPreviews` was built for the MCP-App iframes, and sent
twice, under `post` and again spread at the top level. The iframes are gone
(2026-10-16), and so is every base64 copy that existed for them: post
`mediaPreviews`, media `previewDataUrl`, account `profileImageDataUrl`.

The docs below deliberately STORE a `previewDataUrl`, as older media docs in
prd do, to prove a stored one is not passed through either.
"""

import json
import re
from unittest.mock import MagicMock

from app.firestore import posts as posts_mod
from app.firestore import social_accounts as accounts_mod
from app.mcp import server
from app.storage import firebase_storage

_INLINE_BYTES = re.compile(r"data:|;base64,", re.IGNORECASE)
_STORED_PREVIEW = "data:image/jpeg;base64,/9j/AAAA"
_IMG = "https://firebasestorage.googleapis.com/v0/b/b/o/a.png?alt=media&token=t"
_VID = "https://firebasestorage.googleapis.com/v0/b/b/o/v.mp4?alt=media&token=t"


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


def _assert_no_inline_bytes(payload) -> None:
    text = json.dumps(payload, default=str)
    assert not _INLINE_BYTES.search(text), text


def _doc(doc_id: str, data: dict) -> MagicMock:
    doc = MagicMock(exists=True, id=doc_id)
    doc.to_dict.return_value = data
    return doc


def _no_storage_fetch(monkeypatch) -> None:
    """Any download from storage would mean something is still inlining."""
    monkeypatch.setattr(firebase_storage.storage, "bucket", MagicMock(side_effect=AssertionError("fetched")))


def test_get_post_by_id_returns_plain_media_urls(monkeypatch):
    _no_storage_fetch(monkeypatch)
    db = MagicMock()
    db.collection.return_value.document.return_value.get.return_value = _doc(
        "p1", {"workspaceId": "ws1", "content": {"text": "hi", "mediaUrls": [_IMG, _VID]}}
    )
    monkeypatch.setattr(posts_mod, "get_db", lambda: db)

    post = posts_mod.get_post_by_id("p1")

    assert post["mediaUrls"] == [_IMG, _VID]
    assert "mediaPreviews" not in post
    _assert_no_inline_bytes(post)


def test_media_listing_does_not_pass_a_stored_preview_through(monkeypatch):
    _no_storage_fetch(monkeypatch)
    stored = {"workspaceId": "ws1", "url": _VID, "type": "video", "uploadedAt": "2026-10-01", "previewDataUrl": _STORED_PREVIEW}
    db = MagicMock()
    query = db.collection.return_value.where.return_value
    query.order_by.return_value.limit.return_value.stream.return_value = [_doc("m1", stored)]
    query.limit.return_value.stream.return_value = [_doc("m1", stored)]
    db.collection.return_value.document.return_value.get.return_value = _doc("m1", stored)
    monkeypatch.setattr(posts_mod, "get_db", lambda: db)

    items, _ = posts_mod.get_workspace_media("ws1")
    one = posts_mod.get_media_by_id("m1")

    assert [i["url"] for i in items] == [_VID]
    assert one["url"] == _VID
    _assert_no_inline_bytes({"items": items, "one": one})


def test_social_accounts_carry_the_plain_avatar_url(monkeypatch):
    avatar = "https://media.licdn.com/dms/image/avatar.jpg"
    db = MagicMock()
    db.collection.return_value.where.return_value.where.return_value.stream.return_value = [
        _doc("a1", {"platform": "linkedin", "accountName": "Iker", "profileImageUrl": avatar})
    ]
    monkeypatch.setattr(accounts_mod, "get_db", lambda: db)

    [account] = accounts_mod.get_workspace_social_accounts("ws1")

    assert account["profileImageUrl"] == avatar
    assert "profileImageDataUrl" not in account
    _assert_no_inline_bytes(account)


async def test_update_post_result_has_no_inline_bytes_and_no_duplicate(monkeypatch):
    post = {"id": "p1", "workspaceId": "ws1", "status": "draft", "platform": "x", "text": "hi", "mediaUrls": [_IMG]}
    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(post))
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "update_post", lambda **kw: True)
    monkeypatch.setattr(server, "_stamp_connections", lambda r, *a, **k: _async(r)())

    result = await server.update_post_tool(post_id="p1", text="edited")

    assert "post" not in result
    assert result["mediaUrls"] == [_IMG]
    _assert_no_inline_bytes(result)


def test_the_inlining_helpers_are_gone():
    for name in ("to_inline_data_url", "extract_video_thumbnail_data_url", "extract_pdf_thumbnail_data_url"):
        assert not hasattr(firebase_storage, name), name
    assert not hasattr(posts_mod, "_parallel_inline")
