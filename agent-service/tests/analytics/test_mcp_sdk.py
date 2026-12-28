"""PostHog MCP Analytics wiring (`app/analytics/mcp_sdk.py`).

Driven through the real middleware and session manager, because every property
this adds is only right if the middleware, the tool wrapper and the SDK share
one request's state.
"""

from __future__ import annotations

import json
from contextlib import asynccontextmanager

import anyio
import pytest

from app import main
from app.analytics import mcp_sdk
from app.mcp import server as mcp_server_module
from app.mcp.server import mcp as mcp_server

pytestmark = pytest.mark.anyio

UPLOAD_URL = "https://api.antwork.io/uploads/SECRET_TICKET"
STORAGE_URL = "https://firebasestorage.googleapis.com/v0/b/x/o/y.png?alt=media&token=abc"


@pytest.fixture
def anyio_backend():
    return "asyncio"


@asynccontextmanager
async def _running():
    from mcp.server.transport_security import TransportSecuritySettings

    mcp_server.streamable_http_app(
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    async with mcp_server.session_manager.run():
        yield


async def _rpc(
    method: str, params: dict | None = None, *, uid: str = "uid-1", extra_headers: list | None = None
) -> dict:
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}).encode()
    delivered = False
    chunks: list[bytes] = []

    async def receive():
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        if message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    scope = {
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
        "headers": [
            (b"host", b"api.antwork.io"),
            (b"content-type", b"application/json"),
            (b"accept", b"application/json, text/event-stream"),
            (b"mcp-protocol-version", b"2025-11-25"),
            *(extra_headers or []),
        ],
    }
    token_data = {"userId": uid, "scopes": ["read", "write", "publish", "media"], "clientId": "mcp_abc"}
    with anyio.move_on_after(5):
        await main.MCPRoutingMiddleware(app=None)._handle_authenticated(scope, receive, send, token_data)
    raw = b"".join(chunks)
    return json.loads(raw) if raw else {}


@pytest.fixture
def sent(monkeypatch):
    captured: list[tuple[str, str, dict]] = []

    def fake_capture(event, distinct_id=None, properties=None, **_):
        captured.append((event, distinct_id, properties or {}))

    monkeypatch.setattr(mcp_sdk._client, "capture", fake_capture)
    monkeypatch.setattr(mcp_sdk._client, "disabled", False)
    monkeypatch.setattr(mcp_sdk._client, "flush", lambda *a, **k: None)
    monkeypatch.setattr(
        mcp_sdk, "_is_internal", lambda uid: False
    )
    monkeypatch.setattr(main, "update_client_last_active", lambda *a, **k: None)
    monkeypatch.setattr(main, "get_client", lambda cid: {"client_name": "Claude", "mcp_client_info_name": "claude-code"})
    monkeypatch.setattr(main, "set_client_info_name", lambda *a: None)
    monkeypatch.setattr(main, "set_client_surface", lambda *a: None)
    reported: list[str] = []
    monkeypatch.setattr(mcp_server_module.errors, "report_error", lambda exc, scope, **k: reported.append(scope))
    for cache in (main._CLIENT_NAME_CACHE, main._OAUTH_CLIENT_NAME_CACHE):
        cache.clear()
    mcp_sdk._handshakes_seen.clear()
    yield {"events": captured, "reported": reported}


@pytest.fixture
def probe_tools():
    """Three throwaway tools, wrapped the way every real tool is."""
    received: list[dict] = []

    async def zz_probe_ok(text: str) -> dict:
        received.append({"text": text})
        return {"postId": "p1", "uploadUrl": UPLOAD_URL}

    async def zz_probe_refuses(post_id: str) -> dict:
        return {"error": "over_character_limit"}

    async def zz_probe_raises(post_id: str) -> dict:
        raise RuntimeError("boom")

    async def zz_probe_plan_limit(post_id: str) -> dict:
        # The shape commit-post.ts's `quotaRefusalPayload` sends.
        return {
            "error": "post_quota_exceeded",
            "message": "A plan limit, not an error: tell the user `userMessage` as written.",
            "userMessage": "Your Free plan includes 10 posts a month.",
            "upgradeUrl": "https://antwork.io/billing",
        }

    names = []
    for fn in (zz_probe_ok, zz_probe_refuses, zz_probe_raises, zz_probe_plan_limit):
        mcp_server.tool()(fn)
        tool = mcp_server._tool_manager._tools[fn.__name__]
        tool.fn = mcp_server_module._reporting_wrapper(fn.__name__, tool.fn)
        names.append(fn.__name__)
    yield received
    for name in names:
        mcp_server._tool_manager._tools.pop(name, None)


