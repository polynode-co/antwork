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

    def test_it_lists_connected_platforms_and_active_accounts(self, monkeypatch):
        monkeypatch.setattr(
            server,
            "get_workspace_social_accounts",
            lambda wid, *, inline_avatars=True: [
                {"id": "a1", "platform": "linkedin", "accountName": "Brand"},
                {"id": "a2", "platform": "x", "accountName": "Handle"},
            ],
        )
        result = server._connected_platforms_error("ws1")
        assert result["connectedPlatforms"] == ["linkedin", "x"]
        assert {a["accountId"] for a in result["activeAccounts"]} == {"a1", "a2"}
        assert "platform" in result["error"]

    def test_it_does_not_pay_for_avatars(self, monkeypatch):
        """This error only reads platform names.

        Inlining an avatar here would download and re-encode an image per
        connected account to build a one-line error string.
        """
        seen = {}

        def fake(wid, *, inline_avatars=True):
            seen["inline_avatars"] = inline_avatars
            return [{"id": "a1", "platform": "linkedin", "accountName": "Brand"}]

        monkeypatch.setattr(server, "get_workspace_social_accounts", fake)
        server._connected_platforms_error("ws1")
        assert seen["inline_avatars"] is False

    def test_it_asks_the_user_to_connect_when_none_exist(self, monkeypatch):
        monkeypatch.setattr(
            server, "get_workspace_social_accounts", lambda wid, *, inline_avatars=True: []
        )
        result = server._connected_platforms_error("ws1")
        assert "connectedPlatforms" not in result
        assert "connect" in result["error"].lower()


class TestGetPostContextSignature:
    def test_platform_is_optional(self):
        # The premise of the fix: `platform` must have a default at the schema
        # layer, or the SDK rejects a no-argument call before the body answers.
        tool = next(
            t for t in mcp._tool_manager.list_tools() if t.name == "get_post_context"
        )
        required = tool.parameters.get("required", [])
        assert "platform" not in required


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
