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
