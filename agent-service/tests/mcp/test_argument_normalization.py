"""Covers argument normalization at the tool-call boundary.

A host that echoes a returned camelCase field name (`accountId`) back as a tool
argument, or sends an argument the tool does not declare (`status`), made the
SDK reject the whole `tools/call` during validation — before the tool body
could answer with a readable `{"error": ...}`. `_normalize_registered_tool_arguments`
snake-cases known keys and drops unknown ones on the way in.

These tests also guard the SDK internals the wrapper reaches into, so an SDK
upgrade fails loudly rather than silently reinstating the rejection.
"""

from __future__ import annotations

import pytest

from app.mcp import server
from app.mcp.server import mcp


class TestCamelToSnake:
    def test_camel_case_becomes_snake_case(self):
        assert server._camel_to_snake("accountId") == "account_id"
        assert server._camel_to_snake("userTags") == "user_tags"
        assert server._camel_to_snake("scheduledFor") == "scheduled_for"

    def test_snake_case_passes_through(self):
        assert server._camel_to_snake("account_id") == "account_id"
        assert server._camel_to_snake("text") == "text"


class TestNormalizeToolArguments:
    KNOWN = frozenset({"text", "account_id", "user_tags"})

    def test_remaps_camel_case_to_a_known_parameter(self):
        result = server._normalize_tool_arguments({"accountId": "a1"}, self.KNOWN)
        assert result == {"account_id": "a1"}

    def test_drops_a_key_that_matches_no_parameter(self):
        result = server._normalize_tool_arguments(
            {"account_id": "a1", "status": "draft"}, self.KNOWN
        )
        assert result == {"account_id": "a1"}

    def test_the_reported_create_post_payload_binds(self):
        # `{'accountId': ..., 'status': 'draft'}` — the exact shape that lost a
        # round trip on 2026-08-25.
        result = server._normalize_tool_arguments(
            {"accountId": "a1", "status": "draft", "text": "hi"}, self.KNOWN
        )
        assert result == {"account_id": "a1", "text": "hi"}

    def test_an_exact_key_wins_over_a_remapped_one(self):
        result = server._normalize_tool_arguments(
            {"account_id": "keep", "accountId": "drop"}, self.KNOWN
        )
        assert result == {"account_id": "keep"}

    def test_a_non_dict_and_empty_known_pass_through(self):
        assert server._normalize_tool_arguments(None, self.KNOWN) is None
        assert server._normalize_tool_arguments({"accountId": "a1"}, frozenset()) == {
            "accountId": "a1"
        }

    def test_it_logs_the_keys_it_drops(self, caplog):
        # A dropped key is the evidence when a call still fails downstream, so
        # the normalizer must name what it pruned.
        with caplog.at_level("INFO"):
            server._normalize_tool_arguments(
                {"account_id": "a1", "status": "draft", "extraThing": 1}, self.KNOWN
            )
        assert "status" in caplog.text
        assert "extraThing" in caplog.text

    def test_it_stays_silent_when_it_drops_nothing(self, caplog):
        with caplog.at_level("INFO"):
            server._normalize_tool_arguments({"accountId": "a1"}, self.KNOWN)
        assert "dropped" not in caplog.text


class TestConnectedPlatformsError:
    """`get_post_context` called with no `platform` answers from the tool body.

    A missing required argument used to make the SDK reject the call before the
    body ran. `platform` is optional now, and the body returns the choices so
    the model retries in one hop.
    """

    def test_it_lists_connected_platforms_and_active_accounts(self):
        result = server._connected_platforms_error(
            [
                {"id": "a1", "platform": "linkedin", "accountName": "Brand"},
                {"id": "a2", "platform": "x", "accountName": "Handle"},
            ]
        )
        assert result["connectedPlatforms"] == ["linkedin", "x"]
        assert {a["accountId"] for a in result["activeAccounts"]} == {"a1", "a2"}
        assert "platform" in result["error"]

    def test_it_asks_the_user_to_connect_when_none_exist(self):
        result = server._connected_platforms_error([])
        assert "connectedPlatforms" not in result
        assert "connect" in result["error"].lower()


