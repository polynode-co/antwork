"""A YouTube playlist or captions the upload will go out without (#3460).

The Next.js routes decide it (`youtubeExtrasCheck`, `extras-notice.ts`): the
account's token does not carry `youtube.force-ssl`. The agent passes
`youtubeExtrasNote` and `youtubeExtrasSkipped` through on every result that
carries a post: a draft, an edit, a schedule and a publish. Nothing is refused.
"""

from __future__ import annotations

from app.mcp import context, server

NOTE = {
    "youtubeExtrasNote": "YouTube will publish this video without its playlist: ...",
    "youtubeExtrasSkipped": ["playlist"],
}


def _post(post_id: str) -> dict:
    return {"id": post_id, "platform": "youtube", "status": "draft"}


async def _no_stamp(payload, wid, **_):
    return payload


def test_draft_edit_posts_and_schedules_rows_keep_it():
    for keys in (server._DRAFT_ROW_KEYS, server._UPDATE_NOTICE_KEYS, server._POSTS_ROW_KEYS, server._SCHEDULE_ROW_KEYS):
        assert "youtubeExtrasNote" in keys and "youtubeExtrasSkipped" in keys


async def test_each_scheduled_entry_of_a_batch_carries_it(monkeypatch):
    async def resolve(_wid=None):
        return "ws1"

    async def targets(_wid, ids, _campaign):
        return [_post(i) for i in ids], []

    async def queue(_wid, post_id, _when, _settings):
        answer = {"scheduledFor": "2026-11-26T10:00:00Z"}
        return {**answer, **NOTE} if post_id == "p1" else answer

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_resolve_campaign_targets", targets)
    monkeypatch.setattr(server, "_queue_schedule", queue)
    monkeypatch.setattr(server, "_stamp_connections", _no_stamp)
    context.set_user_context("u1", ["read", "write", "publish"])
    out = await server.schedule_post(scheduled_for="2026-11-26T10:00:00Z", post_ids=["p1", "p2"])
    first, second = out["posts"]
    assert first["status"] == "scheduled"
    assert first["youtubeExtrasNote"] == NOTE["youtubeExtrasNote"]
    assert first["youtubeExtrasSkipped"] == ["playlist"]
    assert "youtubeExtrasNote" not in second


async def test_a_single_publish_carries_it(monkeypatch):
    async def queue(_wid, _post_id, _settings):
        return {"success": True, **NOTE}

    async def wait(_post_id, _platforms, timeout_seconds=0):
        return {"complete": True, "platformStatus": {"youtube": {"status": "success", "publishedUrl": "https://youtu.be/v1"}}}

    async def offer(response, _wid, _ids):
        return response

    monkeypatch.setattr(server, "_queue_publish", queue)
    monkeypatch.setattr(server, "_wait_for_publish_completion", wait)
    monkeypatch.setattr(server, "_with_first_publish_offers", offer)
    monkeypatch.setattr(server, "_stamp_connections", _no_stamp)
    out = await server._publish_single(_post("p1"), "ws1")
    assert out["url"] == "https://youtu.be/v1"
    assert out["youtubeExtrasNote"] == NOTE["youtubeExtrasNote"]
    assert out["youtubeExtrasSkipped"] == ["playlist"]


async def test_each_published_entry_of_a_batch_carries_it(monkeypatch):
    async def resolve(_wid=None):
        return "ws1"

    async def targets(_wid, ids, _campaign):
        return [_post(i) for i in ids], []

    async def queue(_wid, post_id, _settings):
        return {"success": True, **NOTE} if post_id == "p1" else {"success": True}

    async def wait(live):
        return {pid: {"youtube": {"status": "success", "publishedUrl": f"https://youtu.be/{pid}"}} for pid in live}

    async def offer(response, _wid, _ids):
        return response

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_resolve_campaign_targets", targets)
    monkeypatch.setattr(server, "_queue_publish", queue)
    monkeypatch.setattr(server, "_wait_for_campaign_completion", wait)
    monkeypatch.setattr(server, "_with_first_publish_offers", offer)
    monkeypatch.setattr(server, "_stamp_connections", _no_stamp)
    context.set_user_context("u1", ["read", "write", "publish"])
    out = await server.publish_post(post_ids=["p1", "p2"])
    first, second = out["posts"]
    assert first["status"] == "success"
    assert first["youtubeExtrasNote"] == NOTE["youtubeExtrasNote"]
    assert "youtubeExtrasNote" not in second
