"""A publish still in progress says when one check is worth making.

A publish_post call can answer `pending`, and agents then polled get_post / list_posts again and again within minutes. The pending
answer, and get_post on a post still going out, now carry `checkAfterSeconds`
and a `nextStep` that says it finishes on its own.
"""

from __future__ import annotations

import copy
from datetime import datetime, timedelta, timezone

import pytest

from app.mcp import context, nextjs_client, publish_timing, server

WID = "ws-a"
VIDEO = "https://firebasestorage.googleapis.com/v0/b/b/o/u%2Fclip.mp4?alt=media&token=t"
IMAGE = "https://firebasestorage.googleapis.com/v0/b/b/o/u%2Fpic.jpg?alt=media"


def _async(value):
    async def _inner(*_a, **_k):
        return value

    return _inner


def test_estimates_follow_platform_and_media():
    reel = publish_timing.typical_publish_seconds({"platform": "instagram", "mediaUrls": [VIDEO]})
    tweet = publish_timing.typical_publish_seconds({"platform": "x", "mediaUrls": []})
    carousel = publish_timing.typical_publish_seconds({"platform": "instagram", "mediaUrls": [IMAGE] * 4})
    youtube = publish_timing.typical_publish_seconds({"platform": "youtube", "mediaUrls": ["https://x/no-ext"]})
    assert reel > carousel > tweet
    assert youtube >= reel


def test_the_hint_counts_down_and_never_asks_for_a_poll():
    post = {"platform": "instagram", "mediaUrls": [VIDEO]}
    early = publish_timing.pending_publish_hint(post, elapsed_seconds=25)
    late = publish_timing.pending_publish_hint(post, elapsed_seconds=230)
    assert early["checkAfterSeconds"] > late["checkAfterSeconds"] >= 30
    assert "Do not call publish_post again" in early["nextStep"]
    assert "get_post" in early["nextStep"]
    slow = publish_timing.pending_publish_hint(post, elapsed_seconds=20 * 60)
    assert slow["checkAfterSeconds"] == 600 and "longer than usual" in slow["nextStep"]


def test_publishing_since_reads_a_due_scheduled_post_only():
    now = datetime(2026, 11, 9, 12, 0, tzinfo=timezone.utc)
    due = {"status": "scheduled", "platform": "x", "scheduledFor": (now - timedelta(seconds=40)).isoformat()}
    assert publish_timing.publishing_since(due, now) == pytest.approx(40)
    assert publish_timing.publishing_since({**due, "scheduledFor": (now + timedelta(hours=1)).isoformat()}, now) is None
    assert publish_timing.publishing_since({**due, "status": "draft"}, now) is None
    done = {**due, "platformStatus": {"x": {"status": "success"}}}
    assert publish_timing.publishing_since(done, now) is None
    # A retry between attempts is still going out.
    retrying = {**due, "platformStatus": {"x": {"status": "failed"}}}
    assert publish_timing.publishing_since(retrying, now) is not None
    # Long past its time it is stuck, which the health check handles: no hint.
    stuck = {**due, "scheduledFor": (now - timedelta(hours=8)).isoformat()}
    assert publish_timing.publishing_since(stuck, now) is None


@pytest.fixture
def publish_env(monkeypatch):
    posts = {
        "p-1": {"id": "p-1", "workspaceId": WID, "platform": "instagram", "accountId": "a1", "status": "draft", "mediaUrls": [VIDEO]},
        "p-2": {"id": "p-2", "workspaceId": WID, "platform": "x", "accountId": "a2", "status": "draft", "mediaUrls": []},
    }

    async def stamp(payload, _wid, **_k):
        return payload

    async def wait_one(*_a, **_k):
        return {"platformStatus": {}, "complete": False}

    async def wait_many(*_a, **_k):
        return {"p-2": {"x": {"status": "success", "publishedUrl": "https://x.com/i/1"}}}

    monkeypatch.setattr(server, "get_post_by_id", lambda pid: copy.deepcopy(posts.get(pid)))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_wait_for_publish_completion", wait_one)
    monkeypatch.setattr(server, "_wait_for_campaign_completion", wait_many)
    monkeypatch.setattr(nextjs_client, "publish_post", lambda *_a, **_k: {"success": True})
    context.set_user_context("u1", ["read", "write", "publish"])


