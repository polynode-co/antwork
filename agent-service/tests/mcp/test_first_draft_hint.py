"""A connected workspace with no posts is told, as a fact, that a first draft is one call away.

A new sign-up can connect both an AI client and a social account, have their model call only read-only tools, and leave with no post. The hint rides on those read-only results. Pinned here: when it
appears, what it costs in Firestore reads, and that it never breaks a result.
"""

from __future__ import annotations

import re
from unittest.mock import MagicMock

import pytest

from app.firestore import posts as posts_fs
from app.firestore import social_accounts as accounts_fs
from app.mcp import server

WID = "ws1"
ACCOUNTS = [{"id": "a1", "platform": "x", "accountName": "Iker", "isActive": True}]


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture
def reads(monkeypatch):
    """Stub both existence checks and count how often each one is paid."""
    state = {"has_posts": False, "has_accounts": True, "posts_reads": 0, "account_reads": 0}

    def _posts(_wid):
        state["posts_reads"] += 1
        return state["has_posts"]

    def _accounts(_wid):
        state["account_reads"] += 1
        return state["has_accounts"]

    monkeypatch.setattr(server, "workspace_has_posts", _posts)
    monkeypatch.setattr(server, "workspace_has_active_social_account", _accounts)
    monkeypatch.setattr(server, "peek_social_accounts", lambda _w: None)
    return state


@pytest.fixture
def stamped(monkeypatch):
    monkeypatch.setattr(server, "get_connections_modified_at", lambda _w: 1000)
    monkeypatch.setattr(server, "get_default_workspace_switched_at", _async(None))
    monkeypatch.setattr(server, "get_user_workspaces", _async([{"id": WID, "name": "Mine"}]))
    monkeypatch.setattr(server, "get_user_default_workspace_id", _async(WID))
    monkeypatch.setattr(server, "cache_social_accounts", lambda _w, _a: None)
    monkeypatch.setattr(
        server, "get_workspace_social_accounts", lambda _w: list(ACCOUNTS)
    )
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))


# --- the helper -------------------------------------------------------------


async def test_hint_appears_for_accounts_and_no_posts(reads):
    out = await server._with_first_draft_hint({"workspaceAccounts": ACCOUNTS}, WID)

    assert out["nextStep"] == server.FIRST_DRAFT_NEXT_STEP
    # Accounts were already on the payload, so only the posts check is paid.
    assert (reads["posts_reads"], reads["account_reads"]) == (1, 0)


async def test_no_hint_once_the_workspace_has_a_post(reads):
    reads["has_posts"] = True

    out = await server._with_first_draft_hint({"workspaceAccounts": ACCOUNTS}, WID)

    assert "nextStep" not in out


async def test_no_accounts_costs_no_read_and_points_at_connecting(reads):
    out = await server._with_first_draft_hint({"workspaceAccounts": []}, WID)

    assert out["nextStep"] == server.NO_ACCOUNTS_NEXT_STEP
    assert (reads["posts_reads"], reads["account_reads"]) == (0, 0)


async def test_inactive_accounts_do_not_count(reads):
    out = await server._with_first_draft_hint(
        {"workspaceAccounts": [{**ACCOUNTS[0], "isActive": False}]}, WID
    )

    assert out["nextStep"] == server.NO_ACCOUNTS_NEXT_STEP
    assert reads["posts_reads"] == 0


async def test_unknown_accounts_ask_posts_first(reads):
    # A workspace with posts settles it in one read.
    reads["has_posts"] = True

    out = await server._with_first_draft_hint({}, WID)

    assert "nextStep" not in out
    assert (reads["posts_reads"], reads["account_reads"]) == (1, 0)


async def test_unknown_accounts_pay_at_most_two_reads(reads):
    out = await server._with_first_draft_hint({}, WID)

    assert out["nextStep"] == server.FIRST_DRAFT_NEXT_STEP
    assert (reads["posts_reads"], reads["account_reads"]) == (1, 1)


async def test_unknown_accounts_none_connected(reads):
    reads["has_accounts"] = False

    out = await server._with_first_draft_hint({}, WID)

    assert out["nextStep"] == server.NO_ACCOUNTS_NEXT_STEP
    assert (reads["posts_reads"], reads["account_reads"]) == (1, 1)


