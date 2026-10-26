"""Two connection states the MCP surface used to report differently from the web.

Threads: `_build_reauth_url` returned None for it, so the connections panel and
the publish refusal fell back to the plain connect link. Its connect route
honours `reauthenticate` + `accountId` like every other platform's.

Pending payment: an account connected past the free allowance is parked as
`billingState: pending_payment` with `isActive: false`. Every active-only list
dropped it, and the publish guard called it "not connected", so a user who had
just connected an account was told it did not exist and given no way to pay.
The dispatch guard's side is `accountDispatchRefusal` in Next.js now
(`test/unit/account-guard.test.ts`); the stamp's side is here.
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
    assert parsed.path == "/connect/threads"
    qs = parse_qs(parsed.query)
    assert qs["reauthenticate"] == ["true"]
    assert qs["accountId"] == ["acc1"]
    assert qs["mcpToken"] == ["tok"]


def test_no_token_still_means_no_link():
    assert server._build_reauth_url("ws1", "u1", "threads", "acc1", None) is None


# --- Pending payment --------------------------------------------------------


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