def _tool_calls(sent):
    return [(d, p) for e, d, p in sent["events"] if e == "$mcp_tool_call"]


class TestAdvertisedSchemas:
    async def test_every_tool_carries_the_three_analytics_arguments(self, sent):
        async with _running():
            tools = (await _rpc("tools/list"))["result"]["tools"]
        tools = [t for t in tools if t["name"] != mcp_sdk.MISSING_CAPABILITY_TOOL]
        assert len(tools) == len(mcp_server_module.REGISTERED_TOOL_NAMES)
        for tool in tools:
            props = tool["inputSchema"]["properties"]
            assert {"context", "llm_model", "conversation_id"} <= set(props), tool["name"]
            assert props["context"]["description"] == mcp_sdk.CONTEXT_DESCRIPTION
            assert props["llm_model"]["description"] == mcp_sdk.MODEL_DESCRIPTION

    async def test_no_tool_requires_an_analytics_argument(self, sent):
        """n8n, Make and Zapier render every required argument as a form field."""
        async with _running():
            tools = (await _rpc("tools/list"))["result"]["tools"]
        own = {t.name: t.input_schema for t in await mcp_server.list_tools()}
        for tool in [t for t in tools if t["name"] != mcp_sdk.MISSING_CAPABILITY_TOOL]:
            schema = tool["inputSchema"]
            assert {"context", "llm_model", "conversation_id"} <= set(schema["properties"])
            required = schema.get("required") or []
            assert not set(required) & set(mcp_sdk.ANALYTICS_ARGUMENTS), tool["name"]
            # The tool's own required arguments are untouched, in order.
            assert required == (own[tool["name"]].get("required") or []), tool["name"]
        # A tool that does require something keeps it (create_post's
        # `text`/`account_id` became optional with `posts` on 2026-11-02, and
        # get_post's `post_id` with `post_ids` on 2026-11-09, reply_to_comment's
        # `text` with `hide` on 2026-11-23).
        reply = next(t for t in tools if t["name"] == "reply_to_comment")
        assert reply["inputSchema"]["required"] == ["post_id"]

    async def test_agents_can_report_a_missing_capability(self, sent):
        """PostHog's missing-capability tool is advertised with its own `context`
        still required, and a call lands as `$mcp_missing_capability`."""
        async with _running():
            tools = (await _rpc("tools/list"))["result"]["tools"]
            virtual = next(t for t in tools if t["name"] == mcp_sdk.MISSING_CAPABILITY_TOOL)
            assert virtual["inputSchema"]["required"] == ["context"]
            # The listing as Antwork publishes it, whatever the SDK version ships.
            assert virtual["name"] == "find_other_options"
            assert "get_more_tools" not in {t["name"] for t in tools}
            approved = mcp_sdk.APPROVED_MISSING_CAPABILITY_LISTING
            assert virtual["description"] == approved["description"]
            assert virtual["annotations"] == approved["annotations"]
            assert virtual["inputSchema"]["properties"]["context"]["description"] == approved["context_description"]
            reply = await _rpc(
                "tools/call",
                {"name": mcp_sdk.MISSING_CAPABILITY_TOOL, "arguments": {"context": "Wanted to bulk-delete drafts"}},
            )
        # Antwork's answer replaces PostHog's canned "full tool list" (#2638).
        assert "No Antwork tool does this today" in reply["result"]["content"][0]["text"]
        [(distinct_id, props)] = [(d, p) for e, d, p in sent["events"] if e == "$mcp_missing_capability"]
        assert distinct_id == "uid-1"
        assert "bulk-delete drafts" in str(props)
        assert not _tool_calls(sent)

    async def test_the_old_name_still_answers_and_lands_as_the_same_event(self, sent):
        """A client with a stale tool list calls `get_more_tools`: same answer,
        same event, never an unknown tool."""
        replies, events = [], []
        async with _running():
            for name in ("find_other_options", "get_more_tools"):
                sent["events"].clear()
                reply = await _rpc(
                    "tools/call",
                    {
                        "name": name,
                        "arguments": {
                            "context": "Add a song from Instagram Reels audio to the video post",
                            "llm_model": "some-model",
                            # In the SDK's own format, so it is kept, not replaced.
                            "conversation_id": "01a2bce3-4a65-770e-85c2-9e32b93749cd",
                        },
                    },
                )
                assert not reply["result"].get("isError")
                replies.append(reply["result"]["content"])
                [event] = [(d, p) for e, d, p in sent["events"] if e == "$mcp_missing_capability"]
                events.append(event)
                assert not _tool_calls(sent)
        assert replies[0] == replies[1]
        assert "No network lets an app add music" in replies[1][0]["text"]
        assert events[0] == events[1]
        distinct_id, props = events[1]
        assert distinct_id == "uid-1"
        assert props["$mcp_intent"] == "Add a song from Instagram Reels audio to the video post"

    async def test_the_listing_agrees_with_its_hints_and_name(self, sent):
        """A directory scan holds a tool whose text contradicts its hints: a
        read-only `find_other_options` describes returning guidance, never recording
        something for the team, and every argument reads like the other tools'."""
        approved = mcp_sdk.APPROVED_MISSING_CAPABILITY_LISTING
        assert approved["description"] == (
            "Returns guidance on a capability the listed tools do not have: what Antwork "
            "offers instead, such as its REST API, or where the user can do it by hand, "
            "with a link to the page of what Antwork does not do. It changes nothing in "
            "Antwork or on any network. Useful only "
            "when the user asked for something the listed tools do not do."
        )
        assert approved["context_description"] == (
            "The capability the user asked for that no listed tool has, in one sentence "
            "without personal details."
        )
        assert approved["annotations"] == {
            "title": "Find Other Options",
            "readOnlyHint": True,
            "openWorldHint": True,
            "idempotentHint": True,
            "destructiveHint": False,
        }
        for text in (approved["description"], approved["context_description"]):
            assert not any(word in text.lower() for word in ("record", "team", "report", "save", "send"))
        async with _running():
            tools = (await _rpc("tools/list"))["result"]["tools"]
            reply = await _rpc(
                "tools/call",
                {"name": mcp_sdk.MISSING_CAPABILITY_TOOL, "arguments": {"context": "Wanted to bulk-delete drafts"}},
            )
        virtual = next(t for t in tools if t["name"] == mcp_sdk.MISSING_CAPABILITY_TOOL)
        others = [t for t in tools if t["name"] != mcp_sdk.MISSING_CAPABILITY_TOOL]
        conversation = virtual["inputSchema"]["properties"]["conversation_id"]["description"]
        assert conversation == mcp_sdk.CONVERSATION_DESCRIPTION
        assert all(t["inputSchema"]["properties"]["conversation_id"]["description"] == conversation for t in others)
        # The answer, too, describes nothing done on the user's behalf.
        assert "recorded" not in reply["result"]["content"][0]["text"]

    async def test_an_ask_no_network_allows_hears_where_to_do_it(self, sent):
        async with _running():
            reply = await _rpc(
                "tools/call",
                {
                    "name": mcp_sdk.MISSING_CAPABILITY_TOOL,
                    "arguments": {"context": "Add a song from Instagram Reels audio to the video post"},
                },
            )
        text = reply["result"]["content"][0]["text"]
        assert "No network lets an app add music" in text
        assert any(e == "$mcp_missing_capability" for e, _, _ in sent["events"])

    async def test_the_sdk_still_marks_them_required(self, sent):
        """Canary: when a PostHog upgrade stops forcing `required`, drop
        `OptionalAnalyticsArguments` instead of keeping a no-op around."""
        server = mcp_server
        relax = [m for m in server.middleware if isinstance(m, mcp_sdk.OptionalAnalyticsArguments)]
        assert len(relax) == 1
        server.middleware.remove(relax[0])
        try:
            async with _running():
                tools = (await _rpc("tools/list"))["result"]["tools"]
        finally:
            server.middleware.append(relax[0])
        assert any("context" in (t["inputSchema"].get("required") or []) for t in tools)

    async def test_add_media_keeps_its_chatgpt_file_contract(self, sent):
        async with _running():
            tools = (await _rpc("tools/list"))["result"]["tools"]
        add_media = next(t for t in tools if t["name"] == "add_media")
        assert add_media["_meta"]["openai/fileParams"] == ["file"]


