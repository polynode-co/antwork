"""The Gemini app (gemini.google.com) adds custom MCP apps through dynamic
client registration (support.google.com/gemini/answer/17209137, read
2026-10-26). Google's help article does not publish the callback; the shape
below is Google's account-linking redirect, `oauth-redirect.googleusercontent.com/r/<id>`,
and is an assumption until a registration is seen. Registration must accept
it unchanged, and /authorize must then accept the one registered.

The Gemini app registers as "Google" with the MCP handshake name "Gemini"."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest
from fastapi import HTTPException

from app.oauth import router

CALLBACK = "https://oauth-redirect.googleusercontent.com/r/gemini"


async def test_register_accepts_the_gemini_callback(monkeypatch):
    captured = {}

    def fake_create_client(client_name, redirect_uris, logo_uri=None):
        captured["client_name"] = client_name
        captured["redirect_uris"] = redirect_uris
        return {"client_id": "g1", "client_name": client_name, "redirect_uris": redirect_uris}

    monkeypatch.setattr(router, "create_client", fake_create_client)

    client = await router.oauth_register(router.RegisterRequest(client_name="Google", redirect_uris=[CALLBACK]))

    assert captured == {"client_name": "Google", "redirect_uris": [CALLBACK]}
    assert client["redirect_uris"] == [CALLBACK]
    assert client["token_endpoint_auth_method"] == "none"


async def test_authorize_accepts_the_registered_gemini_callback(monkeypatch):
    monkeypatch.setattr(
        router, "get_client", lambda cid: {"redirect_uris": [CALLBACK], "client_name": "Google"}
    )
    monkeypatch.setattr(
        router, "create_auth_request", lambda **kwargs: datetime(2026, 10, 26, tzinfo=timezone.utc)
    )

    response = await router.oauth_authorize(client_id="g1", redirect_uri=CALLBACK, code_challenge="x" * 43)

    assert response.status_code in (302, 307)


async def test_authorize_rejects_a_different_googleusercontent_path(monkeypatch):
    # The registered URI is matched exactly, not by host.
    monkeypatch.setattr(
        router, "get_client", lambda cid: {"redirect_uris": [CALLBACK], "client_name": "Google"}
    )
    monkeypatch.setattr(
        router, "create_auth_request", lambda **kwargs: datetime(2026, 10, 26, tzinfo=timezone.utc)
    )

    with pytest.raises(HTTPException):
        await router.oauth_authorize(
            client_id="g1",
            redirect_uri="https://oauth-redirect.googleusercontent.com/r/someone-else",
            code_challenge="x" * 43,
        )
