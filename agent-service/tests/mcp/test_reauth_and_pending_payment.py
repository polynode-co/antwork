"""Two connection states the MCP surface used to report differently from the web.

Threads: `_build_reauth_url` returned None for it, so the connections panel and
the publish refusal fell back to the plain connect link. Its connect route
honours `reauthenticate` + `accountId` like every other platform's.

Pending payment: an account connected past the free allowance is parked as
`billingState: pending_payment` with `isActive: false`. Every active-only list
dropped it, and the publish guard called it "not connected", so a user who had
just connected an account was told it did not exist and given no way to pay.
"""

from __future__ import annotations

from urllib.parse import parse_qs, urlparse

import pytest

from app.firestore import social_accounts
from app.mcp import server


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


# --- Threads reauth ---------------------------------------------------------


def test_threads_gets_a_reauth_link_like_every_platform():
    url = server._build_reauth_url("ws1", "u1", "threads", "acc1", "tok")

    assert url is not None
    parsed = urlparse(url)
    assert parsed.path == "/api/socials/threads/connect"
    qs = parse_qs(parsed.query)
    assert qs["reauthenticate"] == ["true"]
    assert qs["accountId"] == ["acc1"]
    assert qs["mcpToken"] == ["tok"]


def test_no_token_still_means_no_link():
    assert server._build_reauth_url("ws1", "u1", "threads", "acc1", None) is None


# --- Pending payment --------------------------------------------------------


PENDING_DOC = {
    "workspaceId": "ws1",
    "platform": "linkedin",
    "accountName": "Third account",
    "accountHandle": "third",
    "isActive": False,
    "billingState": "pending_payment",
}


async def test_health_check_names_pending_payment_with_the_resume_link(monkeypatch):
    monkeypatch.setattr(social_accounts, "get_social_account", lambda _id: dict(PENDING_DOC))

    issues = await server._check_account_health("ws1", "acc3")

    assert len(issues) == 1
    issue = issues[0]
    assert issue["issue"] == "pending_payment"
    assert issue["billingState"] == "pending_payment"
    assert issue["resumeCheckoutUrl"].endswith("/workspace/ws1/connections")
    assert "reauthUrl" not in issue


async def test_an_inactive_account_that_is_not_pending_is_still_not_connected(monkeypatch):
    doc = {**PENDING_DOC, "billingState": "released"}
    monkeypatch.setattr(social_accounts, "get_social_account", lambda _id: doc)

    issues = await server._check_account_health("ws1", "acc3")

    assert issues[0]["issue"] == "account_not_connected"


async def test_another_workspaces_pending_account_is_not_disclosed(monkeypatch):
    doc = {**PENDING_DOC, "workspaceId": "other"}
    monkeypatch.setattr(social_accounts, "get_social_account", lambda _id: doc)

    issues = await server._check_account_health("ws1", "acc3")

    assert issues[0]["issue"] == "account_not_connected"


def test_publish_refusal_has_its_own_code():
    issues = [{"issue": "pending_payment", "resumeCheckoutUrl": "https://x/y"}]

    refusal = server._pending_payment_refusal(issues, "publish")

    assert refusal is not None
    assert refusal["error"] == "account_pending_payment"
    assert refusal["resumeCheckoutUrl"] == "https://x/y"
    assert server._pending_payment_refusal([{"issue": "needs_reconnect"}], "publish") is None


@pytest.fixture
def stamped(monkeypatch):
    monkeypatch.setattr(server, "get_connections_modified_at", lambda _w: 1000)
    monkeypatch.setattr(server, "get_default_workspace_switched_at", _async(None))
    monkeypatch.setattr(server, "get_user_workspaces", _async([{"id": "ws1", "name": "Mine"}]))
    monkeypatch.setattr(server, "get_user_default_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "peek_social_accounts", lambda _w: None)
    monkeypatch.setattr(server, "cache_social_accounts", lambda _w, _a: None)
    monkeypatch.setattr(
        server,
        "get_workspace_social_accounts",
        lambda _w: [
            {"id": "a1", "platform": "x", "accountName": "Live", "isActive": True}
        ],
    )


async def test_pending_accounts_ride_beside_workspace_accounts(monkeypatch, stamped):
    reads: list[str] = []

    def _pending(wid):
        reads.append(wid)
        return [{"id": "acc3", "platform": "linkedin", "accountName": "Third", "accountHandle": "t"}]

    monkeypatch.setattr(social_accounts, "get_workspace_pending_payment_accounts", _pending)

    first = await server._stamp_connections({"ok": True}, "ws1", full=True)
    second = await server._stamp_connections({"ok": True}, "ws1")

    # Never inside workspaceAccounts, which reads as "accounts you can post to".
    assert [a["id"] for a in first["workspaceAccounts"]] == ["a1"]
    [pending] = first["pendingPaymentAccounts"]
    assert pending["id"] == "acc3"
    assert pending["billingState"] == "pending_payment"
    assert pending["isActive"] is False
    # One message and one link for the whole set, not one per row.
    assert "message" not in pending and "resumeCheckoutUrl" not in pending
    assert first["resumeCheckoutUrl"].endswith("/workspace/ws1/connections")
    assert "waiting on payment" in first["pendingPaymentMessage"]
    assert second["pendingPaymentAccounts"] == first["pendingPaymentAccounts"]
    assert reads == ["ws1"], "one read per request, however many stamps"


async def test_no_pending_accounts_adds_nothing(stamped):
    result = await server._stamp_connections({"ok": True}, "ws1")

    assert "pendingPaymentAccounts" not in result


async def test_a_failed_pending_read_does_not_break_the_result(monkeypatch, stamped):
    def _boom(_wid):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(social_accounts, "get_workspace_pending_payment_accounts", _boom)

    result = await server._stamp_connections({"ok": True}, "ws1", full=True)

    assert result["workspaceAccounts"]
    assert "pendingPaymentAccounts" not in result
