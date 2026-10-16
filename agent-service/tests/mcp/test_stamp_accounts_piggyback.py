"""The connection stamp: compact everywhere, the full lists only where they are the job.

Until 2026-10-16 the workspace list (`workspaceHeader`) and the account list
(`workspaceAccounts`) rode on EVERY workspace-scoped result, so a create_post
or get_post carried the whole workspace twice. The server is stateless, so it
cannot know what the model has already seen; the stamps let the model work it
out instead. The rule:

  - every workspace-scoped result: `connectionsModifiedAt` + `activeWorkspace
    {id, name, switchedAt}`, plus `workspaceSetup` / pending payment / a recent
    switch only when they apply;
  - `full=True` (list_workspaces, set_default_workspace) adds the two lists.

Avatars stay out of the projection: inlining them is what pushed
`list_social_accounts` past ChatGPT's tool-result cap on 2026-08-30.
"""

from __future__ import annotations

import time

import pytest

from app.mcp import server

ACCOUNTS = [
    {"id": "a1", "platform": "x", "accountName": "Iker", "isActive": True},
    {"id": "a2", "platform": "linkedin", "accountName": "Antwork", "isActive": True},
]


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture
def stamped(monkeypatch):
    """Neutral stamp dependencies; records which account reads ran."""
    reads: dict[str, list[str]] = {"list": [], "exists": []}

    def _load(wid):
        reads["list"].append(wid)
        return list(ACCOUNTS)

    def _exists(wid):
        reads["exists"].append(wid)
        return True

    monkeypatch.setattr(server, "get_connections_modified_at", lambda _w: 1000)
    monkeypatch.setattr(server, "get_default_workspace_switched_at", _async(None))
    monkeypatch.setattr(server, "get_user_workspaces", _async([{"id": "ws1", "name": "Mine"}]))
    monkeypatch.setattr(server, "get_user_default_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "peek_social_accounts", lambda _w: None)
    monkeypatch.setattr(server, "cache_social_accounts", lambda _w, _a: None)
    monkeypatch.setattr(server, "get_workspace_social_accounts", _load)
    monkeypatch.setattr(server, "workspace_has_active_social_account", _exists)
    return reads


async def test_the_compact_stamp_carries_the_two_stamps_and_no_lists(stamped):
    result = await server._stamp_connections({"ok": True}, "ws1")

    assert result["connectionsModifiedAt"] == 1000
    assert result["activeWorkspace"] == {"id": "ws1", "name": "Mine"}
    assert "workspaceAccounts" not in result
    assert "workspaceHeader" not in result


async def test_the_compact_stamp_pays_one_existence_read_not_the_list(stamped):
    await server._stamp_connections({"ok": True}, "ws1")

    assert stamped == {"list": [], "exists": ["ws1"]}


async def test_the_compact_stamp_reuses_a_list_this_request_loaded(monkeypatch, stamped):
    monkeypatch.setattr(server, "peek_social_accounts", lambda _w: [])

    result = await server._stamp_connections({"ok": True}, "ws1")

    assert stamped == {"list": [], "exists": []}
    assert result["workspaceSetup"]["hasSocialAccounts"] is False


async def test_the_full_stamp_carries_both_lists(stamped):
    result = await server._stamp_connections({"ok": True}, "ws1", full=True)

    assert [a["id"] for a in result["workspaceAccounts"]] == ["a1", "a2"]
    assert set(result["workspaceAccounts"][0]) == {"id", "platform", "accountName", "isActive"}
    header = result["workspaceHeader"]
    assert header["defaultWorkspaceId"] == "ws1"
    assert header["workspaces"] == [{"id": "ws1", "name": "Mine", "isDefault": True}]


async def test_a_failed_account_read_does_not_break_the_result(monkeypatch, stamped):
    def _boom(_wid):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(server, "get_workspace_social_accounts", _boom)

    result = await server._stamp_connections({"ok": True}, "ws1", full=True)

    # The stamp is an optimisation; the tool's own answer still ships.
    assert result["ok"] is True
    assert "workspaceAccounts" not in result
    assert "workspaceSetup" not in result


async def test_an_empty_workspace_says_it_has_nowhere_to_post(monkeypatch, stamped):
    monkeypatch.setattr(server, "workspace_has_active_social_account", lambda _w: False)

    result = await server._stamp_connections({"ok": True}, "ws1")

    assert result["workspaceSetup"]["hasSocialAccounts"] is False
    assert "get_connection_urls" in result["workspaceSetup"]["note"]


async def test_only_inactive_accounts_count_as_none(monkeypatch, stamped):
    dead = [{"id": "a1", "platform": "x", "accountName": "Iker", "isActive": False}]
    monkeypatch.setattr(server, "get_workspace_social_accounts", lambda _w: dead)

    result = await server._stamp_connections({"ok": True}, "ws1", full=True)

    assert result["workspaceSetup"]["hasSocialAccounts"] is False


async def test_a_workspace_with_accounts_carries_no_setup_note(stamped):
    result = await server._stamp_connections({"ok": True}, "ws1")

    assert "workspaceSetup" not in result


async def test_a_recent_switch_is_announced(monkeypatch, stamped):
    monkeypatch.setattr(server, "get_default_workspace_switched_at", _async(int(time.time()) - 5))

    result = await server._stamp_connections({"ok": True}, "ws1")

    assert result["activeWorkspace"]["switchedAt"] > 0
    assert "'Mine'" in result["recentWorkspaceSwitch"]


async def test_no_post_account_block(stamped):
    # It drew the MCP-App post card's author block; the card is gone.
    result = await server._stamp_connections({"id": "p1", "accountId": "a1"}, "ws1")

    assert "postAccount" not in result


async def test_the_rule_is_stated_once_in_the_instructions():
    text = server.mcp.instructions or ""

    assert "connectionsModifiedAt" in text and "switchedAt" in text
    assert text.count("workspaceAccounts") == 1
