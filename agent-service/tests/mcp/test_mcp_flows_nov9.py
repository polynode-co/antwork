"""MCP flows from a read of prd intents (2026-11-09).

- get_post on a deleted post answers a tombstone, not "Post not found."
- get_post on a TikTok draft carries `settingsRequired.tiktokChoices`.
- create_post takes media with no caption.
- schedule_post(next_slot) on an account with no slots names its fallback.
"""

from __future__ import annotations

from app.mcp import context, nextjs_client, server


def _wire_read(monkeypatch, answer):
    async def resolve(_wid=None):
        return "ws1"

    async def stamp(payload, wid, **_):
        return {**payload, "activeWorkspace": {"id": wid}}

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_signed_posts", lambda posts: posts)
    monkeypatch.setattr(nextjs_client, "read_post", lambda *_a, **_k: answer)


async def test_a_deleted_post_answers_its_tombstone(monkeypatch):
    tomb = {
        "id": "p1", "status": "deleted", "deletedAt": "2026-11-08T10:00:00+00:00",
        "platform": "youtube", "platformDeletion": {"youtube": "queued"}, "message": "Deleted from Antwork.",
    }
    _wire_read(monkeypatch, {"deleted": tomb})
    out = await server.get_post(post_id="p1")
    assert "error" not in out
    assert out["status"] == "deleted" and out["platformDeletion"] == {"youtube": "queued"}


def test_a_missing_post_says_deleted_or_never_existed():
    assert "Deleted or never existed" in server._NOT_FOUND["hint"]


def test_a_missing_post_points_a_network_id_at_get_post_with_account_id():
    # #3388: since #3367 get_post(account_id=, post_id=<network id>) reads its
    # comments, so the hint must not call that id unusable.
    hint = server._NOT_FOUND["hint"]
    assert "account_id" in hint and "fetch_platform_posts" in hint
    assert "is not one. list_posts finds the post" not in hint


async def test_a_tiktok_draft_carries_the_choices_to_ask(monkeypatch):
    choices = {"privacyLevel": {"default": None, "options": [{"value": "SELF_ONLY"}]}}
    post = {"id": "p1", "platform": "tiktok", "status": "draft", "text": "hi", "accountId": "a1"}
    _wire_read(monkeypatch, {"post": post, "metricCells": None, "settingsRequired": {"tiktokChoices": choices, "nextStep": "ask"}})
    out = await server.get_post(post_id="p1")
    assert out["settingsRequired"]["tiktokChoices"] == choices


async def test_create_post_takes_media_without_a_caption(monkeypatch):
    seen: list[list[dict]] = []

    async def resolve(_wid=None):
        return "ws1"

    async def library(_wid, urls):
        return urls

    async def drafts(_wid, specs, **_k):
        seen.append(specs)
        return {"error": "stop_here"}

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_library_media_urls", library)
    monkeypatch.setattr(server, "_draft_posts_via_next", drafts)
    out = await server.create_post(account_id="a1", media_urls=["https://x.test/i.jpg"])
    assert out == {"error": "stop_here"}
    assert seen[0][0]["text"] == ""
    refused = await server.create_post(account_id="a1")
    assert refused["error"] == "text_required" and "media_urls" in refused["message"]


async def test_next_slot_fallback_reaches_each_batch_entry(monkeypatch):
    fallback = {"source": "soonest_free_time", "message": "no slots: soonest"}

    async def resolve(_wid=None):
        return "ws1"

    async def targets(_wid, ids, _campaign):
        return [{"id": i, "platform": "x", "status": "draft"} for i in ids], []

    async def queue(_wid, post_id, _when, _settings):
        return {"scheduledFor": "2026-11-09T12:31:00Z", "slot": {"time": "12:31"}, "slotFallback": fallback}

    async def stamp(payload, wid, **_):
        return payload

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_resolve_campaign_targets", targets)
    monkeypatch.setattr(server, "_queue_schedule", queue)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    context.set_user_context("u1", ["read", "write", "publish"])
    out = await server.schedule_post(scheduled_for="next_slot", post_ids=["p1", "p2"])
    assert [p["slotFallback"] for p in out["posts"]] == [fallback, fallback]


async def test_a_tiktok_post_without_video_stats_says_reconnect(monkeypatch):
    # #2702: a token from before video.list reads every cell as
    # requires_elevated_scope; get_post carries the reason and the fix.
    cell = {"value": None, "state": "unsupported", "reason": "requires_elevated_scope"}
    post = {"id": "p1", "platform": "tiktok", "status": "published", "text": "hi", "accountId": "a1"}
    access = {"reason": "tiktok_video_stats_not_granted", "fields": ["likes"], "message": "Reconnect TikTok.", "nextStep": "ask"}
    _wire_read(monkeypatch, {
        "post": post,
        "metricCells": {"metrics": {"likes": cell}, "fetchedAt": "2026-11-10T06:00:00Z"},
        "metricsAccess": access,
    })
    out = await server.get_post(post_id="p1")
    assert out["metricsAccess"] == access
    assert out["metricCells"]["likes"] == cell