class TestPlatformFromAccountId:
    """An `account_id` names its platform, so `get_post_context` needs nothing else.

    On 2026-10-17 a new user's agent sent `account_id` alone, got "needs a
    `platform`", and retried with the platform it already knew.
    """

    ACCOUNT = {"workspaceId": "ws1", "platform": "facebook", "isActive": True}

    def _stub_account(self, monkeypatch, acc):
        monkeypatch.setattr(
            "app.firestore.social_accounts.get_social_account", lambda _id: acc
        )

    def test_the_resolver_takes_the_platform_from_the_account(self, monkeypatch):
        self._stub_account(monkeypatch, dict(self.ACCOUNT))
        acc = server._resolve_account_for_platform("ws1", None, "fb1")
        assert (acc["id"], acc["platform"]) == ("fb1", "facebook")

    def test_a_platform_that_disagrees_is_still_refused(self, monkeypatch):
        self._stub_account(monkeypatch, dict(self.ACCOUNT))
        assert "error" in server._resolve_account_for_platform("ws1", "x", "fb1")

    def test_another_workspaces_account_is_refused(self, monkeypatch):
        self._stub_account(monkeypatch, {**self.ACCOUNT, "workspaceId": "ws2"})
        assert "error" in server._resolve_account_for_platform("ws1", None, "fb1")

    async def test_get_post_context_answers_without_platform(self, monkeypatch):
        async def wid(_w):
            return "ws1"

        async def passthrough(payload, *_a, **_k):
            return payload

        async def empty(*_a, **_k):
            return {}

        async def no_posts(*_a, **_k):
            return {"fb1": []}

        self._stub_account(monkeypatch, dict(self.ACCOUNT))
        monkeypatch.setattr(server, "_resolve_wid", wid)
        monkeypatch.setattr(server, "get_workspace", lambda _w: {"name": "Mine"})
        monkeypatch.setattr(server, "_context_posts_for_accounts", no_posts)
        monkeypatch.setattr(server, "_pinterest_board_context", empty)
        monkeypatch.setattr(server, "_daily_cap_context", empty)
        monkeypatch.setattr(server, "_cap_tier", lambda _u: "free")
        monkeypatch.setattr(server, "get_user_id", lambda: "u1")
        monkeypatch.setattr(server, "_stamp_connections", passthrough)
        monkeypatch.setattr(server, "_with_first_draft_hint", passthrough)

        out = await server.get_post_context(account_id="fb1")

        assert "error" not in out
        assert out["account"]["platform"] == "facebook"
        assert out["account"]["accountId"] == "fb1"

    async def test_a_lone_account_needs_no_argument_at_all(self, monkeypatch):
        # 2026-10-18: a workspace with one Facebook account was told to name a
        # platform. With one account there is nothing to choose.
        monkeypatch.setattr(
            server,
            "get_workspace_social_accounts",
            lambda _w: [{"id": "fb1", "platform": "facebook"}],
        )
        await self.test_get_post_context_answers_without_platform(monkeypatch)

    async def test_several_accounts_still_get_the_choices(self, monkeypatch):
        async def wid(_w):
            return "ws1"

        monkeypatch.setattr(server, "_resolve_wid", wid)
        monkeypatch.setattr(
            server,
            "get_workspace_social_accounts",
            lambda _w: [
                {"id": "fb1", "platform": "facebook"},
                {"id": "x1", "platform": "x"},
            ],
        )
        out = await server.get_post_context()
        assert out["connectedPlatforms"] == ["facebook", "x"]


class TestGetPostContextSignature:
    def test_platform_is_optional(self):
        # The premise of the fix: `platform` must have a default at the schema
        # layer, or the SDK rejects a no-argument call before the body answers.
        tool = next(
            t for t in mcp._tool_manager.list_tools() if t.name == "get_post_context"
        )
        required = tool.parameters.get("required", [])
        assert "platform" not in required


class TestRemovedToolNames:
    """A cut tool answers with its replacement instead of a bare "Unknown tool"."""

    async def test_a_removed_tool_names_its_replacement(self):
        from mcp.server.mcpserver.exceptions import ToolError

        with pytest.raises(ToolError, match="add_media"):
            await mcp._tool_manager.call_tool("register_uploaded_media", {}, None)

    def test_no_removed_name_is_registered(self):
        registered = {t.name for t in mcp._tool_manager.list_tools()}
        assert not registered & set(server.REMOVED_TOOLS)


