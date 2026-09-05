"""Campaign tools — one action across several accounts.

A campaign is N independent post documents sharing a `campaignId`. These tests
pin the three things that make the batch worth having, and the one thing it
must never become.

**It must never become one body on many accounts.** `create_campaign` takes a
variant per account, each with its own copy. The shape is the guard, so the
test that matters most is that the copy reaching Firestore differs per account.

**A target fails alone.** One over-limit variant, one disconnected account, one
bad post ID — none of them may cancel the rest.

**The publish waits once, not N times.** `publish_post` polls one document for
its own timeout; four of those in a row can exceed a host's tool timeout.
`publish_campaign` dispatches together and polls the whole set in one loop, so
the wait is a single publish's wait.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.mcp import server

WID = "ws-1"


@pytest.fixture(autouse=True)
def _publish_scope():
    """The dispatch tools require the `publish` scope, which a bare test context
    does not carry."""
    from app.mcp import context

    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


def _tool(name: str):
    """The registered Tool, for the metadata the decorator attached."""
    return next(t for t in server.mcp._tool_manager.list_tools() if t.name == name)

ACCOUNTS = {
    "acc-li": {
        "id": "acc-li",
        "workspaceId": WID,
        "platform": "linkedin",
        "accountName": "Iker on LinkedIn",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
    "acc-x": {
        "id": "acc-x",
        "workspaceId": WID,
        "platform": "x",
        "accountName": "@antwork",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
    "acc-th": {
        "id": "acc-th",
        "workspaceId": WID,
        "platform": "threads",
        "accountName": "@antwork.io",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
}


@pytest.fixture
def drafts():
    """Capture every draft written, keyed in creation order."""
    written: list[dict] = []

    def _create_draft_post(**kwargs):
        written.append(kwargs)
        return f"post-{len(written)}"

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", side_effect=_create_draft_post),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async"),
    ):
        yield written


async def _create(variants, **kwargs):
    return await server.create_campaign(variants=variants, **kwargs)


class TestCreateCampaign:
    def test_writes_one_independent_post_per_account(self, drafts):
        result = asyncio.run(
            _create([
                {"account_id": "acc-li", "text": "The long version, for LinkedIn."},
                {"account_id": "acc-x", "text": "The punchy version."},
                {"account_id": "acc-th", "text": "The casual one."},
            ])
        )

        assert result["success"] is True
        assert len(drafts) == 3
        assert [d["account_id"] for d in drafts] == ["acc-li", "acc-x", "acc-th"]
        assert [d["platform"] for d in drafts] == ["linkedin", "x", "threads"]

        # One campaign, shared by all three.
        campaign = result["campaignId"]
        assert {d["campaign_id"] for d in drafts} == {campaign}

    def test_each_account_keeps_its_own_copy(self, drafts):
        # The reason `variants` exists. If this ever collapses to one shared
        # body, the tool has become the thing it was built not to be.
        asyncio.run(
            _create([
                {"account_id": "acc-li", "text": "Long form, three paragraphs."},
                {"account_id": "acc-x", "text": "One line."},
            ])
        )
        assert [d["text"] for d in drafts] == ["Long form, three paragraphs.", "One line."]

    def test_shared_media_lands_on_every_post(self, drafts):
        # Otherwise this is an upload plus one attach_media call per account.
        asyncio.run(
            _create(
                [{"account_id": "acc-li", "text": "a"}, {"account_id": "acc-x", "text": "b"}],
                media_urls=["https://cdn/img.png"],
            )
        )
        assert all(d["media_urls"] == ["https://cdn/img.png"] for d in drafts)

    def test_reuses_an_existing_campaign_when_given_one(self, drafts):
        result = asyncio.run(
            _create([{"account_id": "acc-li", "text": "a"}], campaign_id="camp-existing")
        )
        assert result["campaignId"] == "camp-existing"
        assert drafts[0]["campaign_id"] == "camp-existing"

    def test_one_bad_account_does_not_cancel_the_others(self, drafts):
        result = asyncio.run(
            _create([
                {"account_id": "acc-li", "text": "a"},
                {"account_id": "acc-gone", "text": "b"},
                {"account_id": "acc-x", "text": "c"},
            ])
        )
        assert result["success"] is True
        assert [d["account_id"] for d in drafts] == ["acc-li", "acc-x"]
        rejected = [r for r in result["results"] if r["status"] == "rejected"]
        assert [r["accountId"] for r in rejected] == ["acc-gone"]

    def test_a_variant_without_an_account_is_rejected_not_guessed(self, drafts):
        result = asyncio.run(
            _create([{"account_id": "acc-li", "text": "a"}, {"text": "no account"}])
        )
        assert len(drafts) == 1
        assert any(r["status"] == "rejected" for r in result["results"])

    def test_refuses_an_empty_variant_list(self, drafts):
        result = asyncio.run(_create([]))
        assert "error" in result
        assert drafts == []

    def test_refuses_more_accounts_than_a_campaign_covers(self, drafts):
        many = [{"account_id": "acc-li", "text": "a"}] * (server._MAX_CAMPAIGN_POSTS + 1)
        result = asyncio.run(_create(many))
        assert result["error"] == "too_many_posts"
        assert drafts == []

    def test_renders_the_set_as_a_posts_table_not_a_card_each(self, drafts):
        # One tool is bound to one iframe for good. Campaign creation carries
        # the posts-table resource, so `posts` has to be the row shape it reads.
        assert _tool("create_campaign").meta == server._POSTS_TABLE_UI_META
        result = asyncio.run(
            _create([{"account_id": "acc-li", "text": "a"}, {"account_id": "acc-x", "text": "b"}])
        )
        assert [p["id"] for p in result["posts"]] == ["post-1", "post-2"]
        assert all("platform" in p and "campaignId" in p for p in result["posts"])

    def test_says_these_are_only_drafts(self, drafts):
        result = asyncio.run(_create([{"account_id": "acc-li", "text": "a"}]))
        assert "schedule_campaign" in result["nextStep"]
        assert "publish_campaign" in result["nextStep"]


class TestResolveTargets:
    def test_a_missing_post_is_its_own_failure_not_the_batch_s(self):
        posts = {"post-1": {"id": "post-1", "workspaceId": WID, "platform": "x"}}
        with patch.object(server, "get_post_by_id", side_effect=posts.get):
            resolved, failures = asyncio.run(
                server._resolve_campaign_targets(WID, ["post-1", "post-missing"], None)
            )
        assert [p["id"] for p in resolved] == ["post-1"]
        assert failures == [
            {"postId": "post-missing", "status": "not_found", "error": "Post not found."}
        ]

    def test_a_post_in_another_workspace_is_not_found(self):
        posts = {"post-1": {"id": "post-1", "workspaceId": "ws-other", "platform": "x"}}
        with patch.object(server, "get_post_by_id", side_effect=posts.get):
            resolved, failures = asyncio.run(
                server._resolve_campaign_targets(WID, ["post-1"], None)
            )
        assert resolved == []
        assert failures[0]["status"] == "not_found"

    def test_looks_a_campaign_up_when_no_ids_are_given(self):
        listed = [{"id": "post-1"}, {"id": "post-2"}]
        posts = {p["id"]: {**p, "workspaceId": WID, "platform": "x"} for p in listed}
        with (
            patch.object(server, "get_workspace_posts", return_value=listed),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
        ):
            resolved, failures = asyncio.run(
                server._resolve_campaign_targets(WID, None, "camp-1")
            )
        assert [p["id"] for p in resolved] == ["post-1", "post-2"]
        assert failures == []

    def test_an_empty_campaign_is_an_error_not_a_silent_no_op(self):
        with patch.object(server, "get_workspace_posts", return_value=[]):
            result = asyncio.run(server._resolve_campaign_targets(WID, None, "camp-empty"))
        assert "error" in result


class TestPublishCampaign:
    """The polling contract, which is the whole reason this tool exists."""

    def test_polls_every_post_in_one_loop(self):
        # Two posts, one pass of the loop: one read of the whole set, not two
        # sequential timeouts.
        reads: list[list[str]] = []

        posts = {
            "post-1": {"id": "post-1", "workspaceId": WID, "platform": "linkedin", "text": "a"},
            "post-2": {"id": "post-2", "workspaceId": WID, "platform": "x", "text": "b"},
        }

        async def _fake_wait(post_platforms, **_kwargs):
            reads.append(sorted(post_platforms))
            return {
                "post-1": {"linkedin": {"status": "success", "publishedUrl": "https://li/1"}},
                "post-2": {"x": {"status": "success", "publishedUrl": "https://x/2"}},
            }

        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server, "_campaign_dispatch_guards", side_effect=lambda *_a, **_k: None),
            patch.object(server.nextjs_client, "publish_post", return_value={"success": True}),
            patch.object(server, "_wait_for_campaign_completion", side_effect=_fake_wait),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(
                server.publish_campaign(post_ids=["post-1", "post-2"])
            )

        assert reads == [["post-1", "post-2"]]
        assert result["publishedCount"] == 2
        assert result["urls"] == ["https://li/1", "https://x/2"]

    def test_a_refused_post_does_not_stop_the_others(self):
        posts = {
            "post-1": {"id": "post-1", "workspaceId": WID, "platform": "linkedin", "text": "a"},
            "post-2": {"id": "post-2", "workspaceId": WID, "platform": "x", "text": "b" * 400},
        }

        async def _guards(post, _wid, **_k):
            if post["id"] == "post-2":
                return {"error": "over_character_limit"}
            return None

        async def _fake_wait(post_platforms, **_kwargs):
            return {"post-1": {"linkedin": {"status": "success", "publishedUrl": "https://li/1"}}}

        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server, "_campaign_dispatch_guards", side_effect=_guards),
            patch.object(server.nextjs_client, "publish_post", return_value={"success": True}),
            patch.object(server, "_wait_for_campaign_completion", side_effect=_fake_wait),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(server.publish_campaign(post_ids=["post-1", "post-2"]))

        assert result["publishedCount"] == 1
        refused = [r for r in result["posts"] if r.get("status") == "refused"]
        assert [r["postId"] for r in refused] == ["post-2"]

    def test_a_plan_refusal_is_re_emitted_verbatim(self):
        # The payload IS the answer; collapsing it into a bare error made the
        # model retry once per remaining slot.
        posts = {"post-1": {"id": "post-1", "workspaceId": WID, "platform": "x", "text": "a"}}

        def _raise(*_a, **_k):
            raise server.nextjs_client.InternalRefusal(
                {"error": "post_quota_exceeded", "limit": 20}
            )

        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server, "_campaign_dispatch_guards", side_effect=lambda *_a, **_k: None),
            patch.object(server.nextjs_client, "publish_post", side_effect=_raise),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(server.publish_campaign(post_ids=["post-1"]))

        assert result["posts"][0]["error"] == "post_quota_exceeded"
        assert result["posts"][0]["limit"] == 20
        assert result["success"] is False

    def test_renders_nothing_of_its_own(self):
        # publish_campaign has no iframe: the posts already exist and the user
        # is looking at them.
        assert _tool("publish_campaign").meta is None
        assert _tool("schedule_campaign").meta is None


class TestScheduleCampaign:
    def test_schedules_every_post_and_reports_each(self):
        posts = {
            "post-1": {"id": "post-1", "workspaceId": WID, "platform": "linkedin", "text": "a"},
            "post-2": {"id": "post-2", "workspaceId": WID, "platform": "x", "text": "b"},
        }
        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server, "_campaign_dispatch_guards", side_effect=lambda *_a, **_k: None),
            patch.object(server.nextjs_client, "schedule_post", return_value={"success": True}),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(
                server.schedule_campaign(
                    scheduled_for="2026-09-10T09:00:00+00:00", post_ids=["post-1", "post-2"]
                )
            )

        assert result["scheduledCount"] == 2
        assert {r["postId"] for r in result["posts"]} == {"post-1", "post-2"}
        assert all(r["scheduledFor"] == "2026-09-10T09:00:00+00:00" for r in result["posts"])