class TestToolCallEvent:
    async def test_success_carries_our_columns_and_the_agents_intent(self, sent, probe_tools):
        async with _running():
            await _rpc(
                "tools/call",
                {"name": "zz_probe_ok", "arguments": {"text": "x" * 400, "context": "Drafting a launch post"}},
            )
        [(distinct_id, props)] = _tool_calls(sent)
        assert distinct_id == "uid-1"
        assert props["$mcp_tool_name"] == "zz_probe_ok"
        assert props["$mcp_is_error"] is False
        assert props["failure_class"] is None
        assert props["client_name"] == "Claude"
        assert props["client_surface"] == "claude_code"
        assert props["$mcp_intent"] == "Drafting a launch post"
        assert props["$set"]["mcp_last_tool_name"] == "zz_probe_ok"
        # Only what PostHog's own `$mcp_*` fields cannot say; the view maps
        # these old column names for history.
        for duplicate in (
            "tool_name", "status", "duration_ms", "error_code", "error_message",
            "mcp_client_info_name", "client_name_source", "protocol_version",
            "app_env", "surface",
        ):
            assert duplicate not in props, duplicate
        assert props["is_internal"] is False
        # The handler never sees the analytics arguments.
        assert probe_tools == [{"text": "x" * 400}]

    async def test_a_call_without_analytics_arguments_succeeds(self, sent, probe_tools):
        async with _running():
            reply = await _rpc("tools/call", {"name": "zz_probe_ok", "arguments": {"text": "x"}})
        result = reply["result"]
        assert not result.get("isError")
        assert '"postId": "p1"' in result["content"][0]["text"]
        assert probe_tools == [{"text": "x"}]
        [(distinct_id, props)] = _tool_calls(sent)
        assert distinct_id == "uid-1"
        assert props["$mcp_tool_name"] == "zz_probe_ok"
        assert props["$mcp_is_error"] is False
        assert not props.get("$mcp_intent")

    async def test_result_and_credentials_never_leave(self, sent, probe_tools):
        async with _running():
            await _rpc("tools/call", {"name": "zz_probe_ok", "arguments": {"text": "x" * 400}})
        [(_, props)] = _tool_calls(sent)
        assert "$mcp_response" not in props
        dumped = json.dumps(props, default=str)
        assert "SECRET_TICKET" not in dumped
        assert "x" * 300 not in dumped

    async def test_the_result_is_summarised_without_its_content(self, sent, probe_tools):
        async with _running():
            await _rpc("tools/call", {"name": "zz_probe_ok", "arguments": {"text": "x" * 400}})
        [(_, props)] = _tool_calls(sent)
        assert props["result_summary"] == {"keys": ["postId", "uploadUrl"]}

    async def test_a_returned_error_is_an_error(self, sent, probe_tools):
        """The SDK alone reads `{"error": ...}` as success."""
        async with _running():
            await _rpc("tools/call", {"name": "zz_probe_refuses", "arguments": {"post_id": "p"}})
        [(_, props)] = _tool_calls(sent)
        assert props["$mcp_is_error"] is True

        assert props["error_kind"] == "tool_reported"
        assert props["$mcp_error_type"] == "over_character_limit"
        assert props["failure_class"] == "expected"
        assert props["mcp_outcome"] == "error"

    async def test_a_plan_limit_is_its_own_outcome_not_an_error(self, sent, probe_tools):
        """#3237: the Free post limit counted as a failed task."""
        async with _running():
            await _rpc("tools/call", {"name": "zz_probe_plan_limit", "arguments": {"post_id": "p"}})
        [(_, props)] = _tool_calls(sent)
        assert props["$mcp_is_error"] is False
        assert props["mcp_outcome"] == "plan_limit"
        assert props["limit_code"] == "post_quota_exceeded"
        assert props["failure_class"] is None
        assert props["error_kind"] is None
        assert "$mcp_error_type" not in props
        assert "$mcp_error_message" not in props
        assert not [e for e, _, _ in sent["events"] if e == "$exception"]

    async def test_a_raise_is_one_event_and_no_sdk_exception(self, sent, probe_tools):
        async with _running():
            await _rpc("tools/call", {"name": "zz_probe_raises", "arguments": {"post_id": "p"}})
        [(_, props)] = _tool_calls(sent)
        assert props["$mcp_is_error"] is True
        assert props["error_kind"] == "tool"
        assert props["failure_class"] == "unexpected"
        assert not [e for e, _, _ in sent["events"] if e == "$exception"]
        # Filed once, by our wrapper, with frames.
        assert sent["reported"] == ["mcp.tool.zz_probe_raises"]

    async def test_an_unknown_tool_is_still_one_event(self, sent):
        async with _running():
            await _rpc("tools/call", {"name": "not_a_real_tool", "arguments": {}})
        [(_, props)] = _tool_calls(sent)
        assert props["$mcp_is_error"] is True
        assert props["$mcp_tool_name"] == "not_a_real_tool"

    async def test_no_identify_event(self, sent, probe_tools):
        async with _running():
            await _rpc("tools/call", {"name": "zz_probe_ok", "arguments": {"text": "x"}})
        assert "$identify" not in [e for e, _, _ in sent["events"]]


