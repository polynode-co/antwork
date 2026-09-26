"""GET /mcp: a browser is sent to the setup page, a client still gets 405.

On 2026-09-25 a new user failed to add Antwork to ChatGPT twice, then opened
https://api.antwork.io/mcp in their browser and got raw JSON. The URL belongs in
an AI app's connector form; a person who lands on it needs to be told that.
"""

import pytest

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def _get_mcp(accept: str | None) -> tuple[int, dict[str, str]]:
    from app.main import MCPRoutingMiddleware

    async def _unreachable_app(scope, receive, send):  # pragma: no cover
        raise AssertionError("GET /mcp must be answered by the middleware")

    headers = [(b"accept", accept.encode())] if accept is not None else []
    scope = {"type": "http", "method": "GET", "path": "/mcp", "headers": headers}
    captured: dict[str, object] = {}

    async def send(message):
        if message["type"] == "http.response.start":
            captured["status"] = message["status"]
            captured["headers"] = {k.decode().lower(): v.decode() for k, v in message["headers"]}

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    await MCPRoutingMiddleware(_unreachable_app)(scope, receive, send)
    return captured["status"], captured["headers"]  # type: ignore[return-value]


async def test_browser_is_redirected_to_setup_docs():
    status, headers = await _get_mcp(
        "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
    )
    assert status == 302
    assert headers["location"].endswith("/docs/mcp?from=server-url")


async def test_sse_listener_still_gets_405():
    status, headers = await _get_mcp("text/event-stream")
    assert status == 405
    assert headers["allow"] == "POST"


async def test_client_without_accept_still_gets_405():
    status, _ = await _get_mcp(None)
    assert status == 405


async def test_accept_listing_both_is_treated_as_a_client():
    status, _ = await _get_mcp("text/event-stream, text/html")
    assert status == 405