class TestTheSDKSurfaceWeDependOn:
    def test_the_tool_manager_exposes_a_callable_call_tool(self):
        assert callable(getattr(mcp._tool_manager, "call_tool", None))

    def test_every_registered_tool_got_a_known_key_set(self):
        assert server._NORMALIZED_TOOL_COUNT == len(mcp._tool_manager.list_tools())
        assert server._NORMALIZED_TOOL_COUNT > 0

    def test_create_post_declares_snake_case_account_id(self):
        # The premise of the fix: the tool declares `account_id`, so a host
        # sending `accountId` cannot bind without normalization.
        tool = next(
            t for t in mcp._tool_manager.list_tools() if t.name == "create_post"
        )
        properties = tool.parameters.get("properties", {})
        assert "account_id" in properties
        assert "accountId" not in properties


class TestCallToolWrapper:
    async def test_it_normalizes_before_delegating(self):
        seen: dict = {}

        class FakeTool:
            def __init__(self, name, props):
                self.name = name
                self.parameters = {
                    "type": "object",
                    "properties": {p: {} for p in props},
                }

        class FakeManager:
            def __init__(self, tools):
                self._tools = tools

            def list_tools(self):
                return self._tools

            async def call_tool(self, name, arguments, *args, **kwargs):
                seen["name"] = name
                seen["arguments"] = arguments
                return "ok"

        class FakeServer:
            def __init__(self, manager):
                self._tool_manager = manager

        manager = FakeManager([FakeTool("create_post", ["text", "account_id"])])
        count = server._normalize_registered_tool_arguments(FakeServer(manager))
        assert count == 1

        result = await manager.call_tool(
            "create_post", {"accountId": "a1", "status": "draft", "text": "hi"}
        )
        assert result == "ok"
        assert seen["arguments"] == {"text": "hi", "account_id": "a1"}

    async def test_an_unregistered_tool_name_passes_arguments_through(self):
        seen: dict = {}

        class FakeManager:
            def list_tools(self):
                return []

            async def call_tool(self, name, arguments, *args, **kwargs):
                seen["arguments"] = arguments
                return "ok"

        class FakeServer:
            def __init__(self, manager):
                self._tool_manager = manager

        manager = FakeManager()
        server._normalize_registered_tool_arguments(FakeServer(manager))
        await manager.call_tool("unknown", {"accountId": "a1"})
        assert seen["arguments"] == {"accountId": "a1"}


class TestNormalizeHashtags:
    """The key-shape normalizer above cannot help a wrong VALUE shape.

    `_normalize_tool_arguments` fixes `accountId` -> `account_id`. It does not
    look at what the value is, so `hashtags='a,b,c'` still reached pydantic as a
    string against a `list[str]` and lost the whole call — a real prd
    `create_post` on 2026-08-31, with every hashtag present in the string.
    """

    def test_a_comma_separated_string_becomes_a_list(self):
        assert server._normalize_hashtags("alpha,beta,gamma") == [
            "alpha",
            "beta",
            "gamma",
        ]

    def test_spaces_and_mixed_separators_split_too(self):
        assert server._normalize_hashtags("one, two  three") == ["one", "two", "three"]

    def test_the_hash_prefix_is_stripped_from_either_shape(self):
        assert server._normalize_hashtags("#one,#two") == ["one", "two"]
        assert server._normalize_hashtags(["#one", "two"]) == ["one", "two"]

    def test_a_correct_list_is_unchanged(self):
        assert server._normalize_hashtags(["one", "two"]) == ["one", "two"]

    def test_none_stays_none(self):
        """`update_post` reads None as "leave hashtags alone", not "clear them"."""
        assert server._normalize_hashtags(None) is None

    def test_empty_and_junk_entries_are_dropped(self):
        assert server._normalize_hashtags("one,,  ,two") == ["one", "two"]
        assert server._normalize_hashtags([]) == []
        assert server._normalize_hashtags("") == []
