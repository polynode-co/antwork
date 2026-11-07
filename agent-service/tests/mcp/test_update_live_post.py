"""update_post on a published post: `text` alone goes to Next.js, which edits
the live post where the platform allows it; anything else is still refused.
"""

from __future__ import annotations

from app.mcp import server

LIVE = {"id": "p1", "workspaceId": "ws1", "status": "published", "platform": "linkedin"}


def _wire(monkeypatch, scopes_ok: bool = True):
    sent: list[dict] = []
    scopes: list[str] = []

    async def resolve(_wid):
        return "ws1"

    async def via_next(post, wid, post_id, **kwargs):
        sent.append({"post_id": post_id, **kwargs})
        return {"success": True, "postId": post_id, "updatedFields": ["text"], "editedLive": True}

    def require(scope):
        scopes.append(scope)
        if not scopes_ok:
            raise RuntimeError("missing scope")

    monkeypatch.setattr(server, "get_post_by_id", lambda _pid: dict(LIVE))
    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "_update_post_via_next", via_next)
    monkeypatch.setattr(server, "require_scope", require)
    return sent, scopes


async def test_text_alone_edits_the_live_post_with_the_publish_scope(monkeypatch):
    sent, scopes = _wire(monkeypatch)

    out = await server.update_post_tool(post_id="p1", text="Fixed typo")

    assert out["editedLive"] is True
    assert "publish" in scopes
    assert sent[0]["text"] == "Fixed typo" and sent[0]["reschedule"] is False
    assert all(sent[0][k] is None for k in ("hashtags", "status", "scheduled_for", "account_id"))


async def test_anything_beside_text_is_still_refused(monkeypatch):
    sent, _ = _wire(monkeypatch)

    out = await server.update_post_tool(post_id="p1", text="Fixed", hashtags=["ai"])

    assert out["error"] == "post_already_published"
    assert "LinkedIn" in out["message"]
    assert sent == []


async def test_no_text_is_refused(monkeypatch):
    sent, _ = _wire(monkeypatch)

    out = await server.update_post_tool(post_id="p1", goal="Promote")

    assert out["error"] == "post_already_published"
    assert sent == []
