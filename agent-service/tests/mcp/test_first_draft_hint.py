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

    def _no_links(*_a, **_k):
        raise RuntimeError("connect links unavailable in this test")

    monkeypatch.setattr(server, "workspace_has_posts", _posts)
    monkeypatch.setattr(server, "workspace_has_active_social_account", _accounts)
    monkeypatch.setattr(server, "peek_social_accounts", lambda _w: None)
    # The no-accounts step asks the app for links; without them it names
    # get_connection_urls (the `links` fixture below gives it some).
    monkeypatch.setattr(server.nextjs_client, "connect_urls", _no_links)
    return state


LINKS = {
    "urls": {"instagram": "https://antwork.io/c/ig", "linkedin": "https://antwork.io/c/li"},
    "requirements": {"instagram": "A Professional account"},
    "expiresAt": "2026-11-22T18:00:00Z",
    "accounts": [],
}


@pytest.fixture
def links(monkeypatch, reads):
    calls = []

    def _route(wid, *, actor_id, client_name=None):
        calls.append(wid)
        return dict(LINKS)

    monkeypatch.setattr(server.nextjs_client, "connect_urls", _route)
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "get_client_name", lambda: "Claude")
    return calls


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


# --- the connect links ride on the no-accounts step (#3220) ------------------


async def test_no_accounts_carries_the_connect_links(links):
    out = await server._with_first_draft_hint({"workspaceAccounts": []}, WID)

    assert out["nextStep"] == server.NO_ACCOUNTS_LINKS_NEXT_STEP
    assert out["connectionUrls"] == LINKS["urls"]
    assert out["requirements"] == LINKS["requirements"]
    assert out["expiresAt"] == LINKS["expiresAt"]
    assert links == [WID]


async def test_links_bring_the_copy_note_when_the_client_needs_it(links, monkeypatch):
    monkeypatch.setattr(
        server.nextjs_client,
        "connect_urls",
        lambda wid, *, actor_id, client_name=None: {**LINKS, "copyUrls": {"instagram": "https://x"}},
    )

    out = await server._with_first_draft_hint({}, WID, has_active_account=False)

    assert out["copyUrls"] == {"instagram": "https://x"}
    assert out["nextStep"].endswith(server.CONNECT_COPY_NEXT_STEP)


async def test_a_workspace_with_accounts_never_builds_links(links):
    await server._with_first_draft_hint({"workspaceAccounts": ACCOUNTS}, WID)

    assert links == []


@pytest.mark.parametrize(
    "answer", [{"urls": {}}, {**LINKS, "accountLimit": {"nextStep": "Upgrade first."}}]
)
async def test_no_links_or_a_full_plan_keeps_the_plain_step(links, monkeypatch, answer):
    monkeypatch.setattr(
        server.nextjs_client, "connect_urls", lambda wid, *, actor_id, client_name=None: answer
    )

    out = await server._with_first_draft_hint({}, WID, has_active_account=False)

    assert out["nextStep"] == server.NO_ACCOUNTS_NEXT_STEP
    assert "connectionUrls" not in out


async def test_get_post_context_with_nothing_connected_hands_out_the_links(links, monkeypatch):
    refusal = {"error": "no accounts", "code": "no_connected_account"}
    monkeypatch.setattr(
        server.nextjs_client, "post_context", lambda wid, *, actor_id, **_k: {"result": dict(refusal)}
    )

    out = await server._post_context_via_next(WID, single_platform=None)

    assert out["code"] == "no_connected_account"
    assert out["connectionUrls"] == LINKS["urls"]
    assert out["nextStep"] == server.NO_ACCOUNTS_LINKS_NEXT_STEP


async def test_get_post_context_for_a_named_platform_keeps_its_own_link(links, monkeypatch):
    refusal = {"error": "no ig", "code": "no_connected_account", "connectUrl": "https://c", "nextStep": "theirs"}
    monkeypatch.setattr(
        server.nextjs_client, "post_context", lambda wid, *, actor_id, **_k: {"result": dict(refusal)}
    )

    out = await server._post_context_via_next(WID, single_platform="instagram", platform="instagram")

    assert out == refusal
    assert links == []


@pytest.mark.parametrize(("has_accounts", "posts"), [(False, []), (True, []), (False, [{"id": "p"}])])
async def test_list_posts_links_only_an_empty_workspace(links, stamped, monkeypatch, reads, has_accounts, posts):
    reads["has_accounts"] = has_accounts
    monkeypatch.setattr(server, "_pending_payment_accounts", _async([]))
    monkeypatch.setattr(server, "_recent_failures", _async([]))
    monkeypatch.setattr(server, "cache_pending_payment_accounts", lambda _w, _p: None)
    monkeypatch.setattr(server, "_signed_posts", lambda p: p)
    monkeypatch.setattr(
        server.nextjs_client, "list_posts", lambda wid, *, actor_id, **_k: {"posts": list(posts)}
    )

    out = await server._list_posts_via_next(WID)

    empty = not has_accounts and not posts
    assert ("connectionUrls" in out) is empty
    assert (out.get("nextStep") == server.NO_ACCOUNTS_LINKS_NEXT_STEP) is empty


@pytest.mark.parametrize(
    "text",
    [server.FIRST_DRAFT_NEXT_STEP, server.NO_ACCOUNTS_NEXT_STEP, server.NO_ACCOUNTS_LINKS_NEXT_STEP],
)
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


async def test_list_workspaces_without_a_resolvable_workspace_reads_nothing(reads, stamped, monkeypatch):
    snap = MagicMock()
    snap.exists = True
    snap.to_dict.return_value = {}
    mock_db = MagicMock()
    mock_db.collection.return_value.document.return_value.get.return_value = snap
    monkeypatch.setattr("app.firestore.client.get_db", lambda: mock_db)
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


# --- the first-post offer (#2721) --------------------------------------------


async def test_offer_names_the_account_it_is_for(reads):
    out = await server._with_first_draft_hint({"workspaceAccounts": ACCOUNTS}, WID)

    assert out["firstDraft"] == {"accountId": "a1", "platform": "x", "accountName": "Iker"}
    assert "approve" in out["nextStep"] and "name and website" in out["nextStep"]


async def test_offer_on_get_post_context_targets_that_account(reads):
    payload = {"account": {"accountId": "yt1", "platform": "youtube", "accountName": "Chan"}}

    out = await server._with_first_draft_hint(payload, WID, has_active_account=True)

    assert out["firstDraft"]["accountId"] == "yt1"
    # A video network: the caption goes first, the file after.
    assert out["nextStep"] == server.FIRST_DRAFT_NEXT_STEP + server.FIRST_DRAFT_MEDIA_NOTE


async def test_offer_skips_an_inactive_account(reads):
    accounts = [{"id": "off", "platform": "x", "isActive": False}, *ACCOUNTS]

    out = await server._with_first_draft_hint({"accounts": accounts}, WID, has_active_account=True)

    assert out["firstDraft"]["accountId"] == "a1"


def test_media_note_is_stated_as_facts():
    text = server.FIRST_DRAFT_MEDIA_NOTE
    assert not re.search(r"\b(must|should|always|never|now|ask|call|tell)\b", text, re.I)
