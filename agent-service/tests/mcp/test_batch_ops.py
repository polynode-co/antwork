"""Batch shapes of schedule_post, delete_post, delete_media and attach_media, and list_posts paging.

Agents made several schedule_post calls in one conversation, each post at its own time; delete_post and delete_media ran one
item a call (clearing old drafts, emptying the media library);
attach_media one post a call (swapping a video on scheduled posts). Every entry
runs the one-item path and answers alone; one that fails does not stop the rest.
"""

from __future__ import annotations

import copy

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws1"
POSTS = {
    "p1": {"id": "p1", "workspaceId": WID, "platform": "threads", "status": "draft"},
    "p2": {"id": "p2", "workspaceId": WID, "platform": "threads", "status": "draft"},
    "p3": {"id": "p3", "workspaceId": WID, "platform": "tiktok", "status": "draft"},
    "held": {"id": "held", "workspaceId": WID, "platform": "linkedin", "status": "draft"},
}


def _async(value):
    async def inner(*_a, **_k):
        return value

    return inner


@pytest.fixture
def env(monkeypatch):
    calls: list[tuple] = []

    async def stamp(payload, wid, **_k):
        return {**payload, "activeWorkspace": {"id": wid}}

    monkeypatch.setattr(server, "get_post_by_id", lambda pid, *_: copy.deepcopy(POSTS.get(pid)))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "get_user_workspaces", _async([{"id": WID, "name": "Mine"}]))
    monkeypatch.setattr(server, "get_posts_replacing", lambda *_a: [])
    context.set_user_context("u1", ["read", "write", "publish", "media"])
    return calls


# --- schedule_post(schedules=[...]) ------------------------------------------


@pytest.fixture
def scheduled(env, monkeypatch):
    def route(_wid, post_id, when, *, actor_id, **extra):
        env.append((post_id, when, extra))
        if post_id == "p2":
            raise nextjs_client.InternalRefusal({"error": "daily_post_cap", "message": "Cap reached.", "postId": post_id})
        if post_id == "held":
            return {"success": True, "pendingApproval": True, "status": "pending_approval", "postId": post_id}
        return {"success": True, "postId": post_id, "scheduledFor": when, "platform": POSTS[post_id]["platform"]}

    monkeypatch.setattr(nextjs_client, "schedule_post", route)
    return env


async def test_each_schedule_entry_is_a_one_post_schedule_in_order(scheduled):
    out = await server.schedule_post(schedules=[
        {"post_id": "p1", "scheduled_for": "2026-11-12T08:00:00Z"},
        {"postId": "p2", "scheduledFor": "2026-11-12T12:00:00Z"},
        {"post_id": "p3", "scheduled_for": "2026-11-13T08:00:00Z", "tiktok_settings": {"privacyLevel": "SELF_ONLY"}},
        {"post_id": "held", "scheduled_for": "next_slot"},
    ])
    assert scheduled == [
        ("p1", "2026-11-12T08:00:00Z", {}),
        ("p2", "2026-11-12T12:00:00Z", {}),
        ("p3", "2026-11-13T08:00:00Z", {"tiktok_settings": {"privacyLevel": "SELF_ONLY"}}),
        ("held", "next_slot", {}),
    ]
    assert (out["scheduledCount"], out["failedCount"], out["pendingApprovalCount"]) == (2, 1, 1)
    row = out["posts"][0]
    assert row.pop("editUrl").endswith("/compose?postId=p1")
    assert row == {"postId": "p1", "status": "scheduled", "platform": "threads", "scheduledFor": "2026-11-12T08:00:00Z"}
    # A refusal is that entry's own, with its code and no workspace stamp.
    assert out["posts"][1] == {"postId": "p2", "error": "daily_post_cap", "message": "Cap reached.", "status": "failed"}
    assert out["posts"][3]["status"] == "pending_approval"
    assert out["activeWorkspace"] == {"id": WID}


