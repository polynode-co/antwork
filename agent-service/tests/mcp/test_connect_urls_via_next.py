"""`get_connection_urls` answers from the shared Next.js link builder as it did from its own.

The links are built by `buildConnectLinks` (`src/lib/connections/connect-links.ts`)
behind the internal `workspace/[id]/connect-urls` route, the builder
`GET /api/v1/workspaces/{id}/connect-urls` answers from. Until 2026-10-24 this
service built them itself: platform list, coming-soon hold, token, requirements.

`test/fixtures/connect-urls-contract.json`: `expected` (the tool result) and
`expectedCache` (the accounts left for the connection stamps) were recorded
here through that old builder before it was deleted; `route` by
`test/unit/internal-connect-urls.test.ts`, which also holds the links to the
Python ones byte for byte. This requires the tool, fed `route`, to answer the
same. The connection stamps are the agent's on both paths and are stubbed.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from app.mcp import context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/connect-urls-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
CASES = FIXTURE["cases"]


def _sign(url):
    if not url or "firebasestorage.googleapis.com" not in url:
        return url
    return f"{url}{'&' if '?' in url else '?'}sig=test"


async def _run(monkeypatch, case, answer):
    context.set_user_context(case["userId"], ["read"])

    async def resolve(_w=None):
        return case["workspaceId"]

    async def stamp(payload, _wid, **_kwargs):
        return payload

    calls, cached = [], {}

    def route(wid, *, actor_id, client_name=None):
        calls.append({"wid": wid, "actor": actor_id})
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(answer)

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "ensure_firebase_token", _sign)
    monkeypatch.setattr(server, "cache_social_accounts", lambda wid, accounts: cached.__setitem__(wid, accounts))
    monkeypatch.setattr(nextjs_client, "connect_urls", route)
    return await server.get_connection_urls(), calls, cached


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
async def test_the_tool_answers_the_recorded_result(monkeypatch, case):
    assert "route" in case, "run CONNECT_URLS_CONTRACT_WRITE=1 jest test/unit/internal-connect-urls.test.ts"
    out, calls, cached = await _run(monkeypatch, case, case["route"]["body"])
    # Added after the recording (#3245): where the user disconnects the old
    # account once its replacement is connected.
    assert out.pop("connectionsUrl") == server._build_connections_url(case["workspaceId"])
    assert out == case["expected"], "the tool no longer answers what the fixture recorded"
    assert list(out["connectionUrls"]) == list(case["expected"]["connectionUrls"]), "the links keep their order"
    assert cached == {case["workspaceId"]: case["expectedCache"]}
    assert calls == [{"wid": case["workspaceId"], "actor": case["userId"]}]


async def test_a_route_failure_is_a_failure(monkeypatch):
    case = CASES[0]
    for failure in (nextjs_client.InternalServerError("boom", 500), RuntimeError("reset")):
        out, _, cached = await _run(monkeypatch, case, failure)
        assert out == {"error": "Failed to build connection URLs."}
        assert cached == {}


def test_the_builder_is_gone_from_this_service():
    assert not hasattr(server, "COMING_SOON_PLATFORMS")


def test_the_client_posts_to_the_connect_urls_route(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append((url, payload)) or {})
    nextjs_client.connect_urls("ws1", actor_id="u1")
    assert sent == [(sent[0][0], {"actorId": "u1"})]
    assert sent[0][0].endswith("/api/internal/workspace/ws1/connect-urls")


def test_the_asking_client_rides_along(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append(payload) or {})
    nextjs_client.connect_urls("ws1", actor_id="u1", client_name="Claude Code (antwork)")
    assert sent == [{"actorId": "u1", "clientName": "Claude Code (antwork)"}]


async def test_the_link_expiry_reaches_the_agent(monkeypatch):
    case = CASES[0]
    out, _, _ = await _run(monkeypatch, case, case["route"]["body"])
    assert out["expiresAt"] == case["route"]["body"]["expiresAt"]
    assert "15 minutes" in out["nextStep"]


async def test_short_copies_ride_along_with_how_to_use_them(monkeypatch):
    """In ChatGPT on a phone a tapped link sometimes does nothing (2026-11)."""
    case = CASES[0]
    body = {**case["route"]["body"], "copyUrls": {"instagram": "https://antwork.io/api/c/AbCdEfGhJkMn/instagram"}}
    out, _, _ = await _run(monkeypatch, case, body)
    assert out["copyUrls"] == body["copyUrls"]
    assert out["nextStep"].startswith(server.CONNECT_WAIT_NEXT_STEP)
    assert "Safari or Chrome" in out["nextStep"]
    plain, _, _ = await _run(monkeypatch, case, case["route"]["body"])
    assert "copyUrls" not in plain and plain["nextStep"] == server.CONNECT_WAIT_NEXT_STEP


async def test_at_the_plan_limit_the_upgrade_or_swap_comes_first(monkeypatch):
    """#2698: a new account is refused before the platform sign-in at the limit."""
    case = CASES[0]
    limit = {"reached": True, "plan": "Free", "used": 2, "limit": 2, "nextStep": "Offer upgradeUrl or chooseActiveUrl first."}
    out, _, _ = await _run(monkeypatch, case, {**case["route"]["body"], "accountLimit": limit})
    assert out["accountLimit"] == limit
    assert out["nextStep"] == limit["nextStep"]
