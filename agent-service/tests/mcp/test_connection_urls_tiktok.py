"""With Direct Post enabled, `get_connection_urls` offers
its connect link like any other platform and holds nothing as coming soon.
"""

from __future__ import annotations

from app.mcp import server


async def test_tiktok_gets_a_connect_url(monkeypatch):
    async def _wid(_w):
        return "ws1"

    async def _stamp(result, _wid):
        return result

    monkeypatch.setattr(server, "_resolve_wid", _wid)
    monkeypatch.setattr(server, "_stamp_connections", _stamp)
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "get_workspace_social_accounts", lambda _w: [])
    monkeypatch.setattr(server, "cache_social_accounts", lambda *_a: None)
    monkeypatch.setattr("app.mcp.connect_token.mint_connect_token", lambda *_a: "tok")

    result = await server.get_connection_urls()

    assert "/api/socials/tiktok/connect?" in result["connectionUrls"]["tiktok"]
    assert "tiktok" in result["notConnected"]
    assert result["comingSoon"] == {}