async def test_a_bad_schedule_entry_fails_alone(scheduled):
    out = await server.schedule_post(schedules=[
        "p1",
        {"scheduled_for": "2026-11-12T08:00:00Z"},
        {"post_id": "p1"},
        {"post_id": "p1", "scheduled_for": "2026-11-12T08:00:00Z", "text": "no"},
        {"post_id": "nope", "scheduled_for": "2026-11-12T08:00:00Z"},
        {"post_id": "p1", "scheduled_for": "2026-11-12T08:00:00Z"},
        {"post_id": "p1", "scheduled_for": "2026-11-13T08:00:00Z"},
    ])
    rows = [(r["postId"], r["status"], r.get("error")) for r in out["posts"]]
    assert rows[:4] == [
        (None, "failed", "invalid_arguments"),
        (None, "failed", "invalid_arguments"),
        ("p1", "failed", "invalid_arguments"),
        ("p1", "failed", "invalid_arguments"),
    ]
    assert rows[4][:2] == ("nope", "failed")
    assert rows[5:] == [("p1", "scheduled", None), ("p1", "failed", "duplicate_post_id")]
    assert [c[0] for c in scheduled] == ["p1"]


async def test_schedules_beside_other_arguments_and_the_bound(scheduled):
    out = await server.schedule_post(schedules=[{"post_id": "p1", "scheduled_for": "x"}], scheduled_for="2026-11-12T08:00:00Z", post_ids=["p2"])
    assert out["error"] == "invalid_arguments"
    assert out["message"].startswith("post_ids cannot go beside schedules")
    assert (await server.schedule_post(schedules=[]))["error"] == "invalid_arguments"
    many = [{"post_id": f"p{i}", "scheduled_for": "2026-11-12T08:00:00Z"} for i in range(26)]
    assert (await server.schedule_post(schedules=many))["error"] == "too_many_posts"
    assert (await server.schedule_post(post_id="p1"))["error"] == "invalid_arguments"
    assert scheduled == []


# --- update_post(updates=[...]) schedules for real --------------------------


async def test_an_updates_entry_with_status_scheduled_goes_through_the_schedule(env, monkeypatch):
    sent: list[dict] = []

    def route(_wid, post_id, *, actor_id, **fields):
        sent.append({"postId": post_id, **{k: v for k, v in fields.items() if v is not None}})
        return {"text": "x"}

    monkeypatch.setattr(nextjs_client, "update_post", route)
    out = await server.update_post_tool(updates=[{"post_id": "p1", "status": "scheduled", "scheduled_for": "2027-01-05T09:00:00Z"}])
    assert out["posts"][0]["status"] == "updated"
    assert sent == [{"postId": "p1", "status": "scheduled", "scheduledFor": "2027-01-05T09:00:00+00:00"}]


# --- delete_post(post_ids=[...]) --------------------------------------------


async def test_delete_post_ids_answers_per_post(env, monkeypatch):
    def route(_wid, post_id, **kwargs):
        env.append((post_id, kwargs["delete_from_platforms"], kwargs["preserve_analytics"]))
        if post_id == "p2":
            raise RuntimeError("boom")
        return {"softDeleted": False, "platformDeletionUnsupported": ["tiktok"] if post_id == "p3" else []}

    monkeypatch.setattr(nextjs_client, "delete_post", route)
    out = await server.delete_post_tool(post_ids=["p1", "p2", "nope", "p3", "p1"], delete_from_platforms=True)
    assert env == [("p1", True, None), ("p2", True, None), ("p3", True, None)]
    assert (out["deletedCount"], out["failedCount"]) == (2, 2)
    assert [(r["postId"], r["status"]) for r in out["posts"]] == [
        ("p1", "deleted"), ("p2", "failed"), ("nope", "failed"), ("p3", "deleted"),
    ]
    assert "TikTok" in out["posts"][3]["platformDeletionNote"]
    assert "activeWorkspace" not in out["posts"][0]
    assert out["activeWorkspace"] == {"id": WID}


async def test_delete_post_one_id_keeps_its_shape_and_the_bound(env, monkeypatch):
    monkeypatch.setattr(nextjs_client, "delete_post", lambda *_a, **_k: {"softDeleted": False})
    one = await server.delete_post_tool(post_ids=["p1"])
    assert one["success"] is True and one["postId"] == "p1"
    assert (await server.delete_post_tool())["error"] == "invalid_arguments"
    assert (await server.delete_post_tool(post_ids=[f"p{i}" for i in range(51)]))["error"] == "too_many_posts"


# --- delete_media(media_ids=[...]) ------------------------------------------


