"""The confirmation form before publish_post / schedule_post (`app/mcp/confirm.py`, #3530 step 2).

Driven through the real `/mcp` middleware and session manager, so the SDK's
multi-round-trip machinery (the `input_required` result, the sealed
`requestState`, the retry with `inputResponses`) is the real one. The reads
and the send itself are stubbed: what is under test is whether a send happens.
"""

from __future__ import annotations

import json
from typing import Any

import anyio
import pytest

from app.analytics import mcp_sdk
from app.main import MCPRoutingMiddleware
from app.mcp import confirm, server

_TOKEN_DATA = {"userId": "user-1", "scopes": ["read", "write", "publish"], "clientId": None}
WID = "ws-1"
POSTS = {
    "p-ig": {"id": "p-ig", "workspaceId": WID, "platform": "instagram", "text": "New drop is live, link in bio"},
    "p-li": {"id": "p-li", "workspaceId": WID, "platform": "linkedin", "text": "What I learned shipping week 12"},
}
FORM_CAPS = {"elicitation": {}}


@pytest.fixture(autouse=True)
def _no_firestore_for_analytics(monkeypatch):
    monkeypatch.setattr(mcp_sdk, "_is_internal", lambda uid: False)


@pytest.fixture
def sends(monkeypatch):
    """The send calls that went through (stubbed); reads stubbed too."""
    calls: list[tuple[str, Any]] = []

    async def resolve_wid(_workspace_id=None):
        return WID

    async def single_target(post_id, _workspace_id, preloaded=None):
        return POSTS[post_id], WID

    async def publish_single(post, wid, tiktok=None):
        calls.append(("publish", post["id"]))
        return {"success": True, "postId": post["id"], "status": "published"}

    async def schedule_single(post, wid, scheduled_for, tiktok=None, moving_post_ids=None):
        calls.append(("schedule", (post["id"], scheduled_for)))
        return {"success": True, "postId": post["id"], "status": "scheduled"}

    async def resolve_campaign_targets(wid, ids, campaign_id):
        return [POSTS[i] for i in ids], []

    async def queue_publish(wid, post_id, tiktok=None):
        calls.append(("publish", post_id))
        return {"queued": True}

    async def wait(live, **_kw):
        return {pid: {platform: {"status": "success", "url": f"https://x/{pid}"}} for pid, platform in live.items()}

    async def passthrough(payload, *_a, **_k):
        return payload

    monkeypatch.setattr(server, "_resolve_wid", resolve_wid)
    monkeypatch.setattr(server, "_single_target", single_target)
    monkeypatch.setattr(server, "_publish_single", publish_single)
    monkeypatch.setattr(server, "_schedule_single", schedule_single)
    monkeypatch.setattr(server, "_resolve_campaign_targets", resolve_campaign_targets)
    monkeypatch.setattr(server, "_queue_publish", queue_publish)
    monkeypatch.setattr(server, "_wait_for_campaign_completion", wait)
    monkeypatch.setattr(server, "_stamp_connections", passthrough)
    monkeypatch.setattr(server, "_with_first_publish_offers", passthrough)
    monkeypatch.setattr(server, "get_post_by_id", lambda pid: POSTS.get(pid))
    return calls


def _call(tool: str, arguments: dict, *, caps: dict | None = None, extra: dict | None = None, protocol="2026-07-28") -> dict:
    params: dict[str, Any] = {"name": tool, "arguments": arguments, **(extra or {})}
    if protocol == "2026-07-28":
        params["_meta"] = {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": {"name": "claude-ai", "version": "1.0"},
            "io.modelcontextprotocol/clientCapabilities": caps if caps is not None else FORM_CAPS,
        }
    return {"jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": params}


def _scope(payload: dict, protocol: str) -> dict:
    headers = [
        (b"host", b"api.antwork.io"),
        (b"content-type", b"application/json"),
        (b"accept", b"application/json, text/event-stream"),
        (b"mcp-protocol-version", protocol.encode()),
    ]
    if protocol == "2026-07-28":
        headers += [(b"mcp-method", b"tools/call"), (b"mcp-name", payload["params"]["name"].encode())]
    return {
        "type": "http",
        "method": "POST",
        "path": "/mcp",
        "raw_path": b"/mcp",
        "root_path": "",
        "http_version": "1.1",
        "scheme": "https",
        "query_string": b"",
        "server": ("api.antwork.io", 443),
        "client": ("203.0.113.1", 1234),
        "headers": headers,
    }


