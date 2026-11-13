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


class TestArgumentAliases:
    """Names a tool does not declare but that mean one of its own (add_media)."""

    def test_post_id_and_post_ids_reach_attach_to_post_ids(self):
        assert server._apply_argument_aliases("add_media", {"url": "u", "post_id": "p1"}) == {
            "url": "u",
            "attach_to_post_ids": ["p1"],
        }
        assert server._apply_argument_aliases("add_media", {"url": "u", "postIds": ["p1", "p2"]}) == {
            "url": "u",
            "attach_to_post_ids": ["p1", "p2"],
        }

    def test_the_declared_parameter_wins(self):
        out = server._apply_argument_aliases("add_media", {"attach_to_post_ids": ["a"], "post_id": "b"})
        assert out == {"attach_to_post_ids": ["a"]}

    def test_a_file_link_name_is_the_url(self):
        assert server._apply_argument_aliases("add_media", {"image_url": "https://x/a.png"}) == {
            "url": "https://x/a.png"
        }

    def test_other_tools_are_untouched(self):
        assert server._apply_argument_aliases("create_post", {"post_id": "p1"}) == {"post_id": "p1"}

    def test_every_alias_targets_a_declared_parameter(self):
        tools = {t.name: t for t in mcp._tool_manager.list_tools()}
        for name, aliases in server.ARGUMENT_ALIASES.items():
            props = tools[name].parameters["properties"]
            for alias, (target, _wrap) in aliases.items():
                assert target in props
                assert alias not in props

    def test_aliases_then_known_keys_bind_a_camel_case_post_id(self):
        tool = {t.name: t for t in mcp._tool_manager.list_tools()}["add_media"]
        out = server._normalize_tool_arguments(
            server._apply_argument_aliases("add_media", {"url": "https://x/a.png", "postId": "p1"}),
            frozenset(tool.parameters["properties"]),
        )
        assert out == {"url": "https://x/a.png", "attach_to_post_ids": ["p1"]}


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

    def test_spaces_split_only_a_string_without_commas(self):
        assert server._normalize_hashtags("one two  three") == ["one", "two", "three"]

    def test_commas_keep_multi_word_tags_whole(self):
        """YouTube tags: "home battery, solar power" was four one-word tags."""
        assert server._normalize_hashtags("home battery, solar power") == ["home battery", "solar power"]
        assert server._normalize_hashtags("one, #two  three") == ["one", "two three"]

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


class TestPinterestBoardId:
    """Board ids are long numbers; a model sending one unquoted got a pydantic
    `string_type` dump instead of a draft."""

    BOARD = 1000000000000000872

    @pytest.mark.parametrize("tool_name", ["create_post", "update_post"])
    def test_a_numeric_board_id_is_taken_as_its_string(self, tool_name):
        tools = {t.name: t for t in mcp._tool_manager.list_tools()}
        model = tools[tool_name].fn_metadata.arg_model
        parsed = model.model_validate({"pinterest_board_id": self.BOARD})
        assert parsed.pinterest_board_id == str(self.BOARD)

    def test_a_string_or_none_is_unchanged(self):
        assert server._board_id("abc") == "abc"
        assert server._board_id(None) is None

    def test_a_draft_spec_carries_the_string(self):
        spec = server._draft_spec(
            text="t", account_id="a", hashtags=None, goal=None, user_tags=None,
            pinterest_board_id=self.BOARD,
        )
        assert spec["pinterestBoardId"] == str(self.BOARD)


class TestStringListArguments:
    """A list argument sent as one string becomes the list it meant (2026-11-13:
    the Antwork CLI sent `attach_to_post_ids=[b0840...]` as a string, and the
    SDK refused it before `add_media` could answer)."""

    def test_finds_the_list_of_string_arguments_from_the_schema(self):
        tool = next(t for t in mcp._tool_manager.list_tools() if t.name == "add_media")
        params = server._string_list_params(tool.parameters)
        assert params["attach_to_post_ids"] is True
        assert params["media_ids"] is True
        assert params["urls"] is False
        assert "url" not in params
        assert "file" not in params

    def test_an_argument_that_also_takes_a_string_is_left_alone(self):
        tool = next(t for t in mcp._tool_manager.list_tools() if t.name == "create_post")
        assert "hashtags" not in server._string_list_params(tool.parameters)

    @pytest.mark.parametrize(
        ("value", "expected"),
        [
            ("[b084040053c9fa4e9fce]", ["b084040053c9fa4e9fce"]),
            ("b084040053c9fa4e9fce", ["b084040053c9fa4e9fce"]),
            ("[a1, b2]", ["a1", "b2"]),
            ("a1,b2", ["a1", "b2"]),
            ('["a1","b2"]', ["a1", "b2"]),
            ("", None),
            (["a1"], ["a1"]),
        ],
    )
    def test_id_lists(self, value, expected):
        assert server._coerce_string_list(value, True) == expected

    def test_an_id_string_that_is_not_ids_is_left_for_the_sdk_to_refuse(self):
        assert server._coerce_string_list("two words", True) == "two words"

    def test_text_lists_are_never_split_on_commas(self):
        assert server._coerce_string_list("https://x.test/a,b.png", False) == ["https://x.test/a,b.png"]
        assert server._coerce_string_list('["https://x.test/1.png"]', False) == ["https://x.test/1.png"]

    def test_the_cli_payload_is_coerced(self):
        tool = next(t for t in mcp._tool_manager.list_tools() if t.name == "add_media")
        params = server._string_list_params(tool.parameters)
        out = server._coerce_list_arguments({"attach_to_post_ids": "[b0840]", "upload": {}}, params)
        assert out == {"attach_to_post_ids": ["b0840"], "upload": {}}


class TestTerminalNoFileReceived:
    def test_a_terminal_client_is_pointed_at_upload(self, monkeypatch):
        monkeypatch.setattr(server, "get_client_name", lambda: "claude-code")
        out = server._no_file_received("w1", ["p1"])
        assert out["error"] == "no_file_received"
        assert "upload={}" in out["nextStep"] and "curl" in out["nextStep"]
        assert "chat" not in out["nextStep"]

    def test_the_antwork_cli_is_pointed_at_its_upload_command(self, monkeypatch):
        monkeypatch.setattr(server, "get_client_name", lambda: "Antwork CLI")
        assert "antwork upload" in server._no_file_received("w1", [])["nextStep"]

    def test_a_chat_client_keeps_the_chat_advice(self, monkeypatch):
        monkeypatch.setattr(server, "get_client_name", lambda: "ChatGPT")
        assert "in the chat" in server._no_file_received("w1", [])["nextStep"]
