"""An API key answers to one policy on `/mcp` and on the REST API.

The REST path checks the owner's subscription and counts every call into
`api_usage` against a daily ceiling; `/mcp` used to do neither for the same
key. `app/mcp/api_key_policy.py` asks Next.js (the one owner of that policy)
and keeps the round trips rare: a cached verdict per key, the calls admitted
meanwhile batched into the next report, and fail-open when Next.js cannot be
asked.
"""

from __future__ import annotations

import hashlib
from types import SimpleNamespace

import pytest

import app.mcp.api_key_policy as policy
import app.mcp.api_keys as api_keys

KEY_ID = "0123456789abcdef"
OWNER = "user-123"


@pytest.fixture
def reports(monkeypatch):
    """Every report sent to Next.js, and the verdict it answers with."""
    policy.clear_api_key_policy_cache()
    state = SimpleNamespace(calls=[], verdict={"allowed": True}, error=None, clock=1000.0)

    def record(key_id, owner_id, calls):
        state.calls.append((key_id, owner_id, calls))
        if state.error:
            raise state.error
        return state.verdict

    monkeypatch.setattr(policy.nextjs_client, "record_api_key_usage", record)
    monkeypatch.setattr(policy.time, "monotonic", lambda: state.clock)
    yield state
    policy.clear_api_key_policy_cache()


class TestAdmit:
    def test_first_call_reports_itself_and_is_admitted(self, reports):
        assert policy.admit(KEY_ID, OWNER) is None
        assert reports.calls == [(KEY_ID, OWNER, 1)]

    def test_calls_inside_the_window_are_admitted_without_a_round_trip(self, reports):
        for _ in range(5):
            assert policy.admit(KEY_ID, OWNER) is None
        assert len(reports.calls) == 1

    def test_the_next_refresh_carries_every_call_admitted_meanwhile(self, reports):
        for _ in range(5):
            policy.admit(KEY_ID, OWNER)
        reports.clock += policy._VERDICT_TTL_SECONDS + 1
        policy.admit(KEY_ID, OWNER)
        # 1 at first, then the 4 admitted from cache plus this one.
        assert [c[2] for c in reports.calls] == [1, 5]

    def test_an_inactive_subscription_is_refused_and_counts_nothing_more(self, reports):
        reports.verdict = {"allowed": False, "code": "subscription_inactive", "message": "no sub"}
        refusal = policy.admit(KEY_ID, OWNER)
        assert refusal["code"] == "subscription_inactive"
        # Cached: repeated calls are refused without asking again.
        assert policy.admit(KEY_ID, OWNER)["code"] == "subscription_inactive"
        assert len(reports.calls) == 1
        # Once the card is fixed the next refresh admits, reporting only itself.
        reports.verdict = {"allowed": True}
        reports.clock += policy._VERDICT_TTL_SECONDS + 1
        assert policy.admit(KEY_ID, OWNER) is None
        assert reports.calls[-1][2] == 1

    def test_the_daily_ceiling_is_refused_with_its_retry_time(self, reports):
        reports.verdict = {"allowed": False, "code": "rate_limit_daily", "retryAfterSeconds": 12}
        refusal = policy.admit(KEY_ID, OWNER)
        assert refusal == {"code": "rate_limit_daily", "message": "", "retryAfter": 12.0}
        # The cached refusal lasts no longer than the reset it announced.
        reports.clock += 13
        reports.verdict = {"allowed": True}
        assert policy.admit(KEY_ID, OWNER) is None

    def test_fails_open_and_carries_the_count_when_next_cannot_be_asked(self, reports):
        reports.error = RuntimeError("down")
        assert policy.admit(KEY_ID, OWNER) is None
        policy.admit(KEY_ID, OWNER)
        reports.error = None
        reports.clock += policy._VERDICT_TTL_SECONDS + 1
        policy.admit(KEY_ID, OWNER)
        # The failed report's call, the one admitted after it, and this one.
        assert [c[2] for c in reports.calls] == [1, 3]

    def test_keys_are_counted_apart(self, reports):
        policy.admit(KEY_ID, OWNER)
        policy.admit("fedcba9876543210", OWNER)
        assert {c[0] for c in reports.calls} == {KEY_ID, "fedcba9876543210"}