async def test_no_accounts_from_the_caller_or_the_stamp(reads):
    explicit = await server._with_first_draft_hint({}, WID, has_active_account=False)
    stamp = await server._with_first_draft_hint(
        {"workspaceSetup": {"hasSocialAccounts": False}}, WID
    )

    assert explicit["nextStep"] == stamp["nextStep"] == server.NO_ACCOUNTS_NEXT_STEP
    assert (reads["posts_reads"], reads["account_reads"]) == (0, 0)


async def test_no_accounts_never_overwrites_or_touches_errors(reads):
    theirs = await server._with_first_draft_hint(
        {"workspaceAccounts": [], "nextStep": "theirs"}, WID
    )
    error = await server._with_first_draft_hint({"error": "nope"}, WID, has_active_account=False)

    assert theirs["nextStep"] == "theirs"
    assert "nextStep" not in error


async def test_request_cache_answers_the_account_side(reads, monkeypatch):
    monkeypatch.setattr(server, "peek_social_accounts", lambda _w: list(ACCOUNTS))

    out = await server._with_first_draft_hint({}, WID)

    assert out["nextStep"] == server.FIRST_DRAFT_NEXT_STEP
    assert reads["account_reads"] == 0


async def test_an_existing_next_step_is_never_overwritten(reads):
    out = await server._with_first_draft_hint(
        {"workspaceAccounts": ACCOUNTS, "nextStep": "theirs"}, WID
    )

    assert out["nextStep"] == "theirs"
    assert reads["posts_reads"] == 0


async def test_error_payloads_are_left_alone(reads):
    out = await server._with_first_draft_hint({"error": "nope"}, WID, has_active_account=True)

    assert "nextStep" not in out
    assert reads["posts_reads"] == 0


async def test_a_failed_read_ships_the_result_without_the_hint(monkeypatch, reads):
    def _boom(_wid):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(server, "workspace_has_posts", _boom)

    out = await server._with_first_draft_hint({"ok": True, "workspaceAccounts": ACCOUNTS}, WID)

    assert out["ok"] is True
    assert "nextStep" not in out


@pytest.mark.parametrize("text", [server.FIRST_DRAFT_NEXT_STEP, server.NO_ACCOUNTS_NEXT_STEP])
def test_the_hint_is_written_as_facts_not_orders(text):
    # ChatGPT flags imperative tool output as a "Suspicious Instruction".
    assert not re.search(r"\b(must|should|always|never|now|ask|call|tell)\b", text, re.I)
    assert not re.search(r"[A-Z]{4,}", text), "no shouting"


def test_the_hints_name_the_tool_that_comes_next():
    # The first draft names the protocol's first two steps, in order.
    text = server.FIRST_DRAFT_NEXT_STEP
    assert text.index("get_post_context") < text.index("create_post")
    assert "get_connection_urls" in server.NO_ACCOUNTS_NEXT_STEP


# --- the tools ---------------------------------------------------------------


async def test_list_social_accounts_carries_it(reads, stamped, monkeypatch):
    # The request-scoped account cache, as in production: the list this tool
    # loads is what the stamp reads, so neither check costs an account read.
    store: dict = {}
    monkeypatch.setattr(server, "cache_social_accounts", lambda w, a: store.__setitem__(w, a))
    monkeypatch.setattr(server, "peek_social_accounts", lambda w: store.get(w))

    out = await server.list_social_accounts()

    assert out["nextStep"] == server.FIRST_DRAFT_NEXT_STEP
    assert (reads["posts_reads"], reads["account_reads"]) == (1, 0)


async def test_list_social_accounts_without_accounts_pays_nothing(reads, stamped, monkeypatch):
    monkeypatch.setattr(
        server, "get_workspace_social_accounts", lambda _w: []
    )

    out = await server.list_social_accounts()

    assert out["nextStep"] == server.NO_ACCOUNTS_NEXT_STEP
    assert reads["posts_reads"] == 0


async def test_get_performance_without_accounts_points_at_connecting(reads, stamped, monkeypatch):
    monkeypatch.setattr(server, "get_workspace_social_accounts", lambda _w: [])
    reads["has_accounts"] = False
    monkeypatch.setattr(server.nextjs_client, "get_performance", lambda *_a, **_k: {"rows": []})

    out = await server.get_performance()

    assert out["nextStep"] == server.NO_ACCOUNTS_NEXT_STEP


