"""A `media_not_in_library` refusal carries the add_media call that fixes it.

`create_post` fetches a public link itself, so what it refuses is a file of
another workspace's library: added in one workspace, then used in the next.
"""

from __future__ import annotations

import json

import pytest

from app.mcp import nextjs_client, server

HOST = "https://firebasestorage.googleapis.com/v0/b/b/o"
OTHER = f"{HOST}/workspaces%2Fws-2%2Fmedia%2Fa.jpg?alt=media&token=t"
GONE = f"{HOST}/workspaces%2Fws-1%2Fmedia%2Fgone.jpg?alt=media&token=t"


@pytest.fixture(autouse=True)
def _workspace(monkeypatch):
    async def _wid(*_a, **_k):
        return "ws-1"

    monkeypatch.setattr(server, "resolve_workspace_id", _wid)
    monkeypatch.setattr(server, "_resolve_wid", _wid)
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")


def _refuse(monkeypatch, name, links):
    def _raise(*_a, **_k):
        raise nextjs_client.InternalRefusal({"error": "media_not_in_library", "message": "m", "notInLibrary": links})

    monkeypatch.setattr(nextjs_client, name, _raise)


async def test_create_post_names_the_import_for_another_workspaces_file(monkeypatch):
    _refuse(monkeypatch, "create_drafts", [OTHER])
    for args in ({"account_id": "acc", "text": "hi"}, {"posts": [{"account_id": "acc", "text": "hi"}]}):
        out = await server.create_post(media_urls=[OTHER], **args)
        assert out["error"] == "media_not_in_library"
        assert f'add_media(urls={json.dumps([OTHER])}, workspace_id="ws-1")' in out["nextStep"]
        assert "create_post takes those" in out["nextStep"]


async def test_attach_media_names_the_import_in_calls_add_media_accepts(monkeypatch):
    links = [f"https://cdn.example.com/{i}.jpg" for i in range(17)]
    _refuse(monkeypatch, "attach_media", links)
    out = await server.attach_media(post_id="p1", media_urls=links)
    assert json.dumps(links[:10]) in out["nextStep"]
    assert json.dumps(links[10:]) in out["nextStep"]
    # Attached by add_media they would be appended, not set as the list.
    assert "attach_to_post_ids" not in out["nextStep"]


async def test_a_missing_file_of_this_workspace_is_not_offered_for_import(monkeypatch):
    _refuse(monkeypatch, "attach_media", [GONE])
    assert "nextStep" not in await server.attach_media(post_id="p1", media_urls=[GONE])
    _refuse(monkeypatch, "attach_media", [GONE, OTHER])
    out = await server.attach_media(post_id="p1", media_urls=[GONE, OTHER])
    assert OTHER in out["nextStep"] and GONE not in out["nextStep"]
