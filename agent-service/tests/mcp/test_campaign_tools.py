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
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async"),
    ):
        yield written


async def _create(variants, **kwargs):
    return await server.create_campaign(variants=variants, **kwargs)


# A file in this workspace's storage: create_campaign refuses outside URLs.
STORED_IMG = (
    f"https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2F{WID}%2Fmedia%2Fimg.png?alt=media"
)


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
                media_urls=[STORED_IMG],
            )
        )
        assert all(d["media_urls"] == [STORED_IMG] for d in drafts)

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
        rejected = [r for r in result["posts"] if r["status"] == "rejected"]
        assert [r["accountId"] for r in rejected] == ["acc-gone"]
        assert result["createdCount"] == 2

    def test_a_variant_without_an_account_is_rejected_not_guessed(self, drafts):
        result = asyncio.run(
            _create([{"account_id": "acc-li", "text": "a"}, {"text": "no account"}])
        )
        assert len(drafts) == 1
        assert any(r["status"] == "rejected" for r in result["posts"])

    def test_refuses_an_empty_variant_list(self, drafts):
        result = asyncio.run(_create([]))
        assert "error" in result
        assert drafts == []

    def test_refuses_more_accounts_than_a_campaign_covers(self, drafts):
        many = [{"account_id": "acc-li", "text": "a"}] * (server._MAX_CAMPAIGN_POSTS + 1)
        result = asyncio.run(_create(many))
        assert result["error"] == "too_many_posts"
        assert drafts == []

    def test_one_list_of_rows_keyed_by_post_id(self, drafts):
        # `posts` and `results` used to carry the same drafts twice, one keyed
        # `id` and the other `postId`. One list now, one key.
        assert not (_tool("create_campaign").meta or {}).get("ui")
        result = asyncio.run(
            _create([{"account_id": "acc-li", "text": "a"}, {"account_id": "acc-x", "text": "b"}])
        )
        assert "results" not in result
        assert [p["postId"] for p in result["posts"]] == ["post-1", "post-2"]
        assert all("id" not in p for p in result["posts"])
        assert all("platform" in p and "editUrl" in p for p in result["posts"])

    def test_account_wide_text_appears_once_not_per_row(self, drafts):
        result = asyncio.run(
            _create([{"account_id": "acc-li", "text": "a"}, {"account_id": "acc-x", "text": "b"}])
        )
        assert "voiceReminder" in result
        for row in result["posts"]:
            assert "voiceReminder" not in row
            assert "platformMediaRules" not in row
            assert "text" not in row
        # The follow-up is stated in the server instructions, not per result.
        assert "nextStep" not in result

    def test_says_these_are_only_drafts(self, drafts):
        result = asyncio.run(_create([{"account_id": "acc-li", "text": "a"}]))
        assert result["scheduled"] is False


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
            patch.object(server, "_campaign_dispatch_guards", side_effect=lambda *_a, **_k: None),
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
            patch.object(server, "_campaign_dispatch_guards", side_effect=lambda *_a, **_k: None),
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
            patch.object(server, "_campaign_dispatch_guards", side_effect=lambda *_a, **_k: None),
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
            patch.object(server, "_campaign_dispatch_guards", side_effect=lambda *_a, **_k: None),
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
                "_campaign_dispatch_guards": {"side_effect": lambda *_a, **_k: None},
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
            patches={
                "_campaign_dispatch_guards": {
                    "side_effect": lambda *_a, **_k: {"error": "media_required"}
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
            patches={"_campaign_dispatch_guards": {"side_effect": lambda *_a, **_k: None}},
            nextjs={
                "publish_post": {"side_effect": lambda _w, pid: published.append(pid)},
                "retry_post": {
                    "side_effect": lambda _w, pid: retried.append(pid)
                    or {"success": True, "scheduledFor": "2026-10-16T10:01:00Z"}
                },
            },
        )
        assert retried == ["post-1"] and published == []
        assert result["retried"] is True
        assert result["status"] == "scheduled"

    def test_a_retry_runs_the_same_guards_as_a_publish(self):
        # retry_failed_post checked platform rules only, so a retry against a
        # dead token queued a task that could only fail again.
        retried: list[str] = []
        seen_verbs: list[str] = []

        async def _guards(_post, _wid, *, verb):
            seen_verbs.append(verb)
            return {"error": "account_needs_reconnect", "issues": []}

        result = self._run(
            {**self.POST, "status": "failed"},
            post_id="post-1",
            patches={"_campaign_dispatch_guards": {"side_effect": _guards}},
            nextjs={"retry_post": {"side_effect": lambda _w, pid: retried.append(pid)}},
        )
        assert result["error"] == "account_needs_reconnect"
        assert retried == []
        assert seen_verbs == ["retry"]

    def test_over_the_limit_refuses_a_retry_for_real(self):
        retried: list[str] = []
        result = self._run(
            {**self.POST, "status": "failed", "text": "x" * 400},
            post_id="post-1",
            nextjs={"retry_post": {"side_effect": lambda _w, pid: retried.append(pid)}},
        )
        assert result["error"] == "over_character_limit"
        assert retried == []


class TestScheduleBatch:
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
            patch.object(server, "_campaign_dispatch_guards", side_effect=lambda *_a, **_k: None),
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
        for gone in ("schedule_campaign", "publish_campaign", "retry_failed_post"):
            assert gone not in names
        assert {"schedule_post", "publish_post", "create_campaign"} <= names

    def test_dispatch_tools_take_post_ids_campaign_id_and_the_alias(self):
        for name in ("schedule_post", "publish_post"):
            props = set(_tool(name).parameters["properties"])
            assert {"post_ids", "campaign_id", "post_id"} <= props
            assert _tool(name).meta is None
