"""Guards the assumptions `_instrument_registered_tools` makes about the SDK.

The wrapper reaches into `mcp`'s internals: it iterates
`server._tool_manager.list_tools()` and replaces each `Tool.fn` after
registration. That is safe in `mcp` 1.26 because `Tool.from_function` computes
`fn_metadata`, `parameters` and `output_schema` up front and `Tool.run` resolves
`self.fn` at call time — but both are private surface, and the pin is a range
(`mcp>=1.13.0,<2.0.0`).

So these tests exist to fail loudly on an SDK upgrade rather than silently stop
reporting, which is the failure mode that produced the audit in the first place.
"""

from __future__ import annotations

import pytest

from app.mcp.server import mcp


class TestTheSDKSurfaceWeDependOn:
    def test_the_tool_manager_is_still_there(self):
        assert hasattr(mcp, "_tool_manager")
        assert callable(getattr(mcp._tool_manager, "list_tools", None))

    def test_tools_still_expose_a_replaceable_fn(self):
        tools = mcp._tool_manager.list_tools()
        assert tools, "no tools registered"
        for tool in tools:
            assert hasattr(tool, "fn"), tool.name

    def test_every_registered_tool_got_wrapped(self):
        from app.mcp import server

        # Not a fixed number: the point is that the count tracks registration,
        # so a 40th tool cannot be added and silently miss instrumentation.
        assert server._INSTRUMENTED_TOOL_COUNT == len(mcp._tool_manager.list_tools())
        assert server._INSTRUMENTED_TOOL_COUNT > 0

    def test_wrapping_did_not_disturb_the_advertised_schema(self):
        # The schema is computed at registration from the ORIGINAL function. If
        # a future SDK moved that to call time, replacing `fn` would change what
        # clients see — a far worse bug than missing telemetry.
        for tool in mcp._tool_manager.list_tools():
            assert tool.parameters, tool.name
            assert tool.parameters.get("type") == "object", tool.name


class TestReportingBehaviour:
    @pytest.mark.asyncio
    async def test_an_escaping_exception_is_reported_and_re_raised(self, monkeypatch):
        from app.mcp import server

        reported: list[tuple] = []
        monkeypatch.setattr(
            server.errors,
            "report_error",
            lambda exc, scope, **kw: reported.append((exc, scope, kw)),
        )

        async def boom():
            raise ValueError("tool blew up")

        wrapped = server._reporting_wrapper("create_post", boom)

        with pytest.raises(ValueError):
            # Re-raised, so FastMCP still builds the `isError` result the
            # client was already getting.
            await wrapped()

        assert len(reported) == 1
        exc, scope, kw = reported[0]
        assert isinstance(exc, ValueError)
        assert scope == "mcp.tool.create_post"
        # Per (tool, type) — one broken tool is one issue however many users hit it.
        assert kw["fingerprint"] == "mcp_tool_raised:create_post:ValueError"

    @pytest.mark.asyncio
    async def test_a_successful_call_is_untouched(self, monkeypatch):
        from app.mcp import server

        reported: list = []
        monkeypatch.setattr(
            server.errors, "report_error", lambda *a, **kw: reported.append(a)
        )

        async def fine(x):
            return {"success": True, "x": x}

        wrapped = server._reporting_wrapper("get_post", fine)

        assert await wrapped(1) == {"success": True, "x": 1}
        assert reported == []

    @pytest.mark.asyncio
    async def test_a_returned_error_dict_is_not_reported_here(self, monkeypatch):
        """The 107 `{"error": ...}` returns are logged at their `except` site
        and picked up by the logging bridge, which has the traceback. Reporting
        them here as well would file one defect twice."""
        from app.mcp import server

        reported: list = []
        monkeypatch.setattr(
            server.errors, "report_error", lambda *a, **kw: reported.append(a)
        )

        async def refuses():
            return {"error": "Post not found."}

        wrapped = server._reporting_wrapper("get_post", refuses)

        # The wrapper adds the troubleshooting link (`help_links.py`), nothing else.
        assert await wrapped() == {
            "error": "Post not found.",
            "helpUrl": "https://antwork.io/docs/mcp/troubleshooting#post-not-found",
        }
        assert reported == []
