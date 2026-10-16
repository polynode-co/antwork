"""TikTok is held behind "Coming soon".

An unaudited client has every public post refused, so a connect link would
only move the failure to the first publish. `get_connection_urls` must not
offer one, and must say why instead of silently dropping the platform.
"""

from __future__ import annotations

from app.mcp import server


async def test_tiktok_has_no_connect_url_and_says_why(monkeypatch):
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

    assert "tiktok" not in result["connectionUrls"]
    assert "tiktok" not in result["notConnected"]
    assert "linkedin" in result["connectionUrls"]
    assert result["comingSoon"]["tiktok"]
