"""create_post `media_urls` (one draft or `posts`) take public links (a library moved in from another tool)."""

from __future__ import annotations

from app.mcp import server

LIB = "https://firebasestorage.googleapis.com/v0/b/x/o/a.mp4"


async def test_library_urls_pass_and_links_are_imported_first(monkeypatch):
    fetched: list[tuple[str, list]] = []

    async def add(wid, url, post_ids):
        fetched.append((url, post_ids))
        return {"success": True, "url": LIB.replace("a.mp4", "b.mp4")}

    monkeypatch.setattr(server, "_add_from_url", add)
    out = await server._library_media_urls("ws1", [LIB, " https://cdn.example.net/v.mp4 "])
    assert out == [LIB, LIB.replace("a.mp4", "b.mp4")]
    assert fetched == [("https://cdn.example.net/v.mp4", [])]
    assert await server._library_media_urls("ws1", None) is None


async def test_a_link_that_cannot_be_fetched_drafts_nothing(monkeypatch):
    async def add(wid, url, post_ids):
        return {"error": "Too many URL uploads in a short time.", "retryAfterSeconds": 60}

    monkeypatch.setattr(server, "_add_from_url", add)
    out = await server._library_media_urls("ws1", ["https://cdn.example.com/v.mp4"])
    assert out["error"].startswith("Too many URL uploads")
    assert out["retryAfterSeconds"] == 60
    assert out["mediaUrl"] == "https://cdn.example.com/v.mp4"
    assert "Nothing was drafted" in out["note"]