async def _post(payload: dict, protocol: str = "2026-07-28") -> dict:
    from mcp.server.transport_security import TransportSecuritySettings

    server.mcp.streamable_http_app(
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    body = json.dumps(payload).encode()
    delivered = False

    async def receive():
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    out = {"body": b""}

    async def send(message):
        if message["type"] == "http.response.body":
            out["body"] += message.get("body", b"") or b""

    async with server.mcp.session_manager.run():
        with anyio.move_on_after(10):
            await MCPRoutingMiddleware(app=None)._handle_authenticated(_scope(payload, protocol), receive, send, _TOKEN_DATA)
    return json.loads(out["body"])


def _tool_payload(result: dict) -> dict:
    """The tool's own JSON answer inside a `tools/call` result."""
    structured = result.get("structuredContent")
    if isinstance(structured, dict):
        return structured.get("result", structured)
    return json.loads(result["content"][0]["text"])


def _form(result: dict) -> tuple[str, str]:
    assert result["resultType"] == "input_required", result
    request = result["inputRequests"][confirm.INPUT_KEY]
    assert request["method"] == "elicitation/create"
    assert request["params"]["mode"] == "form"
    return request["params"]["message"], result["requestState"]


def _answer(action: str) -> dict:
    return {confirm.INPUT_KEY: {"action": action, **({"content": {}} if action == "accept" else {})}}


# --- the form --------------------------------------------------------------


async def test_publish_asks_first_and_sends_nothing(sends):
    result = (await _post(_call("publish_post", {"post_id": "p-ig"})))["result"]
    message, state = _form(result)
    assert message.startswith("Publish 1 post now?")
    assert "Instagram" in message and "New drop is live" in message
    # The state goes out sealed: the plaintext marker never reaches the client.
    assert confirm._STATE_PREFIX not in state
    assert sends == []


async def test_approve_sends_exactly_once(sends):
    args = {"post_id": "p-ig"}
    _, state = _form((await _post(_call("publish_post", args)))["result"])
    retry = _call("publish_post", args, extra={"inputResponses": _answer("accept"), "requestState": state})
    result = (await _post(retry))["result"]
    assert result.get("resultType", "complete") == "complete"
    assert _tool_payload(result)["status"] == "published"
    assert sends == [("publish", "p-ig")]


@pytest.mark.parametrize("action", ["decline", "cancel"])
async def test_decline_or_cancel_sends_nothing(sends, action):
    args = {"post_ids": ["p-ig", "p-li"]}
    message, state = _form((await _post(_call("publish_post", args)))["result"])
    assert message.startswith("Publish 2 posts now?")
    retry = _call("publish_post", args, extra={"inputResponses": _answer(action), "requestState": state})
    answer = _tool_payload((await _post(retry))["result"])
    assert answer["declined"] is True and answer["sent"] is False
    assert sends == []


async def test_an_accept_without_the_servers_state_is_asked_again(sends):
    forged = _call("publish_post", {"post_id": "p-ig"}, extra={"inputResponses": _answer("accept")})
    _form((await _post(forged))["result"])
    assert sends == []


async def test_a_state_minted_for_other_posts_does_not_carry_over(sends):
    _, state = _form((await _post(_call("publish_post", {"post_id": "p-ig"})))["result"])
    other = _call("publish_post", {"post_id": "p-li"}, extra={"inputResponses": _answer("accept"), "requestState": state})
    reply = await _post(other)
    # The SDK refuses a state bound to other arguments outright.
    assert reply.get("error", {}).get("code") == -32602
    assert sends == []


async def test_schedule_names_each_network_and_its_time(sends):
    args = {"post_ids": ["p-ig", "p-li"], "scheduled_for": "2026-12-04T09:00:00+01:00"}
    message, _ = _form((await _post(_call("schedule_post", args)))["result"])
    assert message.startswith("Schedule 2 posts?")
    assert "Instagram, Fri 04 Dec 2026, 09:00 UTC+01:00" in message
    assert "LinkedIn, Fri 04 Dec 2026, 09:00 UTC+01:00" in message
    assert sends == []


async def test_schedules_batch_shows_each_posts_own_time(sends):
    args = {
        "schedules": [
            {"post_id": "p-ig", "scheduled_for": "2026-12-04T09:00:00Z"},
            {"post_id": "p-li", "scheduled_for": "next_slot"},
        ]
    }
    message, _ = _form((await _post(_call("schedule_post", args)))["result"])
    assert "Instagram, Fri 04 Dec 2026, 09:00 UTC" in message
    assert "LinkedIn, at its next free slot" in message


async def test_schedule_approved_goes_through(sends):
    args = {"post_id": "p-li", "scheduled_for": "2026-12-04T09:00:00Z"}
    _, state = _form((await _post(_call("schedule_post", args)))["result"])
    retry = _call("schedule_post", args, extra={"inputResponses": _answer("accept"), "requestState": state})
    assert _tool_payload((await _post(retry))["result"])["status"] == "scheduled"
    assert sends == [("schedule", ("p-li", "2026-12-04T09:00:00Z"))]


# --- everyone else: today's flow -------------------------------------------


async def test_a_client_without_elicitation_sends_as_today(sends):
    result = (await _post(_call("publish_post", {"post_id": "p-ig"}, caps={})))["result"]
    assert _tool_payload(result)["status"] == "published"
    assert sends == [("publish", "p-ig")]


async def test_url_only_elicitation_gets_no_form(sends):
    result = (await _post(_call("publish_post", {"post_id": "p-ig"}, caps={"elicitation": {"url": {}}})))["result"]
    assert _tool_payload(result)["status"] == "published"


async def test_an_older_protocol_client_sends_as_today(sends):
    payload = _call("publish_post", {"post_id": "p-ig"}, protocol="2025-11-25")
    result = (await _post(payload, protocol="2025-11-25"))["result"]
    assert _tool_payload(result)["status"] == "published"
    assert sends == [("publish", "p-ig")]


async def test_an_autopilot_run_is_not_asked(sends):
    # The routine's mode is the standing approval, and nobody is there to answer.
    result = (await _post(_call("publish_post", {"post_id": "p-ig", "routine_id": "r-1"})))["result"]
    assert _tool_payload(result)["status"] == "published"
    assert sends == [("publish", "p-ig")]


async def test_flag_off_sends_as_today(sends, monkeypatch):
    monkeypatch.setenv("MCP_CONFIRM_FORM_ENABLED", "0")
    result = (await _post(_call("publish_post", {"post_id": "p-ig"})))["result"]
    assert _tool_payload(result)["status"] == "published"


@pytest.mark.parametrize(
    "env,expected",
    [
        ({"APP_ENV": "prd"}, False),
        ({"APP_ENV": "dev"}, True),
        ({}, True),
        ({"APP_ENV": "prd", "MCP_CONFIRM_FORM_ENABLED": "1"}, True),
    ],
)
def test_on_outside_prd_unless_the_flag_says_otherwise(monkeypatch, env, expected):
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("MCP_CONFIRM_FORM_ENABLED", raising=False)
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    assert confirm.confirm_form_enabled() is expected


def test_the_state_key_is_shared_across_instances(monkeypatch):
    monkeypatch.setenv("MCP_CONNECT_SECRET", "s3cret")
    first, second = confirm.request_state_security(), confirm.request_state_security()
    assert first is not None and second is not None
    assert second.codec.unseal(first.codec.seal(b"payload")) == b"payload"
    monkeypatch.setenv("MCP_CONNECT_SECRET", "")
    assert confirm.request_state_security() is None


def test_tool_descriptions_do_not_change():
    tools = {t.name: t for t in server.mcp._tool_manager.list_tools()}
    for name in ("publish_post", "schedule_post"):
        assert "confirm" not in (tools[name].description or "").lower()
