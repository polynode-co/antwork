"""The MCP surface accepts Bluesky as a ninth platform.

Everything the agent knows about a platform comes from the shared rules file
(`platform_rules.json`, generated from the web app's), so most of this is a
check that the rules reached the Python side intact and that the tools read
them: the platform is valid, named in the instructions, and its connect link
is handed out. The counting and media rules are TypeScript's
(`post-readiness.ts`), tested there.
"""

from __future__ import annotations

from app.mcp import platform_rules, server


def test_bluesky_is_a_valid_platform():
    assert "bluesky" in server.VALID_PLATFORMS
    assert platform_rules.PLATFORM_MEDIA_RULES["bluesky"]["displayName"] == "Bluesky"


def test_text_only_bluesky_posts_get_no_media_first_notice():
    assert platform_rules.media_first_notice("bluesky") is None


def test_instructions_name_the_bluesky_limit():
    assert "Bluesky 300" in server._char_limit_sentence()


async def test_connection_urls_include_bluesky_with_its_requirement(monkeypatch):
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

    assert "/connect/bluesky?" in result["connectionUrls"]["bluesky"]
    assert "bluesky" in result["notConnected"]
    assert "app password" in result["requirements"]["bluesky"]