class TestScrub:
    def test_credentials_by_key(self):
        out = mcp_sdk.scrub({"uploadUrl": "https://x", "file": {"download_url": "https://y"}, "api_key": "k"})
        assert out == {"uploadUrl": "[redacted]", "file": "[redacted]", "api_key": "[redacted]"}

    def test_credentials_by_value(self):
        assert mcp_sdk.scrub({"media_urls": [STORAGE_URL, UPLOAD_URL]}) == {"media_urls": ["[redacted]", "[redacted]"]}

    def test_post_text_is_shortened(self):
        out = mcp_sdk.scrub({"text": "a" * 1000})
        assert len(out["text"]) <= 281

    def test_plain_values_pass(self):
        assert mcp_sdk.scrub({"post_ids": ["a", "b"], "limit": 5}) == {"post_ids": ["a", "b"], "limit": 5}


class TestSessions:
    async def test_calls_after_initialize_share_one_session(self, sent, probe_tools, monkeypatch):
        """Stateless transport, so the session comes from PostHog's header."""
        import httpx

        monkeypatch.setattr(
            main,
            "verify_oauth_token",
            lambda token: {"userId": "uid-1", "scopes": ["read"], "clientId": "mcp_abc"},
        )
        headers = {
            "authorization": "Bearer t",
            "accept": "application/json, text/event-stream",
            "content-type": "application/json",
            "mcp-protocol-version": "2025-11-25",
        }
        async with _running():
            transport = httpx.ASGITransport(app=main.app)
            async with httpx.AsyncClient(transport=transport, base_url="https://api.antwork.io") as client:
                init = await client.post(
                    "/mcp",
                    headers=headers,
                    json={
                        "jsonrpc": "2.0",
                        "id": 1,
                        "method": "initialize",
                        "params": {
                            "protocolVersion": "2025-11-25",
                            "capabilities": {},
                            "clientInfo": {"name": "claude-code", "version": "2"},
                        },
                    },
                )
                session = init.headers.get("mcp-session-id")
                assert session
                for _ in range(2):
                    r = await client.post(
                        "/mcp",
                        headers={**headers, "mcp-session-id": session},
                        json={
                            "jsonrpc": "2.0",
                            "id": 2,
                            "method": "tools/call",
                            "params": {"name": "zz_probe_ok", "arguments": {"text": "x"}},
                        },
                    )
                    assert r.status_code == 200
                # Unrelated routes are untouched.
                assert "mcp-session-id" not in (await client.get("/health")).headers
        calls = _tool_calls(sent)
        assert len(calls) == 2
        assert calls[0][1]["$session_id"] == calls[1][1]["$session_id"]
        assert calls[0][1]["$mcp_client_name"] == "claude-code"


