"""The 401 challenge on /mcp is how a client discovers where to authenticate.

MCP's authorization spec (2025-06-18) says a server MUST use `WWW-Authenticate` on a
401 "to indicate the location of the resource server metadata URL as described in
RFC 9728 Section 5.1", and the flow diagram has the client "Extract resource_metadata
from WWW-Authenticate".

We shipped `resource=` and `authorization_server_metadata_uri=` instead — neither is
the parameter RFC 9728 defines. Lenient clients recovered by guessing the well-known
path; strict ones, directory crawlers among them, could not start the flow at
all. These tests pin the parameter name.
"""

import re

import pytest

pytestmark = pytest.mark.anyio


def _challenge_params(header: str) -> dict[str, str]:
    """Parse `Bearer k="v", k2="v2"` into a dict."""
    assert header.startswith("Bearer "), header
    return dict(re.findall(r'(\w+)="([^"]*)"', header.removeprefix("Bearer ")))


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def _challenge_for(headers: dict[str, str]) -> tuple[int, dict[str, str]]:
    """Drive MCPRoutingMiddleware directly and capture the ASGI response."""
    from app.main import MCPRoutingMiddleware

    async def _unreachable_app(scope, receive, send):  # pragma: no cover
        raise AssertionError("request should have been rejected before the app")

    middleware = MCPRoutingMiddleware(_unreachable_app)
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/mcp",
        "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
    }

    captured: dict[str, object] = {}

    async def send(message):
        if message["type"] == "http.response.start":
            captured["status"] = message["status"]
            captured["headers"] = {
                k.decode().lower(): v.decode() for k, v in message["headers"]
            }

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    await middleware(scope, receive, send)
    return captured["status"], captured["headers"]  # type: ignore[return-value]


async def test_missing_token_challenge_points_at_protected_resource_metadata():
    status, headers = await _challenge_for({"content-length": "0"})

    assert status == 401
    params = _challenge_params(headers["www-authenticate"])
    assert "resource_metadata" in params, (
        "RFC 9728 §5.1 / MCP auth spec require `resource_metadata`; without it a "
        "spec-compliant client cannot discover the authorization server."
    )
    assert params["resource_metadata"].endswith("/.well-known/oauth-protected-resource/mcp")


async def test_invalid_token_challenge_also_carries_resource_metadata():
    status, headers = await _challenge_for(
        {"content-length": "0", "authorization": "Bearer not-a-real-token"}
    )

    assert status == 401
    params = _challenge_params(headers["www-authenticate"])
    assert params.get("error") == "invalid_token"
    assert params["resource_metadata"].endswith("/.well-known/oauth-protected-resource/mcp")


async def test_resource_metadata_is_absolute_https():
    _, headers = await _challenge_for({"content-length": "0"})
    url = _challenge_params(headers["www-authenticate"])["resource_metadata"]

    # Clients fetch this URL directly, so a relative or http:// value is unusable.
    assert url.startswith("https://"), url


def test_dcr_response_states_the_client_auth_method():
    """RFC 7591 §3.2.1 — the registration response carries the registered metadata.

    Leaving `token_endpoint_auth_method` out is not neutral: RFC 7591's default is
    `client_secret_basic`, so a strict client would try HTTP Basic for a public,
    secretless client and fail at the token endpoint. Our authorization-server
    metadata advertises `none`; the registration response has to agree.
    """
    from unittest.mock import patch

    from app.oauth import router as oauth_router

    fake = {
        "client_id": "mcp_test",
        "client_name": "probe",
        "redirect_uris": ["https://example.com/cb"],
    }
    with patch.object(oauth_router, "create_client", return_value=dict(fake)):
        import anyio

        body = oauth_router.RegisterRequest(
            client_name="probe", redirect_uris=["https://example.com/cb"]
        )
        result = anyio.run(oauth_router.oauth_register, body)

    assert result["token_endpoint_auth_method"] == "none"
    assert "authorization_code" in result["grant_types"]
    assert result["response_types"] == ["code"]
    # Still returns everything it did before.
    assert result["client_id"] == "mcp_test"
    assert result["redirect_uris"] == ["https://example.com/cb"]
