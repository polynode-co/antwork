"""`request_upload_url` hands out a signed URL only where something can PUT to it.

On 2026-10-06 a Claude user's model asked for four upload URLs in 17 seconds
for one sale's images and nothing reached the bucket, so the tool refused on
every host that renders panels. The Claude apps' code execution sandbox can
PUT once the user allows storage.googleapis.com, so since 2026-10-15 only
ChatGPT, whose runtime never can, is refused; Claude gets the URL with the fix
for a blocked PUT spelled out.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.analytics import mcp_results
from app.mcp import server

WID = "ws-1"


@pytest.fixture(autouse=True)
def _media_scope():
    from app.mcp import context

    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


def _call(ui: bool, ui_actions: bool, minted=("https://signed", "workspaces/ws-1/media/x.png", 900)):
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "host_supports_ui", return_value=ui),
        patch.object(server, "host_supports_ui_actions", return_value=ui_actions),
        patch.object(server, "mint_signed_upload_url", return_value=minted) as mint,
    ):
        result = asyncio.run(server.request_upload_url(mime_type="image/png", byte_size=1000))
    return result, mint


def test_claude_gets_the_url_for_its_sandbox():
    result, mint = _call(ui=True, ui_actions=True)
    assert result["signedUrl"] == "https://signed"
    assert "sandbox" in result["instruction"]
    hint = result["ifUploadBlocked"]
    assert "storage.googleapis.com" in hint and "Add media" in hint
    mint.assert_called_once()


def test_chatgpt_gets_no_url_and_is_sent_to_its_upload_tools():
    result, mint = _call(ui=True, ui_actions=False)
    assert result["error"] == "signed_upload_unavailable_on_this_host"
    assert "attach_chatgpt_file" in result["howToFix"]
    mint.assert_not_called()


def test_a_shell_host_still_gets_the_url():
    result, mint = _call(ui=False, ui_actions=False)
    assert result["signedUrl"] == "https://signed"
    assert "curl -X PUT" in result["instruction"]
    mint.assert_called_once()


def test_the_refusal_is_classified_expected():
    assert "signed_upload_unavailable_on_this_host" in mcp_results._EXPECTED_CODES


def test_a_shell_host_is_told_what_blocks_the_put_and_how_to_fix_it():
    # 2026-10-15: a claude.ai sandbox could not reach storage.googleapis.com,
    # and the model fell back to base64 into the iframe-only upload tool.
    result, _ = _call(ui=False, ui_actions=False)
    hint = result["ifUploadBlocked"]
    assert "storage.googleapis.com" in hint
    assert "Settings > Capabilities" in hint
    assert "Add media" in hint
    assert "upload_media_inline" in hint
