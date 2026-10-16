"""`request_upload_url` hands every client an address on our own upload endpoint.

History: it used to refuse on hosts that rendered the MCP-App post card, then
returned a signed storage.googleapis.com URL that needed a second call
(`register_uploaded_media`) and a third per extra post (`attach_media`), and
that Claude's sandbox blocks until the user allows all of Google Cloud
Storage. Now it returns `uploadUrl` on the agent's own host (`AGENT_PUBLIC_URL`):
one curl stores the file and attaches it to every post on the ticket, at any
size up to the store's cap.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.analytics import mcp_results
from app.mcp import context, server
from app.uploads import tickets

WID = "ws-1"


@pytest.fixture(autouse=True)
def _media_scope():
    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


def _call(client: str | None = "Claude", **kwargs):
    context.set_client_name(client)
    try:
        with patch.object(server, "_resolve_wid", side_effect=lambda _w: WID):
            return asyncio.run(server.request_upload_url(**kwargs))
    finally:
        context.set_client_name(None)


def _ticket(result) -> tickets.UploadTicket:
    return tickets.verify_upload_ticket(result["uploadUrl"].rsplit("/", 1)[1])


@pytest.mark.parametrize("client", ["Claude", "claude-ai", "ChatGPT", "openai-mcp", "claude-code", "Cursor", None])
def test_every_client_gets_an_upload_url_on_our_host(client):
    result = _call(client, mime_type="image/png", byte_size=1000)
    assert result["uploadUrl"].startswith(f"{server.AGENT_PUBLIC_URL}/uploads/")
    assert "curl -sS -X PUT --data-binary @<local_path>" in result["instruction"]
    assert result["uploadUrl"] in result["instruction"]
    assert "register_uploaded_media" not in result["instruction"]
    assert "signedUrl" not in result and "gcsPath" not in result


def test_size_and_type_are_optional():
    result = _call()
    assert result["uploadUrl"]
    assert _ticket(result).wid == WID


@pytest.mark.parametrize(
    ("mime", "size"),
    [("video/mp4", 300 * 1024 * 1024), ("application/pdf", 900 * 1024 * 1024), (None, 200 * 1024 * 1024)],
)
def test_a_large_file_also_goes_to_our_endpoint(mime, size):
    # No signed-storage branch: the endpoint streams, so size does not route.
    result = _call(mime_type=mime, byte_size=size)
    assert "/uploads/" in result["uploadUrl"]
    assert "storage.googleapis.com" not in str(result)


def test_the_ticket_carries_the_user_workspace_and_posts():
    result = _call(attach_to_post_ids=["p1", "p2", "p1"])
    ticket = _ticket(result)
    assert ticket.uid == "test-user" and ticket.wid == WID
    assert ticket.post_ids == ("p1", "p2")
    assert result["attachesTo"] == ["p1", "p2"]
    assert result["expiresInSeconds"] == tickets.UPLOAD_TICKET_TTL


def test_each_address_is_its_own_ticket():
    assert _ticket(_call()).jti != _ticket(_call()).jti


def test_too_many_posts_is_refused():
    result = _call(attach_to_post_ids=[f"p{i}" for i in range(server._MAX_ATTACH_POSTS + 1)])
    assert result["error"] == "too_many_posts"


def test_a_declared_type_or_size_is_still_checked():
    assert "Unsupported mime_type" in _call(mime_type="image/svg+xml")["error"]
    assert "out of range" in _call(mime_type="image/png", byte_size=11 * 1024 * 1024)["error"]
    assert "out of range" in _call(mime_type="video/mp4", byte_size=2 * 1024 * 1024 * 1024)["error"]
    assert "out of range" in _call(byte_size=0)["error"]


def test_the_old_refusal_code_is_gone():
    assert "signed_upload_unavailable_on_this_host" not in mcp_results._EXPECTED_CODES


def test_a_blocked_put_is_told_the_fix_and_the_fallback(monkeypatch):
    # 2026-10-15: a claude.ai sandbox could not reach storage.googleapis.com,
    # and the model fell back to base64 into an iframe-only upload tool.
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io")
    result = _call("Claude")
    hint = result["ifUploadBlocked"]
    assert "api.antwork.io" in hint
    assert "storage.googleapis.com" not in hint
    assert "Settings > Capabilities" in hint
    assert "`mediaUrl`" in hint
    assert "Add media" not in hint and "upload_media_inline" not in hint
    assert result["libraryUrl"] == "https://antwork.io/workspace/ws-1/media"


def test_a_minting_failure_points_at_the_composer():
    with patch.object(server, "mint_upload_ticket", side_effect=RuntimeError("no secret")):
        result = _call("ChatGPT")
    assert "`mediaUrl`" in result["error"]
    assert "Add media" not in result["error"]