async def test_list_workspaces_without_accounts_points_at_connecting(reads, stamped, monkeypatch):
    monkeypatch.setattr(server, "get_workspace_social_accounts", lambda _w: [])
    reads["has_accounts"] = False
    snap = MagicMock()
    snap.exists = True
    snap.to_dict.return_value = {"email": "someone@example.com"}
    mock_db = MagicMock()
    mock_db.collection.return_value.document.return_value.get.return_value = snap
    monkeypatch.setattr("app.firestore.client.get_db", lambda: mock_db)
    monkeypatch.setattr(server.nextjs_client, "get_post_quota", lambda _uid: {})
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))

    out = await server.list_workspaces()

    assert out["nextStep"] == server.NO_ACCOUNTS_NEXT_STEP


async def test_get_post_context_carries_it(reads, monkeypatch):
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(
        server,
        "_resolve_account_for_platform",
        lambda _w, _p, _a: {"id": "a1", "platform": "x", "accountName": "Iker"},
    )
    monkeypatch.setattr(server, "get_workspace", lambda _w: {"name": "Mine"})
    monkeypatch.setattr(server, "_context_posts_for_accounts", _async({"a1": []}))
    monkeypatch.setattr(server, "_pinterest_board_context", _async({}))

    out = await server.get_post_context(platform="x")

    assert out["account"]["accountId"] == "a1"
    assert out["nextStep"] == server.FIRST_DRAFT_NEXT_STEP
    assert (reads["posts_reads"], reads["account_reads"]) == (1, 0)


async def test_get_performance_carries_it_only_when_empty(reads, stamped, monkeypatch):
    monkeypatch.setattr(server.nextjs_client, "get_performance", lambda *_a, **_k: {"rows": []})

    out = await server.get_performance()

    assert out["nextStep"] == server.FIRST_DRAFT_NEXT_STEP


async def test_get_performance_with_rows_skips_the_read(reads, stamped, monkeypatch):
    row = {"postId": "p1", "text": "hi", "platform": "x", "metrics": {}, "engagement": 0}
    monkeypatch.setattr(server.nextjs_client, "get_performance", lambda *_a, **_k: {"rows": [row]})

    out = await server.get_performance()

    assert "nextStep" not in out
    assert reads["posts_reads"] == 0


async def test_list_workspaces_carries_it_for_the_resolved_workspace(reads, stamped, monkeypatch):
    # `whoami` carried it until 2026-10-16; list_workspaces is its successor
    # as the call a session opens with.
    snap = MagicMock()
    snap.exists = True
    snap.to_dict.return_value = {"email": "someone@example.com"}
    mock_db = MagicMock()
    mock_db.collection.return_value.document.return_value.get.return_value = snap
    monkeypatch.setattr("app.firestore.client.get_db", lambda: mock_db)
    monkeypatch.setattr(server.nextjs_client, "get_post_quota", lambda _uid: {})
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))

    out = await server.list_workspaces()

    assert out["nextStep"] == server.FIRST_DRAFT_NEXT_STEP


async def test_list_workspaces_without_a_resolvable_workspace_reads_nothing(reads, stamped, monkeypatch):
    snap = MagicMock()
    snap.exists = True
    snap.to_dict.return_value = {}
    mock_db = MagicMock()
    mock_db.collection.return_value.document.return_value.get.return_value = snap
    monkeypatch.setattr("app.firestore.client.get_db", lambda: mock_db)
    monkeypatch.setattr(server.nextjs_client, "get_post_quota", lambda _uid: {})
    monkeypatch.setattr(server, "resolve_workspace_id", _async(None))

    out = await server.list_workspaces()

    assert "nextStep" not in out
    assert reads["posts_reads"] == 0


# --- the Firestore checks are one-document queries --------------------------


@pytest.mark.parametrize(
    ("module", "fn"),
    [
        (posts_fs, posts_fs.workspace_has_posts),
        (accounts_fs, accounts_fs.workspace_has_active_social_account),
    ],
)
@pytest.mark.parametrize("found", [True, False])
def test_existence_checks_limit_to_one(monkeypatch, module, fn, found):
    query = MagicMock()
    query.where.return_value = query
    query.limit.return_value = query
    query.stream.return_value = iter([object()] if found else [])
    db = MagicMock()
    db.collection.return_value = query
    monkeypatch.setattr(module, "get_db", lambda: db)

    assert fn(WID) is found
    query.limit.assert_called_once_with(1)