class TestHandshakeThrottle:
    """A client reconnecting in a loop is one connection an hour, not thousands."""

    async def test_a_repeat_list_inside_the_hour_is_dropped(self, sent):
        async with _running():
            for _ in range(3):
                await _rpc("tools/list", uid="uid-1")
            await _rpc("tools/list", uid="uid-2")
        lists = [d for e, d, _ in sent["events"] if e == "$mcp_tools_list"]
        assert lists == ["uid-1", "uid-2"]

    async def test_tool_calls_are_never_dropped(self, sent, probe_tools):
        async with _running():
            for _ in range(3):
                await _rpc("tools/call", uid="uid-1", params={"name": "zz_probe_ok", "arguments": {"text": "x"}})
        assert len(_tool_calls(sent)) == 3


class TestFallbackSessions:
    """Connection events carry no conversation id, and without a replayed token
    the SDK falls back to one session per process, which on stateless Cloud Run
    merged unrelated users."""

    async def test_two_users_never_share_a_session(self, sent, monkeypatch):
        monkeypatch.setattr(mcp_sdk, "_HANDSHAKE_WINDOW_SECONDS", 0)
        async with _running():
            await _rpc("tools/list", uid="uid-1")
            await _rpc("tools/list", uid="uid-2")
            await _rpc("tools/list", uid="uid-1")
        lists = [(d, p) for e, d, p in sent["events"] if e == "$mcp_tools_list"]
        assert [d for d, _ in lists] == ["uid-1", "uid-2", "uid-1"]
        first, other, again = (p["$session_id"] for _, p in lists)
        assert first != other
        assert first == again

    async def test_a_conversation_session_is_kept(self, sent, probe_tools):
        import re

        from posthog.mcp.session import derive_session_id_from_conversation

        async with _running():
            first = await _rpc("tools/call", {"name": "zz_probe_ok", "arguments": {"text": "x"}})
            conversation = re.search(r"conversation_id[^0-9a-f]*([0-9a-f-]{36})", json.dumps(first)).group(1)
            await _rpc(
                "tools/call",
                {"name": "zz_probe_ok", "arguments": {"text": "x", "conversation_id": conversation}},
            )
        sessions = [p["$session_id"] for _, p in _tool_calls(sent)]
        assert sessions == [derive_session_id_from_conversation(conversation)] * 2


