"""update_post(updates=[...]): several posts, each changed its own way, in one call.

Agents rewriting every caption or moving every post to a
new time sent one update_post call per post; `post_ids` cannot carry
text, time or account, which are each post's own.
"""

from __future__ import annotations

from mcp import MCPError

from app.mcp import server


def _record(monkeypatch, fail: dict[str, dict] | None = None, scope_miss: set[str] = frozenset()):
    calls: list[tuple[str, dict]] = []

    async def one(post_id, **kwargs):
        calls.append((post_id, kwargs))
        if post_id in scope_miss:
            raise MCPError(code=-32002, message="Missing required scope 'publish'.")
        if fail and post_id in fail:
            return {**fail[post_id], "postId": post_id, "activeWorkspace": {"id": "ws1"}}
        return {
            "success": True, "postId": post_id, "status": "scheduled", "text": "the whole post",
            "scheduledFor": kwargs.get("scheduled_for"), "updatedFields": sorted(k for k in kwargs if k != "workspace_id"),
            "characterCount": 12, "overLimit": False, "editUrl": f"https://antwork.io/e/{post_id}",
            "activeWorkspace": {"id": "ws1"}, "connectionsModifiedAt": 1,
        }

    async def resolve(_wid=None):
        return "ws1"

    async def stamp(payload, wid, **_):
        return {**payload, "activeWorkspace": {"id": wid}}

    monkeypatch.setattr(server, "_update_one", one)
    # No stored posts: `_batch_plan` keeps the order given and hands nothing on.
    monkeypatch.setattr(server, "get_post_by_id", lambda *_: None)
    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    return calls


async def test_each_entry_is_its_own_one_post_update(monkeypatch):
    calls = _record(monkeypatch, fail={"p2": {"error": "daily_post_cap", "message": "Cap reached.", "status": "x"}})
    out = await server.update_post_tool(updates=[
        {"post_id": "p1", "text": "new copy one"},
        {"postId": "p2", "scheduledFor": "2026-11-12T08:00:00Z"},
        {"id": "p3", "text": "new copy three", "hashtags": "a b", "scheduled_for": "2026-11-13T08:00:00Z"},
    ])
    assert calls == [
        ("p1", {"workspace_id": None, "text": "new copy one"}),
        ("p2", {"workspace_id": None, "scheduled_for": "2026-11-12T08:00:00Z"}),
        ("p3", {"workspace_id": None, "text": "new copy three", "hashtags": "a b", "scheduled_for": "2026-11-13T08:00:00Z"}),
    ]
    assert (out["updatedCount"], out["failedCount"]) == (2, 1)
    # A refusal answers that post alone, with its own code, and no workspace stamp on the row.
    assert out["posts"][1] == {"postId": "p2", "error": "daily_post_cap", "message": "Cap reached.", "status": "failed"}
    # An updated row is a summary, not the whole post again.
    assert out["posts"][0] == {
        "postId": "p1", "status": "updated", "postStatus": "scheduled", "updatedFields": ["text"],
        "scheduledFor": None, "editUrl": "https://antwork.io/e/p1", "characterCount": 12, "overLimit": False,
    }
    assert out["activeWorkspace"] == {"id": "ws1"}


async def test_a_bad_entry_fails_alone(monkeypatch):
    calls = _record(monkeypatch)
    out = await server.update_post_tool(updates=[
        "p1",
        {"text": "no id"},
        {"post_id": "p2", "repeat": {"every": 1, "unit": "week"}},
        {"post_id": "p3"},
        {"post_id": "p4", "text": "ok"},
        {"post_id": "p4", "scheduled_for": "2026-11-12T08:00:00Z"},
    ])
    codes = [(r["postId"], r["status"], r.get("error")) for r in out["posts"]]
    assert codes == [
        (None, "failed", "invalid_arguments"),
        (None, "failed", "invalid_arguments"),
        ("p2", "failed", "invalid_arguments"),
        ("p3", "failed", "invalid_arguments"),
        ("p4", "updated", None),
        ("p4", "failed", "duplicate_post_id"),
    ]
    assert "repeat" in out["posts"][2]["message"]
    assert [c[0] for c in calls] == ["p4"]


async def test_a_missing_scope_fails_that_post_and_the_rest_go_on(monkeypatch):
    calls = _record(monkeypatch, scope_miss={"p1"})
    out = await server.update_post_tool(updates=[{"post_id": "p1", "status": "scheduled"}, {"post_id": "p2", "text": "x"}])
    assert out["posts"][0]["error"] == "missing_scope"
    assert out["posts"][1]["status"] == "updated"
    assert [c[0] for c in calls] == ["p1", "p2"]


async def test_updates_beside_other_targets_or_fields_is_refused(monkeypatch):
    calls = _record(monkeypatch)
    out = await server.update_post_tool(updates=[{"post_id": "p1", "text": "x"}], post_ids=["p2"], status="draft")
    assert out["error"] == "invalid_arguments"
    assert "post_ids, status" in out["message"]
    out = await server.update_post_tool(updates=[{"post_id": "p1", "text": "x"}], post_id="p1")
    assert out["error"] == "invalid_arguments"
    assert calls == []


async def test_the_bound_and_an_empty_list(monkeypatch):
    calls = _record(monkeypatch)
    assert (await server.update_post_tool(updates=[]))["error"] == "invalid_arguments"
    many = [{"post_id": f"p{i}", "text": "x"} for i in range(51)]
    assert (await server.update_post_tool(updates=many))["error"] == "too_many_posts"
    assert calls == []


async def test_post_ids_bulk_also_survives_a_missing_scope(monkeypatch):
    _record(monkeypatch, scope_miss={"p1"})
    out = await server.update_post_tool(post_ids=["p1", "p2"], status="scheduled")
    assert [r["status"] for r in out["posts"]] == ["failed", "updated"]
    assert out["posts"][0]["error"] == "missing_scope"


async def test_one_time_on_several_posts_names_schedule_post(monkeypatch):
    calls = _record(monkeypatch)
    out = await server.update_post_tool(post_ids=["p1", "p2"], scheduled_for="2026-11-12T08:00:00Z")
    assert out["error"] == "invalid_arguments"
    assert "schedule_post(post_ids=" in out["message"]
    assert "updates=" in out["message"]
    assert calls == []
