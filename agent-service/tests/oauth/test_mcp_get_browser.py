"""GET /mcp: a browser goes to the setup page, a client without a token gets
the OAuth challenge, an authenticated client gets 405.

On 2026-09-25 a new user failed to add Antwork to ChatGPT twice, then opened
https://api.antwork.io/mcp in their browser and got raw JSON. The URL belongs in
an AI app's connector form; a person who lands on it needs to be told that.

On 2026-09-26 a Codex build (codex-mcp-client/0.158.0-alpha.2) looped POST 401
→ GET 405 for forty minutes and never fetched .well-known. The unauthenticated
GET now carries the same 401 challenge as the POST, so a client that falls back
to GET can still start OAuth.
"""

import pytest

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def _call_mcp(
    method: str,
    accept: str | None = None,
    token: str | None = None,
) -> tuple[int, dict[str, str]]:
    from app.main import MCPRoutingMiddleware

    async def _unreachable_app(scope, receive, send):  # pragma: no cover
        raise AssertionError("the middleware must answer this request itself")

    headers = []
    if accept is not None:
        headers.append((b"accept", accept.encode()))
    if token is not None:
        headers.append((b"authorization", f"Bearer {token}".encode()))
    scope = {"type": "http", "method": method, "path": "/mcp", "headers": headers}
    captured: dict[str, object] = {}

    async def send(message):
        if message["type"] == "http.response.start":
            captured["status"] = message["status"]
            captured["headers"] = {k.decode().lower(): v.decode() for k, v in message["headers"]}

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    await MCPRoutingMiddleware(_unreachable_app)(scope, receive, send)
    return captured["status"], captured["headers"]  # type: ignore[return-value]


def _assert_oauth_challenge(headers: dict[str, str]) -> None:
    challenge = headers["www-authenticate"]
    assert challenge.startswith("Bearer ")
    assert 'resource_metadata="' in challenge
    assert "/.well-known/oauth-protected-resource/mcp" in challenge


async def test_browser_is_redirected_to_setup_docs():
    status, headers = await _call_mcp(
        "GET", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
    )
    assert status == 302
    assert headers["location"].endswith("/docs/mcp?from=server-url")


@pytest.mark.parametrize(
    "accept", ["text/event-stream", None, "text/event-stream, text/html"]
)
async def test_unauthenticated_get_gets_the_oauth_challenge(accept):
    status, headers = await _call_mcp("GET", accept)
    assert status == 401
    _assert_oauth_challenge(headers)


async def test_get_and_post_carry_the_same_challenge():
    _, get_headers = await _call_mcp("GET", "text/event-stream")
    _, post_headers = await _call_mcp("POST", "application/json, text/event-stream")
    assert get_headers["www-authenticate"] == post_headers["www-authenticate"]


async def test_unauthenticated_post_is_unchanged():
    status, headers = await _call_mcp("POST", "application/json, text/event-stream")
    assert status == 401
    _assert_oauth_challenge(headers)
    assert 'error="' not in headers["www-authenticate"]


async def test_invalid_token_get_gets_invalid_token_challenge(monkeypatch):
    import app.main as main

    monkeypatch.setattr(main, "verify_oauth_token", lambda token: None)
    status, headers = await _call_mcp("GET", "text/event-stream", token="expired")
    assert status == 401
    assert headers["www-authenticate"].startswith('Bearer error="invalid_token", ')
    _assert_oauth_challenge(headers)


async def test_authenticated_get_still_gets_405(monkeypatch):
    import app.main as main

    monkeypatch.setattr(main, "verify_oauth_token", lambda token: {"user_id": "u1"})
    status, headers = await _call_mcp("GET", "text/event-stream", token="good")
    assert status == 405
    assert headers["allow"] == "POST"