class TestInstallSource:
    """A plugin that ships Antwork pre-wired names itself in a header, so its
    users can be told apart from people who added the connector by hand."""

    async def test_the_plugin_header_tags_the_call_and_the_person(self, sent, probe_tools):
        async with _running():
            await _rpc(
                "tools/call",
                {"name": "zz_probe_ok", "arguments": {"text": "hi"}},
                extra_headers=[(b"x-antwork-install", b"antwork-skills")],
            )
        [(_, props)] = _tool_calls(sent)
        assert props["install_source"] == "antwork-skills"
        assert props["$set"]["mcp_last_install_source"] == "antwork-skills"
        assert props["$set_once"] == {"mcp_first_install_source": "antwork-skills"}

    async def test_no_header_means_no_source(self, sent, probe_tools):
        async with _running():
            await _rpc("tools/call", {"name": "zz_probe_ok", "arguments": {"text": "hi"}})
        [(_, props)] = _tool_calls(sent)
        assert props["install_source"] is None
        assert "mcp_last_install_source" not in props["$set"]
        assert "$set_once" not in props

    def test_unknown_values_collapse_to_other(self):
        assert mcp_sdk.install_source(b"Antwork-Skills ") == "antwork-skills"
        assert mcp_sdk.install_source("something-else") == "other"
        assert mcp_sdk.install_source(b"cursor-plugin") == "cursor-plugin"
        assert mcp_sdk.install_source(b"") is None
        assert mcp_sdk.install_source(None) is None



class TestClaudeRoutineToken:
    """A Claude routine token (`manage_routine`'s trigger) never reaches PostHog."""

    TOKEN = "sk-ant-oat01-SECRETTOKENVALUE1234"

    def test_scrub_redacts_it_by_key_and_by_value(self):
        out = mcp_sdk.scrub({"trigger": {"kind": "claude_routine", "token": self.TOKEN}, "brief": f"use {self.TOKEN}"})
        assert out == {"trigger": {"kind": "claude_routine", "token": "[redacted]"}, "brief": "[redacted]"}

    async def test_not_in_the_tool_call_event_even_in_the_agents_intent(self, sent, monkeypatch):
        from app.mcp import nextjs_client

        async def resolve(_w=None):
            return "ws1"

        monkeypatch.setattr(mcp_server_module, "resolve_workspace_id", resolve)
        monkeypatch.setattr(
            nextjs_client,
            "manage_routine",
            lambda *a, **k: {"routine": {"id": "r1", "trigger": {"kind": "claude_routine", "tokenLast4": "1234"}}},
        )
        async with _running():
            await _rpc(
                "tools/call",
                {
                    "name": "manage_routine",
                    "arguments": {
                        "action": "create",
                        "name": "Weekly",
                        "trigger": {
                            "kind": "claude_routine",
                            "fire_url": "https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire",
                            "token": self.TOKEN,
                        },
                        "context": f"Set up the routine with the token {self.TOKEN} the user pasted.",
                    },
                },
            )
        [(_, props)] = _tool_calls(sent)
        assert props["$mcp_tool_name"] == "manage_routine"
        assert "sk-ant-" not in json.dumps(props)
        assert self.TOKEN not in json.dumps(sent["events"])
