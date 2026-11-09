"""Four `unexpected` MCP failures, each answered and scored right.

- `create_post(posts=...)` with every entry refused said only "No posts were
  created."
- `get_post` timing out while the app starts a new revision filed an `$exception`.
- `fetch_platform_posts` with an unknown account id scored `unexpected`.
- `add_media(file=...)` answered "too big, or the link expired" for every cause.
"""

from types import SimpleNamespace

import httpx
import pytest

from app.analytics.mcp_results import ToolOutcome, _reported_error
from app.mcp import nextjs_client
from app.mcp.server import _TEMPORARILY_UNAVAILABLE, _chatgpt_file_failure_response, _no_posts_created


def _outcome(payload: dict) -> ToolOutcome:
    outcome = _reported_error({"structuredContent": payload})
    assert outcome is not None
    return outcome


def test_no_posts_created_names_each_refusal_and_scores_it_expected():
    rows = [{"accountId": "PLACEHOLDER", "status": "rejected", "error": "No active account 'PLACEHOLDER' in this workspace."}]
    payload = _no_posts_created(rows)
    assert "PLACEHOLDER: No active account" in payload["error"]
    assert payload["posts"] == rows
    assert _outcome(payload).expected


def test_no_posts_created_lifts_a_shared_code():
    rows = [
        {"accountId": "a1", "status": "rejected", "error": "media_required", "message": "YouTube needs a video."},
        {"accountId": "a2", "status": "rejected", "error": "media_required", "message": "Instagram needs media."},
    ]
    payload = _no_posts_created(rows)
    assert payload["code"] == "media_required"
    assert "a1: YouTube needs a video." in payload["error"]
    assert _outcome(payload).expected


def test_no_posts_created_from_our_failure_stays_unexpected():
    payload = _no_posts_created([{"accountId": "a1", "status": "rejected", "error": "Failed to create post."}])
    assert "code" not in payload
    assert not _outcome(payload).expected


def test_a_timeout_on_the_app_is_a_504_internal_server_error(monkeypatch):
    def boom(*_args, **_kwargs):
        raise httpx.ReadTimeout("The read operation timed out")

    monkeypatch.setattr(nextjs_client.httpx, "post", boom)
    monkeypatch.setattr(nextjs_client, "_get_headers", lambda: {})
    with pytest.raises(nextjs_client.InternalServerError) as caught:
        nextjs_client._call("http://next/api/internal/x", {}, timeout=20)
    assert caught.value.status_code == 504


def test_temporarily_unavailable_is_an_expected_retry():
    assert _outcome(dict(_TEMPORARILY_UNAVAILABLE)).expected


def test_unknown_account_id_on_fetch_platform_posts_is_expected():
    message = "No connected account found with id Ex4mpleAcc0untId0002. Call list_social_accounts for this workspace's account ids."
    assert _outcome({"error": message}).expected


def _failure(code, **kw):
    return SimpleNamespace(code=code, status=kw.get("status"), size=kw.get("size"), max_size=kw.get("max_size"), provider=None)


def test_chatgpt_file_too_large_is_an_expected_refusal_with_the_cap():
    payload = _chatgpt_file_failure_response(_failure("too_large", max_size=100 * 1024 * 1024))
    assert payload["code"] == "too_large"
    assert "100" in payload["error"]
    assert _outcome(payload).expected


@pytest.mark.parametrize("code,status", [("remote_http_error", 403), ("remote_http_error", 404), ("fetch_failed", None), ("fetch_timeout", None)])
def test_chatgpt_expired_link_is_an_expected_refusal(code, status):
    payload = _chatgpt_file_failure_response(_failure(code, status=status))
    assert payload["code"] == "chatgpt_file_expired"
    assert "attach the file again" in payload["error"]
    assert _outcome(payload).expected


def test_chatgpt_file_storage_failure_stays_unexpected():
    payload = _chatgpt_file_failure_response(_failure("storage_failed"))
    assert payload["code"] == "storage_failed"
    assert not _outcome(payload).expected
