"""list_social_accounts names the accounts paused above the plan's limit (#2629).

They are connected but not publishing, so absent from `accounts`; the answer
lists them with `chooseActiveUrl`, the Connections picker where the owner
chooses which stay active. No tool does it: the AI hands over the link.
"""

from __future__ import annotations

import copy

from app.mcp import nextjs_client, server
from tests.mcp.test_connect_status import _common

PAUSED = [{"id": "acc-li", "platform": "linkedin", "accountName": "Me", "accountHandle": "me"}]


async def test_paused_accounts_come_with_the_picker_link(monkeypatch):
    _common(monkeypatch)
    answer = {"accounts": [], "followers": {}, "pausedAccounts": PAUSED}
    monkeypatch.setattr(nextjs_client, "social_accounts", lambda wid, *, actor_id: copy.deepcopy(answer))
    out = await server.list_social_accounts()
    assert out["pausedAccounts"] == PAUSED
    assert out["chooseActiveUrl"].endswith("/workspace/ws-a/connections?choose=active")
    assert "no disconnect" in out["pausedAdvice"]


async def test_no_paused_accounts_no_link(monkeypatch):
    _common(monkeypatch)
    monkeypatch.setattr(nextjs_client, "social_accounts", lambda wid, *, actor_id: {"accounts": [], "followers": {}})
    out = await server.list_social_accounts()
    assert "pausedAccounts" not in out
    assert "chooseActiveUrl" not in out