SECRET = "A" * 42 + "b"
TOKEN = f"ak_{KEY_ID}_{SECRET}"


@pytest.fixture
def key(monkeypatch):
    api_keys.clear_api_key_cache()
    doc = {"ownerId": OWNER, "hash": hashlib.sha256(SECRET.encode()).hexdigest(), "scopes": ["read"]}

    class _Db:
        def collection(self, _name):
            return self

        def document(self, _id):
            return SimpleNamespace(
                get=lambda: SimpleNamespace(exists=True, to_dict=lambda: dict(doc)),
                update=lambda _fields: None,
            )

    monkeypatch.setattr(api_keys, "get_db", lambda: _Db())
    monkeypatch.setattr(api_keys, "get_firebase_user", lambda _uid: SimpleNamespace(disabled=False))
    monkeypatch.setattr(api_keys, "_spawn", lambda fn: fn())
    yield
    api_keys.clear_api_key_cache()


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def _post_mcp(token: str, monkeypatch) -> tuple[int, dict, dict]:
    """POST /mcp with the authenticated path stubbed to a 200."""
    import json

    from app.main import MCPRoutingMiddleware

    async def _ok(self, scope, receive, send, token_data):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"{}"})

    monkeypatch.setattr(MCPRoutingMiddleware, "_handle_authenticated", _ok)

    async def _app(scope, receive, send):  # pragma: no cover
        raise AssertionError("the middleware answers /mcp itself")

    scope = {
        "type": "http",
        "method": "POST",
        "path": "/mcp",
        "headers": [(b"authorization", f"Bearer {token}".encode()), (b"x-forwarded-for", b"203.0.113.7")],
    }
    captured: dict = {"body": b""}

    async def send(message):
        if message["type"] == "http.response.start":
            captured["status"] = message["status"]
            captured["headers"] = dict(message.get("headers") or [])
        elif message["type"] == "http.response.body":
            captured["body"] += message.get("body", b"")

    async def receive():
        return {"type": "http.request", "body": b"{}", "more_body": False}

    await MCPRoutingMiddleware(_app)(scope, receive, send)
    return captured["status"], json.loads(captured["body"] or b"{}"), captured["headers"]


@pytest.mark.anyio
class TestMiddleware:
    async def test_an_admitted_key_reaches_the_tools(self, key, reports, monkeypatch):
        status, _body, _headers = await _post_mcp(TOKEN, monkeypatch)
        assert status == 200
        assert reports.calls == [(KEY_ID, OWNER, 1)]

    async def test_a_lapsed_subscription_gets_403_as_on_rest(self, key, reports, monkeypatch):
        reports.verdict = {"allowed": False, "code": "subscription_inactive"}
        status, body, _headers = await _post_mcp(TOKEN, monkeypatch)
        assert status == 403
        assert body["error"] == "subscription_inactive"

    async def test_the_daily_ceiling_gets_429_with_retry_after(self, key, reports, monkeypatch):
        reports.verdict = {"allowed": False, "code": "rate_limit_daily", "retryAfterSeconds": 40}
        status, body, headers = await _post_mcp(TOKEN, monkeypatch)
        assert status == 429
        assert body["error"] == "rate_limit_daily"
        assert headers[b"retry-after"] == b"41"

    async def test_an_oauth_token_is_not_asked_about(self, reports, monkeypatch):
        import app.main as main

        monkeypatch.setattr(main, "verify_oauth_token", lambda _t: {"userId": OWNER, "scopes": ["read"], "clientId": "c1"})
        status, _body, _headers = await _post_mcp("eyJhbGciOi.not.checked", monkeypatch)
        assert status == 200
        assert reports.calls == []