async def test_a_pending_publish_says_when_to_check(publish_env):
    out = await server.publish_post(post_id="p-1")
    assert out["pending"] is True
    assert out["checkAfterSeconds"] >= 180  # an Instagram video is processed for minutes
    assert "Do not call publish_post again" in out["nextStep"]


async def test_a_batch_names_the_longest_wait_and_each_pending_post(publish_env):
    out = await server.publish_post(post_ids=["p-1", "p-2"])
    assert out["pending"] is True
    pending = [p for p in out["posts"] if p.get("status") == "pending"]
    assert [p["postId"] for p in pending] == ["p-1"]
    assert out["checkAfterSeconds"] == pending[0]["checkAfterSeconds"]
    assert "do not poll" in out["nextStep"]


async def test_get_post_on_a_post_still_publishing_carries_the_hint(monkeypatch):
    started = (datetime.now(timezone.utc) - timedelta(seconds=60)).isoformat()
    post = {"id": "p-1", "status": "scheduled", "platform": "youtube", "scheduledFor": started, "mediaUrls": [VIDEO], "platformStatus": {}}
    monkeypatch.setattr(nextjs_client, "read_post", lambda *_a, **_k: {"post": copy.deepcopy(post)})
    monkeypatch.setattr(server, "_signed_posts", lambda posts: posts)
    context.set_user_context("u1", ["read"])
    out = await server._read_post_in("p-1", WID)
    assert out["publishing"] is True
    assert 200 <= out["checkAfterSeconds"] <= 240
    assert "get_post" in out["nextStep"]
    # #3258: the status itself says it is going out, not plain `scheduled`.
    assert out["status"] == "publishing"
    assert out["publishingStartedAt"] == started
    assert "not stuck" in out["nextStep"] and "do not report" in out["nextStep"]

    monkeypatch.setattr(nextjs_client, "read_post", lambda *_a, **_k: {"post": {**post, "status": "draft"}})
    out = await server._read_post_in("p-1", WID)
    assert "publishing" not in out and "checkAfterSeconds" not in out
    assert out["status"] == "draft"


async def test_a_pending_publish_says_not_to_report_it_stuck(publish_env):
    out = await server.publish_post(post_id="p-1")
    assert "not stuck" in out["nextStep"] and "do not report" in out["nextStep"]
    batch = await server.publish_post(post_ids=["p-1", "p-2"])
    assert "not stuck" in batch["nextStep"]


async def test_list_posts_shows_a_row_still_going_out_as_publishing(monkeypatch):
    """The Threads carousel of #3258: 8 images, 33 s into its publish."""
    started = (datetime.now(timezone.utc) - timedelta(seconds=33)).isoformat()
    rows = [
        {"id": "p-1", "status": "scheduled", "platform": "threads", "scheduledFor": started, "mediaUrls": [IMAGE] * 8},
        {"id": "p-2", "status": "scheduled", "platform": "x", "scheduledFor": "2099-01-01T09:00:00+00:00", "mediaUrls": []},
    ]

    async def stamp(payload, _wid, **_k):
        return payload

    monkeypatch.setattr(nextjs_client, "list_posts", lambda *_a, **_k: {"posts": copy.deepcopy(rows)})
    monkeypatch.setattr(server, "_signed_posts", lambda posts: posts)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    context.set_user_context("u1", ["read"])
    out = await server._list_posts_via_next(WID)
    going, later = out["posts"]
    assert going["status"] == "publishing" and going["publishingStartedAt"] == started
    # 60 s + 5 s per extra image, less the 33 s gone (#3490: items are polled, not slept on).
    assert going["checkAfterSeconds"] == pytest.approx(62, abs=2)
    assert "nextStep" not in going
    assert later["status"] == "scheduled" and "publishing" not in later
    assert "not stuck" in out["nextStep"] and str(going["checkAfterSeconds"]) in out["nextStep"]
