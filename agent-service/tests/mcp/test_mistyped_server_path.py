"""A server address with a stray tail is served as `/mcp`.

Discovery (`/.well-known/oauth-protected-resource/{path}`) answers for any
suffix, so a client set up with `…/mcp.`, `…/mcp` + U+2060 or a pasted
Markdown link signed in and then got 404 on every call. These pin that such a
path reaches the same auth checks as `/mcp`, and that other paths do not.
"""

import pytest
from fastapi.testclient import TestClient

from app.mcp.server_path import MistypedMcpPathMiddleware, is_mistyped_mcp_path

MISTYPED = [
    "/mcp.",
    "/mcp..",
    "/mcp,",
    "/mcp)",
    "/mcp]",
    "/mcp⁠",  # word joiner
    "/mcp​",  # zero-width space
    "/mcp﻿",  # byte-order mark
    "/mcp. ",
    "/mcp.⁠",
    "/mcp](https:/api.antwork.io/mcp)",
    "/mcp](https://api.antwork.io/mcp)",
    "/mcp](",
    "/mcp.](https:/api.antwork.io/mcp)",
]

NOT_MISTYPED = [
    "/mcp",
    "/mcpx",
    "/mcp/",
    "/mcp/other",
    "/mcp.json",
    "/mcp.x",
    "/mcp]x",
    "/mcp-old",
    "/.well-known/mcp.json",
    "/oauth/authorize",
    "/",
    "",
]


@pytest.mark.parametrize("path", MISTYPED)
def test_mistyped_paths_are_recognised(path):
    assert is_mistyped_mcp_path(path)


@pytest.mark.parametrize("path", NOT_MISTYPED)
def test_other_paths_are_not(path):
    assert not is_mistyped_mcp_path(path)


def _scope_seen_downstream(path: str) -> dict:
    import asyncio

    seen: dict = {}

    async def downstream(scope, receive, send):
        seen.update(scope)

    scope = {"type": "http", "method": "POST", "path": path, "raw_path": path.encode(), "headers": []}

    async def receive():  # pragma: no cover
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):  # pragma: no cover
        pass

    asyncio.run(MistypedMcpPathMiddleware(downstream)(scope, receive, send))
    return seen


@pytest.mark.parametrize("path", MISTYPED)
def test_middleware_rewrites_to_mcp(path):
    seen = _scope_seen_downstream(path)
    assert seen["path"] == "/mcp"
    assert seen["raw_path"] == b"/mcp"
    assert seen["method"] == "POST"


@pytest.mark.parametrize("path", ["/mcpx", "/mcp/other", "/health"])
def test_middleware_leaves_other_paths(path):
    seen = _scope_seen_downstream(path)
    assert seen["path"] == path
    assert seen["raw_path"] == path.encode()


@pytest.fixture(scope="module")
def client():
    from app.main import app

    return TestClient(app)


@pytest.mark.parametrize(
    "path",
    [
        "/mcp.",
        "/mcp%E2%81%A0",
        "/mcp%5D(https:/api.antwork.io/mcp)",
        "/mcp](https:/api.antwork.io/mcp)",
    ],
)
def test_app_challenges_mistyped_path_like_mcp(client, path):
    """Without a token: the same 401 and `WWW-Authenticate` as `/mcp`, not 404."""
    response = client.post(path, json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    expected = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert expected.status_code == 401
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == expected.headers["www-authenticate"]


@pytest.mark.parametrize("path", ["/mcpx", "/mcp/other"])
def test_app_still_404s_other_paths(client, path):
    assert client.post(path, json={}).status_code == 404
