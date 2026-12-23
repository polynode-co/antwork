"""A call the argument schema rejects answers `invalid_arguments`, scored expected.

`manage_routine({})` reached the SDK's validation and came back as pydantic's
raw "1 validation error for manage_routineArguments" with `isError`, recorded
as an unexpected failure. The wrapper around the tool manager's `call_tool`
turns that rejection into the same refusal a tool body returns.
"""

from __future__ import annotations

import pytest
from mcp.server.mcpserver.exceptions import ToolError, UnexpectedToolError

from app.analytics import mcp_sdk
from app.mcp import server
from app.mcp.server import mcp


@pytest.fixture
def call_state():
    state: dict = {}
    token = mcp_sdk.CALL_STATE.set(state)
    yield state
    mcp_sdk.CALL_STATE.reset(token)


async def test_manage_routine_with_no_arguments_is_an_expected_refusal(call_state):
    answer = await mcp._tool_manager.call_tool("manage_routine", {}, None)

    assert answer["error"] == "invalid_arguments"
    message = answer["message"]
    assert "`action` is required by manage_routine." in message
    assert "list, get, create, update, pause, resume, delete, run_now" in message
    assert '{"action": "list"}' in message
    assert "validation error" not in message

    outcome = call_state["outcome"]
    assert not outcome.ok
    assert outcome.code == "invalid_arguments"
    assert mcp_sdk.outcome_properties(outcome)["failure_class"] == "expected"


async def test_the_wire_answer_is_a_structured_refusal_not_is_error(call_state):
    result = await mcp._tool_manager.call_tool("manage_routine", {}, None, convert_result=True)

    assert not result.is_error
    assert result.structured_content["error"] == "invalid_arguments"


async def test_a_wrong_type_names_the_argument(call_state):
    answer = await mcp._tool_manager.call_tool(
        "manage_routine", {"action": "list", "max_posts_per_run": "lots"}, None
    )

    assert answer["error"] == "invalid_arguments"
    assert "`max_posts_per_run`" in answer["message"]


async def test_a_tool_without_a_hint_still_names_what_is_missing(call_state):
    tool = next(
        t for t in mcp._tool_manager.list_tools()
        if t.name not in server._INVALID_ARGUMENT_HINTS and t.parameters.get("required")
    )
    answer = await mcp._tool_manager.call_tool(tool.name, {}, None)

    assert answer["error"] == "invalid_arguments"
    for arg in tool.parameters["required"]:
        assert f"`{arg}`" in answer["message"]


def test_only_a_schema_error_is_converted():
    from pydantic import BaseModel, ValidationError

    class Args(BaseModel):
        action: str

    try:
        Args.model_validate({})
    except ValidationError as err:
        schema_error = err

    def raised(exc_type, cause):
        try:
            raise exc_type("Error executing tool x") from cause
        except ToolError as exc:
            return exc

    assert server._schema_validation_error(raised(ToolError, schema_error)) is schema_error
    # A crash wrapping a ValidationError from inside the body stays a crash.
    assert server._schema_validation_error(raised(UnexpectedToolError, schema_error)) is None
    assert server._schema_validation_error(raised(ToolError, ValueError("x"))) is None
