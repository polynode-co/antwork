"""How a connect ended reaches the AI, and a wrong workspace name comes back with the list.

`connectAttempts` is built by `recentConnectAttempts` (`src/lib/socials/connect-attempts.ts`)
and rides on the internal social-accounts and connect-urls answers; the tools
pass it through only when there is one. Before it, AIs polled
list_social_accounts blind after handing out a link.
"""

from __future__ import annotations

import copy

from app.mcp import connect_token, context, nextjs_client, server

ATTEMPTS = [
    {
        "platform": "facebook",
        "outcome": "failed",
        "reason": "no_facebook_pages_retry_business",
        "at": "2026-11-09T10:00:00.000Z",
        "nextStep": "Facebook found no Page to connect.",
    }
]


def _common(monkeypatch, user_id="u1", wid="ws-a"):
    context.set_user_context(user_id, ["read", "write"])

    async def resolve(_w=None):
        return wid

    async def stamp(payload, _wid, **_kwargs):
        return payload

    async def hint(payload, _wid, **_kwargs):
        return payload

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_with_first_draft_hint", hint)
    monkeypatch.setattr(server, "cache_social_accounts", lambda *_a: None)
    monkeypatch.setattr(server, "ensure_firebase_token", lambda url: url)
    monkeypatch.setattr(connect_token, "mint_connect_token", lambda uid, wid, *a, **k: "tok")


async def test_list_social_accounts_carries_the_attempts_and_the_channel(monkeypatch):
    _common(monkeypatch)
    yt = {"id": "a1", "platform": "youtube", "accountHandle": "@brand", "channelUrl": "https://www.youtube.com/@brand"}
    answer = {"accounts": [yt], "followers": {}, "connectAttempts": ATTEMPTS}
    monkeypatch.setattr(nextjs_client, "social_accounts", lambda wid, *, actor_id, client_name=None: copy.deepcopy(answer))
    out = await server.list_social_accounts()
    assert out["connectAttempts"] == ATTEMPTS
    assert out["accounts"][0]["channelUrl"] == "https://www.youtube.com/@brand"

    monkeypatch.setattr(nextjs_client, "social_accounts", lambda wid, *, actor_id, client_name=None: {"accounts": [], "followers": {}})
    assert "connectAttempts" not in await server.list_social_accounts()


async def test_get_connection_urls_carries_the_attempts(monkeypatch):
    _common(monkeypatch)
    base = {"urls": {"facebook": "https://x/connect/facebook"}, "accounts": [], "expiresAt": "2026-11-09T10:15:00.000Z"}
    monkeypatch.setattr(nextjs_client, "connect_urls", lambda wid, *, actor_id, client_name=None: {**base, "connectAttempts": ATTEMPTS})
    out = await server.get_connection_urls()
    assert out["connectAttempts"] == ATTEMPTS
    assert "connectAttempts" in out["nextStep"]

    monkeypatch.setattr(nextjs_client, "connect_urls", lambda wid, *, actor_id, client_name=None: dict(base))
    assert "connectAttempts" not in await server.get_connection_urls()


async def test_set_default_workspace_with_a_wrong_name_lists_the_workspaces(monkeypatch):
    context.set_user_context("u1", ["write"])

    async def resolve(_w=None):
        return None

    async def workspaces():
        return [{"id": "ws-a", "name": "Acme"}, {"id": "ws-b", "name": "Beta"}]

    def never(*_a, **_k):
        raise AssertionError("nothing is written for a workspace that does not resolve")

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "get_user_workspaces", workspaces)
    monkeypatch.setattr(nextjs_client, "set_default_workspace", never)
    out = await server.set_default_workspace("Acme Inc")
    assert out["error"] == "Workspace not found or access denied."
    assert out["workspaces"] == [{"id": "ws-a", "name": "Acme"}, {"id": "ws-b", "name": "Beta"}]
    assert "Acme Inc" in out["hint"]


def test_a_draft_echoes_the_youtube_channel():
    row = {
        "postId": "p1",
        "text": "hi",
        "accountId": "a1",
        "platform": "youtube",
        "accountHandle": "@brand",
        "channelUrl": "https://www.youtube.com/@brand",
    }
    assert "channelUrl" in server._DRAFT_ROW_KEYS
    result = server._draft_result_from_row(
        "ws-a", row, spec={}, scheduled_for=None, campaign_id=None, media_urls=None, needs_reconnect=[]
    )
    assert result["channelUrl"] == "https://www.youtube.com/@brand"
    assert server._variant_entry(result)["channelUrl"] == "https://www.youtube.com/@brand"
