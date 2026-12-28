"""Print the text the MCP server serves to a model, as one readable file.

What a client (and a directory's automatic check) reads from `/mcp`: the
`instructions` of `initialize`, and for every tool in `tools/list` its
description, each `inputSchema` description at any depth, and its annotations;
then prompts and resources, when there are any.

Read over the real route (`MCPRoutingMiddleware`), not from the tool registry:
the analytics layer adds a tool (`find_other_options`) and three arguments to every
tool after registration, and a model reads those too.

    cd agent-service && uv run python -m scripts.dump_mcp_surface --write

writes `tests/fixtures/mcp_served_text.md`, the copy kept in the repository so
a change to any served sentence shows in a diff. Without `--write` it prints.
`tests/mcp/test_descriptions_state_facts.py` fails when that copy is stale, and
scans the same text for sentences that tell the model which call to make.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from unittest.mock import patch

os.environ.setdefault("OAUTH_JWT_SECRET", "dump-only")
os.environ.setdefault("MCP_CONNECT_SECRET", "dump-only")
os.environ.setdefault("OAUTH_ISSUER", "https://api.antwork.io")

PROTOCOL_VERSION = "2025-11-25"

#: The committed copy of `render(served_surface())`.
SNAPSHOT = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "mcp_served_text.md"


@dataclass(frozen=True)
class ServedTool:
    name: str
    title: str
    description: str
    #: `(dotted path, description)` for every described node of the input schema.
    parameters: list[tuple[str, str]]
    annotations: dict[str, Any]


@dataclass(frozen=True)
class ServedSurface:
    instructions: str
    tools: list[ServedTool]
    prompts: list[tuple[str, str]] = field(default_factory=list)
    resources: list[tuple[str, str]] = field(default_factory=list)

    def texts(self) -> list[tuple[str, str]]:
        """Every served text as `(where, text)`: what a scan has to read."""
        out = [("instructions", self.instructions)]
        for tool in self.tools:
            out.append((f"{tool.name}: description", tool.description))
            for title in {tool.title, str(tool.annotations.get("title") or "")} - {""}:
                out.append((f"{tool.name}: title", title))
            out += [(f"{tool.name}: {path}", text) for path, text in tool.parameters]
        out += [(f"prompt {name}", text) for name, text in self.prompts]
        out += [(f"resource {name}", text) for name, text in self.resources]
        return out


def schema_descriptions(schema: Any, path: str = "") -> list[tuple[str, str]]:
    """Each `description` in a JSON schema, with the dotted path of its node."""
    found: list[tuple[str, str]] = []
    if isinstance(schema, dict):
        text = schema.get("description")
        if isinstance(text, str) and text.strip():
            found.append((path or "(schema)", text))
        for key, value in schema.items():
            if key in ("properties", "$defs", "definitions") and isinstance(value, dict):
                for name, sub in value.items():
                    found += schema_descriptions(sub, f"{path}.{name}" if path else name)
            elif isinstance(value, (dict, list)):
                found += schema_descriptions(value, path)
    elif isinstance(schema, list):
        for item in schema:
            found += schema_descriptions(item, path)
    return found


async def _rpc(method: str, params: dict | None = None) -> dict:
    """One JSON-RPC request through the authenticated `/mcp` route."""
    from app import main

    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}).encode()
    delivered = False
    chunks: list[bytes] = []

    async def receive() -> dict:
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message: dict) -> None:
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
            (b"mcp-protocol-version", PROTOCOL_VERSION.encode()),
        ],
    }
    token_data = {"userId": "surface-dump", "scopes": ["read", "write", "publish", "media"], "clientId": "mcp_dump"}
    await asyncio.wait_for(
        main.MCPRoutingMiddleware(app=None)._handle_authenticated(scope, receive, send, token_data), timeout=10
    )
    raw = b"".join(chunks)
    answer = json.loads(raw) if raw else {}
    if "result" not in answer:
        raise RuntimeError(f"{method} answered {answer or 'nothing'}")
    return answer["result"]


async def served_surface() -> ServedSurface:
    """What `/mcp` answers to initialize, tools/list, prompts/list and resources/list."""
    from mcp.server.transport_security import TransportSecuritySettings

    from app import main
    from app.analytics import mcp_sdk
    from app.mcp.server import mcp

    mcp.streamable_http_app(
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    # Nothing here reads Firestore: the route's client lookups are answered locally.
    client = {"client_name": "Claude", "mcp_client_info_name": "claude-ai"}
    with (
        patch.object(main, "update_client_last_active", lambda *a, **k: None),
        patch.object(main, "get_client", lambda cid: client),
        patch.object(main, "set_client_info_name", lambda *a: None),
        patch.object(main, "set_client_surface", lambda *a: None),
        patch.object(mcp_sdk, "_is_internal", lambda uid: False),
    ):
        async with mcp.session_manager.run():
            init = await _rpc(
                "initialize",
                {
                    "protocolVersion": PROTOCOL_VERSION,
                    "capabilities": {},
                    "clientInfo": {"name": "claude-ai", "version": "1.0.0"},
                },
            )
            tools = (await _rpc("tools/list"))["tools"]
            prompts = (await _rpc("prompts/list")).get("prompts", [])
            resources = (await _rpc("resources/list")).get("resources", [])
            templates = (await _rpc("resources/templates/list")).get("resourceTemplates", [])
    return ServedSurface(
        instructions=init.get("instructions") or "",
        tools=[
            ServedTool(
                name=tool["name"],
                title=tool.get("title") or "",
                description=tool.get("description") or "",
                parameters=schema_descriptions(tool.get("inputSchema")),
                annotations=tool.get("annotations") or {},
            )
            for tool in sorted(tools, key=lambda t: t["name"])
        ],
        prompts=[
            (
                p["name"],
                " ".join([p.get("description") or "", *[a.get("description") or "" for a in p.get("arguments") or []]]),
            )
            for p in prompts
        ],
        resources=[
            (str(r.get("uri") or r.get("uriTemplate")), f"{r.get('name')}: {r.get('description') or ''}")
            for r in [*resources, *templates]
        ],
    )


def render(surface: ServedSurface) -> str:
    out: list[str] = ["# Served MCP text", "", "## initialize.instructions", "", surface.instructions, ""]
    out += [f"## tools/list ({len(surface.tools)} tools)", ""]
    for tool in surface.tools:
        out += [f"### {tool.name}", ""]
        if tool.title:
            out += [f"title: {tool.title}", ""]
        out += [f"annotations: {json.dumps(tool.annotations)}", "", "description:", "", tool.description, ""]
        if tool.parameters:
            out += ["inputSchema descriptions:", ""]
            out += [f"- `{path}`: {text}" for path, text in tool.parameters]
            out += [""]
    out += [f"## prompts/list ({len(surface.prompts)})", ""]
    out += [f"- `{name}`: {text}" for name, text in surface.prompts]
    out += ["", f"## resources/list ({len(surface.resources)})", ""]
    out += [f"- `{name}`: {text}" for name, text in surface.resources]
    return "\n".join(out).rstrip() + "\n"


if __name__ == "__main__":
    text = render(asyncio.run(served_surface()))
    if "--write" in sys.argv[1:]:
        SNAPSHOT.write_text(text, encoding="utf-8")
    else:
        print(text, end="")
