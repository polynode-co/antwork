"""A TikTok post sent to the creator's TikTok app is never reported as published (#3573).

`tiktok_settings: {"sendToApp": true}` sends the video to the user's TikTok
app to finish there (TikTok's "upload to inbox" flow). The publish worker
writes `platformStatus.tiktok = {status: "sent_to_app"}` and the post's
`status: "waiting_in_app"`. publish_post stops waiting on it, answers what the
user has to do next, and counts it apart from published posts.
"""

from __future__ import annotations

import copy

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws-a"
VIDEO = "https://firebasestorage.googleapis.com/v0/b/b/o/u%2Fclip.mp4?alt=media&token=t"


def _async(value):
    async def _inner(*_a, **_k):
        return value

    return _inner


def test_sent_to_app_is_a_terminal_status_with_the_next_step():
    formatted, urls = server._format_publish_results(
        {"tiktok": {"status": "sent_to_app", "publishId": "v_inbox_file~v2.1"}}, ["tiktok"]
    )
    assert formatted["tiktok"]["status"] == "sent_to_app"
    assert "not published" in formatted["tiktok"]["message"]
    assert "TikTok app" in formatted["tiktok"]["message"]
    assert urls == []
    assert "sent_to_app" in server._TERMINAL_PUBLISH_STATUSES


def test_one_send_to_app_answer_covers_every_tiktok_post_in_the_call():
    out = server._tiktok_settings_by_post(
        {"sendToApp": True}, ["p-1", "p-2"], ["p-1", "p-2"], {"p-1": "acct-1", "p-2": "acct-2"}
    )
    assert out == {"byPost": {"p-1": {"sendToApp": True}, "p-2": {"sendToApp": True}}}


@pytest.fixture
def publish_env(monkeypatch):
    posts = {
        "p-1": {"id": "p-1", "workspaceId": WID, "platform": "tiktok", "accountId": "a1", "status": "draft", "mediaUrls": [VIDEO]},
        "p-2": {"id": "p-2", "workspaceId": WID, "platform": "x", "accountId": "a2", "status": "draft", "mediaUrls": []},
    }
    sent: list[dict] = []

    async def stamp(payload, _wid, **_k):
        return payload

    async def wait_one(*_a, **_k):
        return {"platformStatus": {"tiktok": {"status": "sent_to_app", "publishId": "v_inbox_file~1"}}, "complete": True}

    async def wait_many(*_a, **_k):
        return {
            "p-1": {"tiktok": {"status": "sent_to_app", "publishId": "v_inbox_file~1"}},
            "p-2": {"x": {"status": "success", "publishedUrl": "https://x.com/i/1"}},
        }

    def publish(_wid, post_id, *_a, **kwargs):
        sent.append({"postId": post_id, **kwargs})
        return {"success": True}

    monkeypatch.setattr(server, "get_post_by_id", lambda pid: copy.deepcopy(posts.get(pid)))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_wait_for_publish_completion", wait_one)
    monkeypatch.setattr(server, "_wait_for_campaign_completion", wait_many)
    monkeypatch.setattr(nextjs_client, "publish_post", publish)
    context.set_user_context("u1", ["read", "write", "publish"])
    return sent


async def test_one_post_sent_to_the_app_says_so_and_is_not_published(publish_env):
    out = await server.publish_post(post_id="p-1", tiktok_settings={"sendToApp": True})
    assert out["sentToApp"] is True and out["published"] is False
    assert out["platforms"]["tiktok"]["status"] == "sent_to_app"
    assert "do not report it as published" in out["message"]
    assert "pending" not in out
    assert "url" not in out
    assert publish_env and publish_env[0].get("tiktok_settings") == {"sendToApp": True}


async def test_a_batch_counts_it_apart_from_published_posts(publish_env):
    out = await server.publish_post(post_ids=["p-1", "p-2"], tiktok_settings={"sendToApp": True})
    assert out["publishedCount"] == 1
    assert out["sentToAppCount"] == 1
    assert out["success"] is True
    by_id = {p["postId"]: p for p in out["posts"]}
    assert by_id["p-1"]["status"] == "sent_to_app"
    assert by_id["p-2"]["status"] == "success"
