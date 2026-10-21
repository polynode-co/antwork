"""Cut tools the published ChatGPT app still calls are served by their replacements.

A published ChatGPT app keeps the tool list it was published with, which can
predate the 2026-10-16 cuts. One offering `attach_chatgpt_file` and not
`add_media` made an image attached in ChatGPT fail with "no
longer exists". `LEGACY_TOOL_ALIASES` translates each old call into the new one
at the `call_tool` boundary.
"""

from __future__ import annotations

import pytest

from app.mcp import server
from app.mcp.server import mcp

CURRENT = {
    "add_media": ["file", "url", "upload", "media_ids", "media_urls", "attach_to_post_ids", "workspace_id"],
    "list_posts": ["status", "query", "platform", "campaign_id", "date_from", "date_to", "limit", "group_by_day", "workspace_id"],
    "schedule_post": ["scheduled_for", "post_ids", "campaign_id", "post_id", "workspace_id"],
    "publish_post": ["post_ids", "campaign_id", "post_id", "workspace_id"],
    "list_workspaces": [],
}


def _wrapped_manager():
    """A fake tool manager with the current tools, wrapped like the real one."""
    seen: dict = {}

    class FakeTool:
        def __init__(self, name, props):
            self.name = name
            self.parameters = {"type": "object", "properties": {p: {} for p in props}}

    class FakeManager:
        def list_tools(self):
            return [FakeTool(n, p) for n, p in CURRENT.items()]

        async def call_tool(self, name, arguments, *args, **kwargs):
            seen["name"] = name
            seen["arguments"] = arguments
            return "ok"

    class FakeServer:
        def __init__(self, manager):
            self._tool_manager = manager

    manager = FakeManager()
    server._normalize_registered_tool_arguments(FakeServer(manager))
    return manager, seen


FILE = {"download_url": "https://files.oaiusercontent.com/x", "file_id": "file_1"}


@pytest.mark.parametrize(
    ("old", "arguments", "new", "expected"),
    [
        (
            "attach_chatgpt_file",
            {"file": FILE, "attach_to_post_id": "p1"},
            "add_media",
            {"file": FILE, "attach_to_post_ids": ["p1"]},
        ),
        # camelCase keys, as a host echoing our payloads sends them.
        (
            "attach_chatgpt_file",
            {"file": FILE, "attachToPostId": "p1", "workspaceId": "w1"},
            "add_media",
            {"file": FILE, "workspace_id": "w1", "attach_to_post_ids": ["p1"]},
        ),
        ("attach_chatgpt_file", {"file": FILE, "attach_to_post_id": None}, "add_media", {"file": FILE}),
        ("upload_media", {"image_url": "https://x/a.png", "mime_type": "image/png"}, "add_media", {"url": "https://x/a.png"}),
        (
            "request_upload_url",
            {"mime_type": "image/png", "byte_size": 10},
            "add_media",
            {"upload": {"mime_type": "image/png", "byte_size": 10}},
        ),
        ("whoami", {}, "list_workspaces", {}),
        ("get_workspace_settings", {"workspace_id": "w1"}, "list_workspaces", {}),
        (
            "get_calendar",
            {"date_from": "2026-10-01", "date_to": "2026-10-31"},
            "list_posts",
            {"group_by_day": True, "date_from": "2026-10-01", "date_to": "2026-10-31"},
        ),
        (
            "schedule_campaign",
            {"scheduled_for": "2026-10-22T09:00:00Z", "campaign_id": "c1"},
            "schedule_post",
            {"scheduled_for": "2026-10-22T09:00:00Z", "campaign_id": "c1"},
        ),
        ("publish_campaign", {"post_ids": ["p1", "p2"]}, "publish_post", {"post_ids": ["p1", "p2"]}),
        ("retry_failed_post", {"post_id": "p1"}, "publish_post", {"post_id": "p1"}),
    ],
)
async def test_an_old_call_reaches_its_replacement(old, arguments, new, expected):
    manager, seen = _wrapped_manager()
    assert await manager.call_tool(old, arguments) == "ok"
    assert seen == {"name": new, "arguments": expected}


async def test_a_none_payload_still_translates():
    manager, seen = _wrapped_manager()
    await manager.call_tool("whoami", None)
    assert seen["name"] == "list_workspaces"


def test_every_alias_lands_on_a_registered_tool():
    registered = {t.name for t in mcp._tool_manager.list_tools()}
    for old, (keys, translate) in server.LEGACY_TOOL_ALIASES.items():
        new, _ = translate({k: "x" for k in keys})
        assert new in registered, f"{old} -> {new}"


def test_no_alias_is_advertised():
    registered = {t.name for t in mcp._tool_manager.list_tools()}
    assert not registered & set(server.LEGACY_TOOL_ALIASES)


def test_the_old_keys_are_ones_the_new_tool_can_take():
    """An alias that passes a key its target does not declare would be pruned."""
    params = {
        t.name: set((t.parameters or {}).get("properties", {}))
        for t in mcp._tool_manager.list_tools()
    }
    for old, (keys, translate) in server.LEGACY_TOOL_ALIASES.items():
        new, out = translate({k: ("x" if k != "file" else FILE) for k in keys})
        assert set(out) <= params[new], f"{old} -> {new}: {set(out) - params[new]}"


async def test_a_removed_tool_without_an_alias_still_names_the_way():
    from mcp.server.mcpserver.exceptions import ToolError

    with pytest.raises(ToolError, match="web app"):
        await mcp._tool_manager.call_tool("disconnect_social_account", {}, None)
