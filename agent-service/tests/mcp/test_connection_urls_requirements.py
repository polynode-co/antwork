"""`get_connection_urls` states each platform's account requirement as a fact.

Instagram refuses a personal account on its own sign-in screen, so a user who
clicks the link with one never reaches our callback to hear why. The note comes
from the shared platform rules (`connectRequirements`), so the web app and the
MCP server say the same thing.
"""

from __future__ import annotations

import re

from app.mcp import connect_token, platform_rules, server


async def _connection_urls(monkeypatch):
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
    return await server.get_connection_urls()


async def test_instagram_requirement_rides_beside_its_link(monkeypatch):
    result = await _connection_urls(monkeypatch)

    note = result["requirements"]["instagram"]
    assert note == platform_rules.CONNECT_REQUIREMENTS["instagram"]
    assert "Professional" in note
    assert "Business or Creator" in note


async def test_requirements_only_name_platforms_with_a_link(monkeypatch):
    result = await _connection_urls(monkeypatch)

    assert set(result["requirements"]) <= set(result["connectionUrls"])


def test_requirement_text_is_facts_not_instructions():
    for note in platform_rules.CONNECT_REQUIREMENTS.values():
        assert not re.search(r"\b(must|should|ask|call|tell)\b", note, re.IGNORECASE), note


def test_connect_link_outlives_a_detour_but_not_the_signed_state():
    # Long enough to go switch an Instagram account to Professional and come
    # back; under the 30-minute signed connect state the callback verifies.
    assert 600 <= connect_token.SOCIAL_CONNECT_TTL < 30 * 60