async def test_delete_media_ids_reports_media_in_use_per_item(env, monkeypatch):
    def route(_wid, *, actor_id, media_id):
        env.append(media_id)
        if media_id == "m2":
            raise nextjs_client.InternalRefusal({"error": "media_in_use", "name": "clip.mp4", "usedInPosts": ["p1"]})
        return {"success": True}

    monkeypatch.setattr(nextjs_client, "delete_media", route)
    out = await server.delete_media(media_ids=["m1", "m2", "m3"])
    assert env == ["m1", "m2", "m3"]
    assert (out["deletedCount"], out["failedCount"]) == (2, 1)
    assert out["media"][0] == {"mediaId": "m1", "status": "deleted"}
    assert out["media"][1]["error"] == "media_in_use"
    assert out["media"][1]["usedInPosts"] == ["p1"]
    assert out["media"][1]["status"] == "failed"
    one = await server.delete_media(media_id="m1")
    assert one["deletedMediaId"] == "m1"
    assert (await server.delete_media(media_ids=[f"m{i}" for i in range(51)]))["error"] == "too_many_media"


def _held_by(*posts):
    def route(_wid, *, actor_id, media_id):
        raise nextjs_client.InternalRefusal({
            "error": "media_in_use",
            "name": "clip.mp4",
            "usedInPosts": [{"id": pid, "status": status, "scheduledFor": None} for pid, status in posts],
        })

    return route


async def test_media_in_use_on_a_draft_says_to_take_it_off(env, monkeypatch):
    monkeypatch.setattr(nextjs_client, "delete_media", _held_by(("p1", "draft")))
    out = await server.delete_media(media_id="m1")
    assert out["error"] == "media_in_use"
    assert "Remove it from them first" in out["message"]
    assert "attach_media" in out["nextStep"]
    assert "publishedPostIds" not in out


async def test_media_in_use_on_a_published_post_names_what_can_be_done(env, monkeypatch):
    """A live post's media cannot be detached, so the step offered is one that can run."""
    monkeypatch.setattr(nextjs_client, "delete_media", _held_by(("pub", "published")))
    out = await server.delete_media(media_id="m1")
    assert out["error"] == "media_in_use"
    assert out["publishedPostIds"] == ["pub"]
    assert "Remove it from them first" not in out["message"]
    assert "1 published post(s)" in out["message"]
    assert "cannot be detached from a published post" in out["nextStep"]
    assert "delete_post" in out["nextStep"] and "without delete_from_platforms" in out["nextStep"]
    assert "only if the user agrees" in out["nextStep"]
    assert "attach_media" not in out["nextStep"]


async def test_media_in_use_on_published_and_draft_posts_names_both_paths(env, monkeypatch):
    monkeypatch.setattr(nextjs_client, "delete_media", _held_by(("pub", "published"), ("p1", "scheduled")))
    out = await server.delete_media(media_id="m1")
    assert out["message"] == "clip.mp4 is attached to 1 published post(s) and 1 draft or scheduled post(s)."
    assert out["publishedPostIds"] == ["pub"]
    assert "delete_post" in out["nextStep"] and "attach_media" in out["nextStep"]


async def test_attach_media_on_a_published_post_points_to_the_same_step(env, monkeypatch):
    monkeypatch.setattr(
        nextjs_client,
        "attach_media",
        lambda *_a, **_k: {"notAttached": [{"postId": "pub", "reason": "post_already_published"}]},
    )
    out = await server.attach_media(post_id="pub", media_urls=[])
    assert out["error"] == "post_already_published"
    assert out["nextStep"].startswith("Media cannot be detached from a published post.")
    assert "without delete_from_platforms" in out["nextStep"]


# --- attach_media(updates=[...]) --------------------------------------------


