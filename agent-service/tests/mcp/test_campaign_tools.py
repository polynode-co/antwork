"""Campaign tools — one action across several accounts.

A campaign is N independent post documents sharing a `campaignId`. These tests
pin the three things that make the batch worth having, and the one thing it
must never become.

**It must never become one body on many accounts.** `create_post(posts=...)`
(the `create_campaign` tool until 2026-11-02) takes an entry per account, each
with its own copy. The shape is the guard, so the
test that matters most is that the copy reaching Firestore differs per account.

**A target fails alone.** One over-limit variant, one disconnected account, one
bad post ID — none of them may cancel the rest.

**The publish waits once, not N times.** `publish_post` polls one document for
its own timeout; four of those in a row can exceed a host's tool timeout.
`publish_post(post_ids=...)` dispatches together and polls the set in one loop, so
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
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async"),
    ):
        yield written


async def _create(variants, **kwargs):
    return await server.create_post(posts=variants, **kwargs)


# A file in this workspace's storage.
STORED_IMG = (
    f"https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2F{WID}%2Fmedia%2Fimg.png?alt=media"
)


class TestResolveTargets:
    def test_a_missing_post_is_its_own_failure_not_the_batch_s(self):
        posts = {"post-1": {"id": "post-1", "workspaceId": WID, "platform": "x"}}
        with patch.object(server, "get_post_by_id", side_effect=posts.get):
            resolved, failures = asyncio.run(
                server._resolve_campaign_targets(WID, ["post-1", "post-missing"], None)
            )
        assert [p["id"] for p in resolved] == ["post-1"]
        assert failures == [
            {
                "postId": "post-missing",
                "status": "not_found",
                "error": "Post not found.",
                "hint": server._NOT_FOUND["hint"],
            }
        ]

    def test_a_post_in_another_workspace_is_not_found(self):
        posts = {"post-1": {"id": "post-1", "workspaceId": "ws-other", "platform": "x"}}

        async def workspaces():
            return [{"id": WID, "name": "Mine"}]

        with (
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server, "get_user_workspaces", workspaces),
        ):
            resolved, failures = asyncio.run(
                server._resolve_campaign_targets(WID, ["post-1"], None)
            )
        assert resolved == []
        assert failures[0]["status"] == "not_found"
        assert failures[0]["error"] == "Post not found."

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

    def test_a_campaign_past_the_bound_is_refused_not_truncated(self):
        listed = [{"id": f"post-{i}"} for i in range(server._MAX_CAMPAIGN_POSTS + 1)]
        with patch.object(server, "get_workspace_posts", return_value=listed):
            result = asyncio.run(server._resolve_campaign_targets(WID, None, "camp-big"))
        assert result["error"] == "too_many_posts"

    def test_post_id_is_an_alias_merged_into_post_ids(self):
        assert server._dispatch_ids(["a", "b"], "a") == ["a", "b"]
        assert server._dispatch_ids(None, "c") == ["c"]
        assert server._dispatch_ids([" d ", ""], None) == ["d"]


class TestPublishBatch:
    """The polling contract, which is the whole reason batching exists."""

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
            patch.object(server.nextjs_client, "publish_post", return_value={"success": True}),
            patch.object(server, "_wait_for_campaign_completion", side_effect=_fake_wait),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(server.publish_post(post_ids=["post-1", "post-2"]))

        assert reads == [["post-1", "post-2"]]
        assert result["publishedCount"] == 2
        assert result["urls"] == ["https://li/1", "https://x/2"]

    def test_a_campaign_id_publishes_the_whole_set(self):
        listed = [{"id": "post-1"}, {"id": "post-2"}]
        posts = {p["id"]: {**p, "workspaceId": WID, "platform": "x", "text": "a"} for p in listed}

        async def _fake_wait(post_platforms, **_kwargs):
            return {pid: {"x": {"status": "success"}} for pid in post_platforms}

        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_workspace_posts", return_value=listed),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server.nextjs_client, "publish_post", return_value={"success": True}),
            patch.object(server, "_wait_for_campaign_completion", side_effect=_fake_wait),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(server.publish_post(campaign_id="camp-1"))

        assert result["campaignId"] == "camp-1"
        assert result["publishedCount"] == 2

    def test_a_refused_post_does_not_stop_the_others(self):
        posts = {
            "post-1": {"id": "post-1", "workspaceId": WID, "platform": "linkedin", "text": "a"},
            "post-2": {"id": "post-2", "workspaceId": WID, "platform": "x", "text": "b" * 400},
        }

        def _route(_wid, post_id, **_k):
            # The route's guards refuse post-2 (the account check, then the
            # post's own) and queue post-1.
            if post_id == "post-2":
                raise server.nextjs_client.InternalRefusal({"error": "over_character_limit"})
            return {"success": True}

        async def _fake_wait(post_platforms, **_kwargs):
            return {"post-1": {"linkedin": {"status": "success", "publishedUrl": "https://li/1"}}}

        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server.nextjs_client, "publish_post", side_effect=_route),
            patch.object(server, "_wait_for_campaign_completion", side_effect=_fake_wait),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(server.publish_post(post_ids=["post-1", "post-2"]))

        assert result["publishedCount"] == 1
        refused = [r for r in result["posts"] if r.get("status") == "refused"]
        assert [r["postId"] for r in refused] == ["post-2"]

    def test_a_plan_refusal_is_re_emitted_verbatim_per_post(self):
        # The payload IS the answer; collapsing it into a bare error made the
        # model retry once per remaining slot.
        posts = {
            "post-1": {"id": "post-1", "workspaceId": WID, "platform": "x", "text": "a"},
            "post-2": {"id": "post-2", "workspaceId": WID, "platform": "x", "text": "b"},
        }

        def _raise(*_a, **_k):
            raise server.nextjs_client.InternalRefusal(
                {"error": "post_quota_exceeded", "limit": 20}
            )

        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server.nextjs_client, "publish_post", side_effect=_raise),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(server.publish_post(post_ids=["post-1", "post-2"]))

        assert [r["error"] for r in result["posts"]] == ["post_quota_exceeded"] * 2
        assert result["posts"][0]["limit"] == 20
        assert result["success"] is False

    def test_a_failed_post_in_a_batch_is_retried_alongside(self):
        posts = {
            "post-1": {"id": "post-1", "workspaceId": WID, "platform": "x", "text": "a", "status": "failed"},
            "post-2": {"id": "post-2", "workspaceId": WID, "platform": "x", "text": "b", "status": "draft"},
        }

        async def _fake_wait(post_platforms, **_kwargs):
            return {pid: {"x": {"status": "success"}} for pid in post_platforms}

        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server.nextjs_client, "publish_post", return_value={"success": True}),
            patch.object(server.nextjs_client, "retry_post", return_value={"success": True}),
            patch.object(server, "_wait_for_campaign_completion", side_effect=_fake_wait),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(server.publish_post(post_ids=["post-1", "post-2"]))

        by_id = {r["postId"]: r for r in result["posts"]}
        assert by_id["post-1"]["retried"] is True
        assert by_id["post-2"]["status"] == "success"


class TestPublishSingle:
    """One id keeps the single-post contract: top-level codes, the live url."""

    POST = {"id": "post-1", "workspaceId": WID, "platform": "x", "text": "a", "status": "draft"}

    def _run(self, post, **kwargs):
        from contextlib import ExitStack

        patches = [
            patch.object(server, "get_post_by_id", side_effect=lambda _p: dict(post)),
            patch.object(server, "resolve_workspace_id", side_effect=lambda _w: WID),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
            *[patch.object(server, k, **v) for k, v in kwargs.pop("patches", {}).items()],
            *[patch.object(server.nextjs_client, k, **v) for k, v in kwargs.pop("nextjs", {}).items()],
        ]
        with ExitStack() as stack:
            for p in patches:
                stack.enter_context(p)
            return asyncio.run(server.publish_post(**kwargs))

    def test_post_id_alias_publishes_and_returns_the_url(self):
        async def _wait(*_a, **_k):
            return {"complete": True, "platformStatus": {"x": {"status": "success", "publishedUrl": "https://x/1"}}}

        result = self._run(
            self.POST,
            post_id="post-1",
            patches={
                "_wait_for_publish_completion": {"side_effect": _wait},
            },
            nextjs={"publish_post": {"return_value": {"success": True}}},
        )
        assert result["url"] == "https://x/1"
        assert "posts" not in result

    def test_a_single_refusal_stays_top_level(self):
        # `mcp_results` reads a top-level `error` code; nesting it in `posts`
        # would turn every single-post refusal into a "success" on the chart.
        result = self._run(
            self.POST,
            post_ids=["post-1"],
            nextjs={
                "publish_post": {
                    "side_effect": server.nextjs_client.InternalRefusal({"error": "media_required"})
                },
            },
        )
        assert result["error"] == "media_required"
        assert result["postId"] == "post-1"

    def test_a_failed_post_is_retried_not_republished(self):
        published: list[str] = []
        retried: list[str] = []
        result = self._run(
            {**self.POST, "status": "failed"},
            post_id="post-1",
            nextjs={
                "publish_post": {"side_effect": lambda _w, pid, **_k: published.append(pid)},
                "retry_post": {
                    "side_effect": lambda _w, pid, **_k: retried.append(pid)
                    or {"success": True, "scheduledFor": "2026-10-16T10:01:00Z"}
                },
            },
        )
        assert retried == ["post-1"] and published == []
        assert result["retried"] is True
        assert result["status"] == "scheduled"

    def test_a_retry_runs_the_same_guards_as_a_publish(self):
        # retry_failed_post checked platform rules only, so a retry against a
        # dead token queued a task that could only fail again. The retry route
        # runs the account check first, signed for whoever is acting.
        sent: list[dict] = []

        def _retry(_w, pid, **kwargs):
            sent.append({"postId": pid, **kwargs})
            raise server.nextjs_client.InternalRefusal({"error": "account_needs_reconnect", "issues": []})

        result = self._run(
            {**self.POST, "status": "failed"},
            post_id="post-1",
            nextjs={"retry_post": {"side_effect": _retry}},
        )
        assert result["error"] == "account_needs_reconnect"
        assert result["postId"] == "post-1"
        assert sent == [{"postId": "post-1", "actor_id": "test-user"}]


class TestScheduleBatch:
    def test_schedules_every_post_and_reports_each(self):
        posts = {
            "post-1": {"id": "post-1", "workspaceId": WID, "platform": "linkedin", "text": "a"},
            "post-2": {"id": "post-2", "workspaceId": WID, "platform": "x", "text": "b"},
        }
        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "get_post_by_id", side_effect=posts.get),
            patch.object(server.nextjs_client, "schedule_post", return_value={"success": True}),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(
                server.schedule_post(
                    scheduled_for="2026-09-10T09:00:00+00:00", post_ids=["post-1", "post-2"]
                )
            )

        assert result["scheduledCount"] == 2
        assert {r["postId"] for r in result["posts"]} == {"post-1", "post-2"}
        assert all(r["scheduledFor"] == "2026-09-10T09:00:00+00:00" for r in result["posts"])

    def test_one_post_id_keeps_the_single_post_result(self, monkeypatch):
        monkeypatch.setenv("NEXTJS_PUBLIC_URL", "https://antwork.io")
        post = {"id": "post-1", "workspaceId": WID, "platform": "x", "text": "a"}
        with (
            patch.object(server, "get_post_by_id", side_effect=lambda _p: dict(post)),
            patch.object(server, "resolve_workspace_id", side_effect=lambda _w: WID),
            patch.object(server.nextjs_client, "schedule_post", return_value={"success": True, "postId": "post-1"}),
            patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        ):
            result = asyncio.run(
                server.schedule_post(scheduled_for="2026-09-10T09:00:00+00:00", post_id="post-1")
            )
        assert result["success"] is True
        assert "posts" not in result
        assert result["editUrl"].endswith("postId=post-1")


class TestFoldedTools:
    def test_the_campaign_and_retry_twins_are_gone(self):
        names = {t.name for t in server.mcp._tool_manager.list_tools()}
        for gone in ("schedule_campaign", "publish_campaign", "retry_failed_post", "create_campaign"):
            assert gone not in names
        assert {"schedule_post", "publish_post", "create_post"} <= names
        assert "posts" in _tool("create_post").parameters["properties"]

    def test_dispatch_tools_take_post_ids_campaign_id_and_the_alias(self):
        for name in ("schedule_post", "publish_post"):
            props = set(_tool(name).parameters["properties"])
            assert {"post_ids", "campaign_id", "post_id"} <= props
            assert _tool(name).meta is None


class TestPostsGrouping:
    """`posts` on different accounts is one post's versions; a repeated account is not."""

    def test_one_entry_per_account_is_one_post(self):
        group = server._posts_group_id(["acc-li", "acc-x"], None)
        assert group and group.startswith("camp-")

    def test_a_repeated_account_is_a_batch_of_separate_posts(self):
        # Ten different posts for one account are separate posts; grouped,
        # the composer would collapse them into one draft.
        assert server._posts_group_id(["acc-li", "acc-li", "acc-x"], None) is None

    def test_a_single_entry_is_not_grouped(self):
        assert server._posts_group_id(["acc-li"], None) is None

    def test_an_explicit_campaign_id_always_groups(self):
        assert server._posts_group_id(["acc-li", "acc-li"], "camp-1") == "camp-1"

    def test_a_top_level_text_that_is_no_entry_is_refused_naming_what_to_move(self):
        with patch.object(server, "_resolve_wid", side_effect=lambda _w: WID):
            result = asyncio.run(
                server.create_post(text="hi", account_id="acc-x", posts=[{"account_id": "acc-li", "text": "a"}])
            )
        assert result["error"] == "invalid_arguments"
        assert "Drop the top-level `text` and `account_id`" in result["message"]

    def test_variants_with_posts_are_refused(self):
        with patch.object(server, "_resolve_wid", side_effect=lambda _w: WID):
            result = asyncio.run(
                server.create_post(variants=["b"], posts=[{"account_id": "acc-li", "text": "a"}])
            )
        assert "drop `variants`" in result["error"]

    @pytest.mark.parametrize(
        "top",
        [
            {"account_id": "acc-x"},
            {"account_id": "acc-li", "text": " a "},
            {"text": "a"},
        ],
    )
    def test_a_leftover_beside_posts_is_ignored_with_a_note(self, top):
        seen = {}

        async def create(wid, posts, **kw):
            seen["posts"] = posts
            return {"success": True, "postIds": ["p1"]}

        with (
            patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
            patch.object(server, "_create_posts", side_effect=create),
        ):
            result = asyncio.run(server.create_post(posts=[{"account_id": "acc-li", "text": "a"}], **top))
        assert seen["posts"] == [{"account_id": "acc-li", "text": "a"}]
        assert result["success"] is True
        assert result["note"].startswith("Top-level ")
        assert "ignored" in result["note"]

    def test_up_to_25_entries_reach_the_drafts_route_and_26_are_refused(self):
        assert server._MAX_CREATE_POSTS == 25
        with patch.object(server, "_resolve_wid", side_effect=lambda _w: WID):
            result = asyncio.run(
                server.create_post(posts=[{"account_id": "acc-li", "text": str(i)} for i in range(26)])
            )
        assert result["error"] == "too_many_posts"
        assert "at most 25" in result["message"] and "posts 1-25, then 26." in result["message"]

    def test_no_text_and_no_posts_is_refused(self):
        with patch.object(server, "_resolve_wid", side_effect=lambda _w: WID):
            result = asyncio.run(server.create_post(account_id="acc-x"))
        assert result["error"] == "text_required"
        assert "text is required" in result["message"]


class TestCreateCampaignAlias:
    """A client with a stale tool list still reaches create_post."""

    def test_the_old_call_is_translated(self):
        name, args = server._legacy_create_campaign(
            {"variants": [{"account_id": "acc-li", "text": "a"}], "media_urls": ["u"], "workspace_id": "w"}
        )
        assert name == "create_post"
        assert args == {"posts": [{"account_id": "acc-li", "text": "a"}], "media_urls": ["u"], "workspace_id": "w"}

    def test_it_is_served_not_listed(self):
        assert "create_campaign" in server.LEGACY_TOOL_ALIASES
        assert "create_campaign" not in server.REGISTERED_TOOL_NAMES
