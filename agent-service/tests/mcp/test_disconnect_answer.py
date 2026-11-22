"""Asking the AI to disconnect or replace an account (#3218).

No tool does it (it can change the bill): `list_social_accounts` carries the
workspace's `connectionsUrl`, and the missing-capability answer names that link,
how to disconnect there, and what happens to the account's scheduled posts.
"""

from __future__ import annotations

import pytest

from app.mcp import nextjs_client, server
from app.mcp.missing_capability_answers import answer_for
from tests.mcp.test_connect_status import _common

ASKS = [
    "Disconnect a Facebook Page and keep the other accounts",
    "Replace a connected Facebook Page with another Page",
    "Remove the connected TikTok account",
]


@pytest.mark.parametrize("ask", ASKS)
def test_answer_names_the_link_and_the_scheduled_posts(ask):
    text = answer_for(ask)
    assert "connectionsUrl" in text
    assert "list_social_accounts" in text
    assert "Disconnect" in text
    assert "scheduled posts go back to drafts" in text


async def test_list_social_accounts_carries_the_connections_link(monkeypatch):
    _common(monkeypatch)
    monkeypatch.setattr(nextjs_client, "social_accounts", lambda wid, *, actor_id: {"accounts": [], "followers": {}})
    out = await server.list_social_accounts()
    assert out["connectionsUrl"].endswith("/workspace/ws-a/connections")


def test_removed_disconnect_tool_points_to_the_link():
    hint = server.REMOVED_TOOLS["disconnect_social_account"]
    assert "connectionsUrl" in hint
    assert "scheduled posts go back to drafts" in hint
