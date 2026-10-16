"""`request_upload_url` hands out a signed URL to every client.

It used to refuse on hosts that rendered the MCP-App post card: everywhere
until 2026-10-15, then ChatGPT only (`signed_upload_unavailable_on_this_host`),
sending the user to the card's Add media button. The card is gone (2026-10-16),
so the URL is minted for any caller that can PUT, and the fallback for one that
cannot is the post's `mediaUrl` in the web composer.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.analytics import mcp_results
from app.mcp import context, server

WID = "ws-1"


@pytest.fixture(autouse=True)
def _media_scope():
    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


def _call(client: str | None, minted=("https://signed", "workspaces/ws-1/media/x.png", 900)):
    context.set_client_name(client)
    try:
        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "mint_signed_upload_url", return_value=minted) as mint,
        ):
            result = asyncio.run(server.request_upload_url(mime_type="image/png", byte_size=1000))
    finally:
        context.set_client_name(None)
    return result, mint


@pytest.mark.parametrize("client", ["Claude", "claude-ai", "ChatGPT", "openai-mcp", "claude-code", "Cursor", None])
def test_every_client_gets_the_url(client):
    result, mint = _call(client)
    assert result["signedUrl"] == "https://signed"
    assert "curl -X PUT" in result["instruction"]
    assert "hostSupportsUi" not in result and "hostSupportsUiActions" not in result
    mint.assert_called_once()


def test_the_old_refusal_code_is_gone():
    assert "signed_upload_unavailable_on_this_host" not in mcp_results._EXPECTED_CODES


def test_a_blocked_put_is_told_the_fix_and_the_fallback(monkeypatch):
    # 2026-10-15: a claude.ai sandbox could not reach storage.googleapis.com,
    # and the model fell back to base64 into an iframe-only upload tool.
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io")
    result, _ = _call("Claude")
    hint = result["ifUploadBlocked"]
    assert "storage.googleapis.com" in hint
    assert "Settings > Capabilities" in hint
    assert "`mediaUrl`" in hint
    assert "Add media" not in hint and "upload_media_inline" not in hint
    assert result["libraryUrl"] == "https://antwork.io/workspace/ws-1/media"


def test_a_signing_failure_points_at_the_composer():
    result, _ = _call("ChatGPT", minted=None)
    assert "`mediaUrl`" in result["error"]
    assert "Add media" not in result["error"]
