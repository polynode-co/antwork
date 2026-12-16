"""`billingNotice` (app/mcp/billing_notice.py): a failed renewal, in the chat.

Present only while the owner's plan is past due and inside its grace; the
link only for the owner; the token the same bytes the TypeScript signer makes
(`tests/fixtures/card_update_token_fixture.json`, also read by
`test/unit/card-update-token.test.ts`), and never a connect token.
"""

from __future__ import annotations

import asyncio
import base64
import json
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import pytest

from app.mcp import billing_notice, connect_token

FIXTURE = json.loads(
    (Path(__file__).parent.parent / "fixtures" / "card_update_token_fixture.json").read_text()
)
SECRET = "test-secret"
DAY_MS = 86_400_000
NOW = int(datetime(2026, 12, 12, 9, 0, tzinfo=timezone.utc).timestamp() * 1000)


def _plans_user(**over):
    user = {
        "billingModel": "plans",
        "proSubscriptionId": "sub_1",
        "proStatus": "past_due",
        "proPlan": "builder",
        "proPastDueSince": NOW - 2 * DAY_MS,
        "timeZone": "Europe/Madrid",
    }
    user.update(over)
    return user


def _notice(user, *, caller="owner1", now=NOW):
    return billing_notice.build_notice(user, owner_id="owner1", caller_id=caller, now_ms=now, secret=SECRET)


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.delenv("ANTWORK_BILLING_OFF", raising=False)
    monkeypatch.delenv("PAST_DUE_GRACE_DAYS", raising=False)


@pytest.mark.parametrize("case", FIXTURE["cases"], ids=lambda c: c["name"])
def test_python_mints_the_fixture_token(case):
    assert billing_notice.mint_card_update_token(case["uid"], case["exp"], FIXTURE["secret"]) == case["token"]


def test_no_secret_no_token():
    assert billing_notice.mint_card_update_token("u1", 1, "") is None


def test_notice_while_past_due_carries_date_and_link():
    notice = _notice(_plans_user())
    assert notice is not None
    assert notice["status"] == "payment_failed"
    assert notice["plan"] == "Pro"
    # Past due two days into a seven-day grace.
    assert notice["accessEndsOn"] == "December 17"
    assert notice["timeZone"] == "Europe/Madrid"
    assert notice["accessEndsAt"] == "2026-12-17T09:00:00+00:00"
    assert "December 17 at 10:00 (Madrid time)" in notice["message"]
    url = urlparse(notice["updateCardUrl"])
    assert url.path == "/api/billing/update-card"
    token = unquote(parse_qs(url.query)["t"][0])
    payload = json.loads(base64.urlsafe_b64decode(token.split(".")[0] + "=="))
    # Only the user and the expiry: two weeks past the grace end, while Stripe still retries.
    assert payload == {"uid": "owner1", "exp": (NOW + 5 * DAY_MS) // 1000 + 14 * 86_400}


@pytest.mark.parametrize(
    "user",
    [
        _plans_user(proStatus="active"),
        _plans_user(proStatus="canceled"),
        # Paid inside the grace: nothing was paused, so nothing to say.
        _plans_user(proStatus="active", proPastDueSince=None),
        {"billingModel": "plans", "subscriptionStatus": "active", "plan": "free"},
        {},
    ],
    ids=["active", "canceled", "recovered-in-grace", "free", "empty"],
)
def test_no_notice_unless_past_due_in_grace(user):
    assert _notice(user) is None


def test_billing_off_has_no_notice(monkeypatch):
    monkeypatch.setenv("ANTWORK_BILLING_OFF", "true")
    assert _notice(_plans_user()) is None


def test_member_gets_the_notice_without_the_link():
    notice = _notice(_plans_user(), caller="member2")
    assert notice is not None
    assert notice["isOwner"] is False
    assert "updateCardUrl" not in notice
    assert "owner" in notice["message"]


def test_legacy_subscription():
    notice = _notice({"subscriptionStatus": "past_due", "plan": "pro", "subscriptionPastDueSince": NOW - DAY_MS})
    assert notice is not None and notice["plan"] == "Pro" and "updateCardUrl" in notice


def test_unstamped_past_due_is_inside_its_grace():
    notice = _notice(_plans_user(proPastDueSince=None))
    assert notice is not None
    assert "accessEndsOn" not in notice
    assert "updateCardUrl" in notice


def test_zone_falls_back_to_utc():
    notice = _notice(_plans_user(timeZone="Not/AZone"))
    assert notice["timeZone"] == "UTC"
    assert "December 17 at 09:00 (UTC time)" in notice["message"]


def test_the_token_is_not_a_connect_token(monkeypatch):
    """The domain prefix: the long-lived card link never verifies as a connect token."""
    monkeypatch.setattr(connect_token, "MCP_CONNECT_SECRET", SECRET)
    card = billing_notice.mint_card_update_token("owner1", 2_000_000_000, SECRET)
    connect = connect_token.mint_connect_token("owner1", "w1")
    assert card.split(".")[1] != connect.split(".")[1]


def test_stamp_reads_the_owner_and_never_raises(monkeypatch):
    async def workspaces():
        return [{"id": "w1", "ownerId": "owner1"}]

    monkeypatch.setattr("app.mcp.context.get_user_workspaces", workspaces)
    monkeypatch.setattr("app.mcp.context.get_user_id", lambda: "owner1")
    monkeypatch.setattr(billing_notice, "_read_owner", lambda uid: (_plans_user(proPastDueSince=None), None))
    notice = asyncio.run(billing_notice.billing_notice("w1"))
    assert notice is not None and notice["isOwner"] is True

    def boom(uid):
        raise RuntimeError("firestore down")

    monkeypatch.setattr(billing_notice, "_read_owner", boom)
    assert asyncio.run(billing_notice.billing_notice("w1")) is None
    # A workspace the caller is not in: nothing to read.
    assert asyncio.run(billing_notice.billing_notice("w9")) is None


def test_grace_over_unpaid_says_the_accounts_are_paused():
    notice = _notice(_plans_user(proPastDueSince=NOW - 8 * DAY_MS))
    assert notice["status"] == "accounts_paused"
    assert "paused" in notice["message"] and "drafts" in notice["message"]
    assert "updateCardUrl" in notice
    member = _notice(_plans_user(proPastDueSince=NOW - 8 * DAY_MS), caller="member2")
    assert member["status"] == "accounts_paused" and "updateCardUrl" not in member


def test_paid_after_the_pause_is_said_for_three_days():
    user = _plans_user(proStatus="active", proPastDueSince=None, pastDueRecoveredAt=NOW - DAY_MS)
    notice = _notice(user)
    assert notice["status"] == "payment_recovered"
    assert "active again" in notice["message"]
    assert "reschedule" in notice["message"]
    assert notice["postsUrl"].endswith("/home?to=posts")
    assert _notice(user, now=NOW + 3 * DAY_MS) is None


def test_plan_stripe_ended_is_said_for_a_week():
    user = _plans_user(proStatus="canceled", proPastDueSince=None, proPlanEndedUnpaidAt=NOW - DAY_MS)
    notice = _notice(user)
    assert notice["status"] == "plan_ended"
    assert "on Free" in notice["message"]
    assert notice["billingUrl"].endswith("/billing")
    assert _notice(user, now=NOW + 7 * DAY_MS) is None
    # A new plan since: nothing to say.
    assert _notice({**user, "proStatus": "active"}) is None
