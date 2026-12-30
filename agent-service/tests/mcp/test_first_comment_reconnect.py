"""A first comment the network would refuse until the account is reconnected (#3371).

The Next.js routes decide it (`firstCommentCheck`, `first-comment-plan.ts`);
the agent passes `firstCommentNote` and `reconnectUrl` through on every
result that carries a post: a draft, an edit, a schedule.
"""

from __future__ import annotations

from app.mcp import context, server

NOTE = {
    "firstCommentNote": "firstComment was saved, but Instagram will refuse it on this account.",
    "reconnectUrl": "https://antwork.io/connect/instagram?reauthenticate=true&accountId=a1",
}


def test_draft_edit_and_posts_rows_keep_the_link():
    for keys in (server._DRAFT_ROW_KEYS, server._UPDATE_NOTICE_KEYS, server._POSTS_ROW_KEYS):
        assert "firstCommentNote" in keys and "reconnectUrl" in keys


async def test_each_scheduled_entry_of_a_batch_carries_the_note(monkeypatch):
    async def resolve(_wid=None):
        return "ws1"

    async def targets(_wid, ids, _campaign):
        return [{"id": i, "platform": "instagram", "status": "draft"} for i in ids], []

    async def queue(_wid, post_id, _when, _settings):
        answer = {"scheduledFor": "2026-11-26T10:00:00Z"}
        return {**answer, **NOTE} if post_id == "p1" else answer

    async def stamp(payload, wid, **_):
        return payload

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_resolve_campaign_targets", targets)
    monkeypatch.setattr(server, "_queue_schedule", queue)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    context.set_user_context("u1", ["read", "write", "publish"])
    out = await server.schedule_post(scheduled_for="2026-11-26T10:00:00Z", post_ids=["p1", "p2"])
    first, second = out["posts"]
    assert first["status"] == "scheduled"
    assert first["firstCommentNote"] == NOTE["firstCommentNote"]
    assert first["reconnectUrl"] == NOTE["reconnectUrl"]
    assert "firstCommentNote" not in second and "reconnectUrl" not in second


#: An account Antwork cannot comment for yet (#493): the note alone, no link.
UNAVAILABLE = {"firstCommentNote": "firstComment was saved, but it will not be posted: ..."}


async def _no_stamp(payload, _wid, **_):
    return payload


async def _no_offer(response, _wid, _ids):
    return response


def _yt(post_id: str) -> dict:
    return {"id": post_id, "platform": "youtube", "status": "draft"}


def test_a_schedules_row_keeps_the_note():
    assert {"firstCommentNote", "upgradeUrl", "reconnectUrl"} <= set(server._SCHEDULE_ROW_KEYS)


async def test_a_single_publish_carries_the_note(monkeypatch):
    async def queue(_wid, _post_id, _settings):
        return {"success": True, **UNAVAILABLE}

    async def wait(_post_id, _platforms, timeout_seconds=0):
        return {"complete": True, "platformStatus": {"youtube": {"status": "success", "publishedUrl": "https://youtu.be/v1"}}}

    monkeypatch.setattr(server, "_queue_publish", queue)
    monkeypatch.setattr(server, "_wait_for_publish_completion", wait)
    monkeypatch.setattr(server, "_with_first_publish_offers", _no_offer)
    monkeypatch.setattr(server, "_stamp_connections", _no_stamp)
    out = await server._publish_single(_yt("p1"), "ws1")
    assert out["firstCommentNote"] == UNAVAILABLE["firstCommentNote"]
    assert "reconnectUrl" not in out and "upgradeUrl" not in out


async def test_each_published_entry_of_a_batch_carries_the_note(monkeypatch):
    async def resolve(_wid=None):
        return "ws1"

    async def targets(_wid, ids, _campaign):
        return [_yt(i) for i in ids], []

    async def queue(_wid, post_id, _settings):
        return {"success": True, **UNAVAILABLE} if post_id == "p1" else {"success": True}

    async def wait(live):
        return {pid: {"youtube": {"status": "success", "publishedUrl": f"https://youtu.be/{pid}"}} for pid in live}

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_resolve_campaign_targets", targets)
    monkeypatch.setattr(server, "_queue_publish", queue)
    monkeypatch.setattr(server, "_wait_for_campaign_completion", wait)
    monkeypatch.setattr(server, "_with_first_publish_offers", _no_offer)
    monkeypatch.setattr(server, "_stamp_connections", _no_stamp)
    context.set_user_context("u1", ["read", "write", "publish"])
    out = await server.publish_post(post_ids=["p1", "p2"])
    first, second = out["posts"]
    assert first["firstCommentNote"] == UNAVAILABLE["firstCommentNote"]
    assert "firstCommentNote" not in second
