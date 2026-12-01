"""A `redirect_uri` is only ever https, http on loopback, or a native app scheme.

Checked at registration, at /authorize (for clients registered before the rule)
and before /oauth/callback answers, deny included."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest
from fastapi import HTTPException

from app.oauth import router
from app.oauth.redirect_uri import is_allowed_redirect_uri

ALLOWED = [
    "https://claude.ai/api/mcp/auth_callback",
    "https://chatgpt.com/connector_platform_oauth_redirect",
    "https://www.cursor.com/agents/mcp/oauth/callback",
    "https://oauth-redirect.googleusercontent.com/r/gemini",
    "http://localhost:33418/callback",
    "http://127.0.0.1:6274/oauth/callback",
    "http://127.0.0.2/cb",
    "http://[::1]:8080/cb",
    "cursor://anysphere.cursor-mcp/oauth/callback",
    "vscode://vscode.github-authentication/did-authenticate",
    "com.example.app:/oauth2redirect",
]

REFUSED = [
    "javascript:alert(1)//",
    "javascript://example.com/%0aalert(1)",
    "JavaScript://example.com/%0Aalert(1)",
    "java\tscript://example.com/%0aalert(1)",
    " javascript://example.com/%0aalert(1)",
    "data://text/html,<script>alert(1)</script>",
    "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
    "vbscript://example.com/msgbox",
    "file:///etc/passwd",
    "blob://https://antwork.io/uuid",
    "about://blank",
    "filesystem://https://antwork.io/temporary/x",
    "ms-msdt://id",
    "search-ms://query",
    "ftp://example.com/cb",
    "http://example.com/cb",
    "http://localhost.example.com/cb",
    "http://127.0.0.1.example.com/cb",
    "http://localhost@example.com/cb",
    "https:///no-host",
    "https://client.example/cb#fragment",
    "https://client.example\\@evil.example/cb",
    "relative/path",
    "",
]


@pytest.mark.parametrize("uri", ALLOWED)
def test_allowed(uri):
    assert is_allowed_redirect_uri(uri)


@pytest.mark.parametrize("uri", REFUSED)
def test_refused(uri):
    assert not is_allowed_redirect_uri(uri)


@pytest.mark.parametrize("uri", REFUSED)
async def test_register_refuses(uri, monkeypatch):
    def fail_create_client(*args, **kwargs):
        raise AssertionError("a refused redirect_uri must not be stored")

    monkeypatch.setattr(router, "create_client", fail_create_client)
    with pytest.raises(HTTPException) as excinfo:
        await router.oauth_register(
            router.RegisterRequest(client_name="probe", redirect_uris=["https://ok.example/cb", uri])
        )
    assert excinfo.value.status_code == 400
    assert excinfo.value.detail["error"] == "invalid_redirect_uri"


@pytest.mark.parametrize("uri", REFUSED)
async def test_authorize_refuses_a_legacy_registration(uri, monkeypatch):
    monkeypatch.setattr(router, "get_client", lambda cid: {"redirect_uris": [uri], "client_name": "legacy"})

    def fail_create_auth_request(**kwargs):
        raise AssertionError("no code may be issued for a refused redirect_uri")

    monkeypatch.setattr(router, "create_auth_request", fail_create_auth_request)
    with pytest.raises(HTTPException) as excinfo:
        await router.oauth_authorize(client_id="c1", redirect_uri=uri, code_challenge="x" * 43)
    assert excinfo.value.status_code == 400


async def test_authorize_still_accepts_an_allowed_registration(monkeypatch):
    uri = "cursor://anysphere.cursor-mcp/oauth/callback"
    monkeypatch.setattr(router, "get_client", lambda cid: {"redirect_uris": [uri], "client_name": "Cursor"})
    monkeypatch.setattr(router, "create_auth_request", lambda **kwargs: datetime(2026, 12, 1, tzinfo=timezone.utc))
    response = await router.oauth_authorize(client_id="c1", redirect_uri=uri, code_challenge="x" * 43)
    assert response.status_code in (302, 307)


@pytest.mark.parametrize("action", ["deny", "approve"])
@pytest.mark.parametrize("uri", ["javascript://example.com/%0aalert(1)", "data:text/html,x"])
async def test_callback_refuses_before_answering(uri, action, monkeypatch):
    monkeypatch.setattr(
        router,
        "get_consent_request",
        lambda request_id: {"client_id": "c1", "redirect_uri": uri, "state": "s"},
    )

    def fail(*args, **kwargs):
        raise AssertionError("the callback must stop before verifying or issuing a code")

    monkeypatch.setattr(router, "verify_firebase_id_token", fail)
    monkeypatch.setattr(router, "issue_code_for_request", fail)
    monkeypatch.setattr(router, "delete_consent_request", fail)
    with pytest.raises(HTTPException) as excinfo:
        await router.oauth_callback(
            router.CallbackRequest(request="r", action=action), authorization="Bearer t"
        )
    assert excinfo.value.status_code == 400


async def test_consent_request_read_refuses_a_disallowed_uri(monkeypatch):
    monkeypatch.setattr(
        router,
        "get_consent_request",
        lambda request_id: {"client_id": "c1", "redirect_uri": "data:text/html,x", "state": "s"},
    )
    with pytest.raises(HTTPException) as excinfo:
        await router.oauth_consent_request(request="r")
    assert excinfo.value.status_code == 400


async def test_callback_deny_still_answers_an_allowed_uri(monkeypatch):
    monkeypatch.setattr(
        router,
        "get_consent_request",
        lambda request_id: {"client_id": "c1", "redirect_uri": "https://client.example/cb", "state": "s"},
    )
    monkeypatch.setattr(router, "delete_consent_request", lambda request_id: None)
    result = await router.oauth_callback(router.CallbackRequest(request="r", action="deny"))
    assert result["redirect_uri"].startswith("https://client.example/cb?error=access_denied")