async def test_attach_media_updates_sets_each_posts_exact_list(env, monkeypatch):
    def route(_wid, post_ids, urls, *, mode, actor_id):
        env.append((post_ids, urls, mode))
        if post_ids == ["p2"]:
            return {"notAttached": [{"postId": "p2", "reason": "post_already_published"}]}
        return {"publishBlockers": {"p3": {"error": "media_required"}} if post_ids == ["p3"] else {}}

    async def library(_wid, ids, _urls):
        return [f"https://storage/{i}" for i in ids if i != "gone"], [i for i in ids if i == "gone"]

    monkeypatch.setattr(nextjs_client, "attach_media", route)
    monkeypatch.setattr(server, "_resolve_library_items", library)
    out = await server.attach_media(updates=[
        {"post_id": "p1", "media_urls": ["https://storage/a", "https://storage/b"]},
        {"post_id": "p2", "media_urls": ["https://storage/c"]},
        {"post_id": "p3", "media_ids": []},
        {"post_id": "held", "media_ids": ["v1", "gone"]},
        {"post_id": "p1", "media_urls": []},
        {"post_id": "x", "media_urls": ["u"], "media_ids": ["v"]},
    ])
    assert env == [
        (["p1"], ["https://storage/a", "https://storage/b"], "replace"),
        (["p2"], ["https://storage/c"], "replace"),
        (["p3"], [], "replace"),
    ]
    rows = [(r["postId"], r["status"], r.get("error")) for r in out["posts"]]
    assert rows == [
        ("p1", "attached", None),
        ("p2", "failed", "post_already_published"),
        ("p3", "attached", None),
        ("held", "failed", "media_not_found"),
        ("p1", "failed", "duplicate_post_id"),
        ("x", "failed", "invalid_arguments"),
    ]
    assert out["posts"][0]["mediaCount"] == 2
    assert out["posts"][2]["publishBlocker"] == {"error": "media_required"}
    assert out["posts"][3]["notFound"] == ["gone"]
    assert (out["updatedCount"], out["failedCount"]) == (2, 4)


async def test_attach_media_updates_refuses_mixed_arguments_and_the_bound(env, monkeypatch):
    monkeypatch.setattr(nextjs_client, "attach_media", lambda *_a, **_k: pytest.fail("no call"))
    out = await server.attach_media(post_id="p1", updates=[{"post_id": "p1", "media_urls": []}])
    assert out["error"] == "invalid_arguments"
    many = [{"post_id": f"p{i}", "media_urls": []} for i in range(26)]
    assert (await server.attach_media(updates=many))["error"] == "too_many_posts"
    assert (await server.attach_media(post_id="p1"))["error"] == "invalid_arguments"


# --- list_posts(cursor=) ----------------------------------------------------


async def test_list_posts_sends_the_cursor_and_relays_the_page(env, monkeypatch):
    sent: list[dict] = []

    def route(_wid, *, actor_id, **body):
        sent.append(body)
        return {"posts": [], "totalCount": 0, "hasMore": True, "nextCursor": "c2"}

    monkeypatch.setattr(nextjs_client, "list_posts", route)
    out = await server.list_posts(status="scheduled", cursor="c1")
    assert sent == [{"limit": 50, "status": "scheduled", "cursor": "c1"}]
    assert (out["hasMore"], out["nextCursor"]) == (True, "c2")


async def test_list_posts_relays_an_invalid_cursor_and_refuses_one_on_a_single_page_view(env, monkeypatch):
    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal({"error": "invalid_cursor", "message": "not one list_posts returned"})

    monkeypatch.setattr(nextjs_client, "list_posts", refuse)
    assert (await server.list_posts(cursor="bad"))["error"] == "invalid_cursor"
    out = await server.list_posts(cursor="c1", group_by_day=True)
    assert out["error"] == "invalid_arguments"
    assert "group_by_day" in out["message"]


async def test_a_shared_time_and_tiktok_answer_fill_the_entries_without_their_own(scheduled):
    # #2934: a batch of TikTok videos sent one time and one tiktok_settings
    # beside the entries, and was refused.
    out = await server.schedule_post(
        schedules=[
            {"post_id": "p1"},
            {"post_id": "p3"},
            {"post_id": "held", "scheduled_for": "2026-11-14T08:00:00Z"},
        ],
        scheduled_for="next_slot",
        tiktok_settings={"useLast": True},
    )
    assert out["scheduledCount"] == 2
    assert scheduled == [
        # Not on Threads or LinkedIn, which refuse TikTok settings.
        ("p1", "next_slot", {}),
        ("p3", "next_slot", {"tiktok_settings": {"useLast": True}}),
        ("held", "2026-11-14T08:00:00Z", {}),
    ]


async def test_shared_tiktok_settings_keyed_by_post_go_to_their_post(scheduled):
    await server.schedule_post(
        schedules=[{"post_id": "p3", "scheduled_for": "2026-11-13T08:00:00Z"}],
        tiktok_settings={"p3": {"privacyLevel": "SELF_ONLY"}, "other": {"privacyLevel": "PUBLIC"}},
    )
    assert scheduled == [("p3", "2026-11-13T08:00:00Z", {"tiktok_settings": {"privacyLevel": "SELF_ONLY"}})]
