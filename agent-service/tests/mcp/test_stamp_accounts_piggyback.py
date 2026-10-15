"""The account list rides on every workspace-scoped result.

`list_workspaces` and `list_social_accounts` are called at the start of a conversation in
the product, and those calls often re-ask a question
answered minutes earlier. The lists were already being attached to results —
but only for the iframes to read, and only where a caller opted in, so they
were often absent. The model is now told to read
them, which only works if they are reliably there.

Avatars are the other half: inlining them fetches and base64s an image per
account, and that weight is what pushed `list_social_accounts` past ChatGPT's
tool-result cap on 2026-08-30. The projection drops them, so the piggyback
load must not pay for them.
"""

from __future__ import annotations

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
    """Neutral stamp dependencies; records how accounts were loaded."""
    loads: list[bool] = []

    def _load(_wid, *, inline_avatars=True):
        loads.append(inline_avatars)
        return list(ACCOUNTS)

    monkeypatch.setattr(server, "get_connections_modified_at", lambda _w: 1000)
    monkeypatch.setattr(server, "get_default_workspace_switched_at", _async(None))
    monkeypatch.setattr(server, "get_user_workspaces", _async([{"id": "ws1", "name": "Mine"}]))
    monkeypatch.setattr(server, "get_user_default_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "peek_social_accounts", lambda _w: None)
    monkeypatch.setattr(server, "cache_social_accounts", lambda _w, _a: None)
    monkeypatch.setattr(server, "get_workspace_social_accounts", _load)
    return loads


async def test_accounts_ride_along_without_opting_in(stamped):
    result = await server._stamp_connections({"ok": True}, "ws1")

    assert [a["id"] for a in result["workspaceAccounts"]] == ["a1", "a2"]
    # The whole point: a tool that never asked still carries the list.
    assert stamped == [False]


async def test_the_piggyback_never_pays_for_avatars(stamped):
    await server._stamp_connections({"ok": True}, "ws1")

    assert stamped == [False], "piggyback must load with inline_avatars=False"


async def test_avatars_are_inlined_only_when_a_caller_asks(monkeypatch, stamped):
    monkeypatch.setattr(server, "_inline_previews_for_host", lambda: True)

    await server._stamp_connections({"ok": True}, "ws1", with_avatars=True)

    assert stamped == [True]


async def test_the_projection_stays_lean(stamped):
    result = await server._stamp_connections({"ok": True}, "ws1")

    assert set(result["workspaceAccounts"][0]) == {
        "id",
        "platform",
        "accountName",
        "isActive",
    }


async def test_the_workspace_list_rides_along_too(stamped):
    result = await server._stamp_connections({"ok": True}, "ws1")

    header = result["workspaceHeader"]
    assert header["defaultWorkspaceId"] == "ws1"
    assert header["workspaces"] == [{"id": "ws1", "name": "Mine", "isDefault": True}]


async def test_a_failed_account_read_does_not_break_the_result(monkeypatch, stamped):
    def _boom(_wid, *, inline_avatars=True):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(server, "get_workspace_social_accounts", _boom)

    result = await server._stamp_connections({"ok": True}, "ws1")

    # The stamp is an optimisation; the tool's own answer still ships.
    assert result["ok"] is True
    assert "workspaceAccounts" not in result


async def test_a_single_post_carries_its_own_account(monkeypatch, stamped):
    # The post card draws its author block from this instead of calling
    # list_social_accounts on every mount.
    monkeypatch.setattr(server, "_inline_previews_for_host", lambda: True)
    monkeypatch.setattr(
        server,
        "get_workspace_social_accounts",
        lambda _w, *, inline_avatars=True: [
            {**ACCOUNTS[0], "accountHandle": "iker", "profileImageDataUrl": "data:image/png;base64,AA"},
            ACCOUNTS[1],
        ],
    )

    result = await server._stamp_connections({"id": "p1", "accountId": "a1"}, "ws1", with_avatars=True)

    assert result["postAccount"] == {
        "id": "a1",
        "platform": "x",
        "accountName": "Iker",
        "accountHandle": "iker",
        "profileImageDataUrl": "data:image/png;base64,AA",
    }
    # The model-facing list stays lean.
    assert "profileImageDataUrl" not in result["workspaceAccounts"][0]


async def test_post_account_needs_the_avatar_load(stamped):
    # Results that never paid for avatars do not grow one.
    result = await server._stamp_connections({"id": "p1", "accountId": "a1"}, "ws1")

    assert "postAccount" not in result


async def test_post_account_is_absent_for_an_unknown_account(stamped):
    result = await server._stamp_connections({"id": "p1", "accountId": "gone"}, "ws1", with_avatars=True)

    assert "postAccount" not in result


async def test_an_empty_workspace_says_it_has_nowhere_to_post(monkeypatch, stamped):
    monkeypatch.setattr(server, "get_workspace_social_accounts", lambda _w, *, inline_avatars=True: [])

    result = await server._stamp_connections({"ok": True}, "ws1")

    assert result["workspaceAccounts"] == []
    assert result["workspaceSetup"]["hasSocialAccounts"] is False
    assert "get_connection_urls" in result["workspaceSetup"]["note"]


async def test_only_inactive_accounts_count_as_none(monkeypatch, stamped):
    dead = [{"id": "a1", "platform": "x", "accountName": "Iker", "isActive": False}]
    monkeypatch.setattr(server, "get_workspace_social_accounts", lambda _w, *, inline_avatars=True: dead)

    result = await server._stamp_connections({"ok": True}, "ws1")

    assert result["workspaceSetup"]["hasSocialAccounts"] is False


async def test_a_workspace_with_accounts_carries_no_setup_note(stamped):
    result = await server._stamp_connections({"ok": True}, "ws1")

    assert "workspaceSetup" not in result

