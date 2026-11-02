"""update_post(post_ids=...): the same change on many posts in one call.

2026-11-01: a Claude Code session unscheduled migrated posts with one update_post call each.
"""

from __future__ import annotations

from app.mcp import server


def _record(monkeypatch, fail: set[str] = frozenset()):
    calls: list[tuple[str, dict]] = []

    async def one(post_id, **kwargs):
        calls.append((post_id, kwargs))
        if post_id in fail:
            return {"error": "post_already_published", "message": "Published.", "postId": post_id}
        return {"success": True, "postId": post_id, "editUrl": f"https://antwork.io/e/{post_id}"}

    monkeypatch.setattr(server, "_update_one", one)
    return calls


async def test_unschedules_every_post_and_reports_each(monkeypatch):
    calls = _record(monkeypatch, fail={"p2"})
    out = await server.update_post_tool(post_ids=["p1", "p2", "p3"], status="draft")
    assert [c[0] for c in calls] == ["p1", "p2", "p3"]
    assert all(c[1]["status"] == "draft" for c in calls)
    assert out["updatedCount"] == 2 and out["failedCount"] == 1
    assert out["posts"][1] == {"postId": "p2", "status": "failed", "error": "post_already_published", "message": "Published."}
    assert out["posts"][0] == {"postId": "p1", "status": "updated", "editUrl": "https://antwork.io/e/p1"}


async def test_each_posts_own_fields_are_refused_on_several(monkeypatch):
    calls = _record(monkeypatch)
    out = await server.update_post_tool(post_ids=["p1", "p2"], text="same", scheduled_for="2026-11-05T10:00:00Z")
    assert out["error"] == "invalid_arguments"
    assert "text, scheduled_for" in out["message"]
    assert calls == []


async def test_nothing_to_change_and_the_bound(monkeypatch):
    calls = _record(monkeypatch)
    assert (await server.update_post_tool(post_ids=["p1", "p2"]))["error"] == "invalid_arguments"
    many = [f"p{i}" for i in range(51)]
    assert (await server.update_post_tool(post_ids=many, status="draft"))["error"] == "too_many_posts"
    assert calls == []


async def test_one_id_is_the_single_post_path(monkeypatch):
    calls = _record(monkeypatch)
    out = await server.update_post_tool(post_ids=["p1"], text="new copy")
    assert out == {"success": True, "postId": "p1", "editUrl": "https://antwork.io/e/p1"}
    assert calls[0][1]["text"] == "new copy"
    assert (await server.update_post_tool())["error"] == "invalid_arguments"
