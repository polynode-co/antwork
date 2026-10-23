"""TikTok posts published from the chat: the user's choices, asked per post.

The rules live in one TypeScript module (`src/lib/platforms/tiktok/post-settings.ts`)
behind the Next.js publish-post / schedule-post routes. These tests pin what
the tools add, and nothing more:

- a TikTok post sent without the user's answers comes back as the route's
  `tiktok_choices_needed`, top level, with its `tiktokChoices`, so the model
  can ask instead of dead-ending;
- `tiktok_settings` reaches the route untouched for that post, and only that
  post: keyed by post id when several are sent;
- the route's refusal of bad answers is relayed as it is;
- there is no TikTok rule in Python: nothing here inspects the answers.
"""

from __future__ import annotations

import asyncio
from contextlib import ExitStack
from unittest.mock import patch

import pytest

from app.analytics import mcp_results
from app.mcp import nextjs_client, server

WID = "ws-1"

CHOICES = {
    "creator": {"nickname": "Antwork", "avatarUrl": None},
    "privacyLevel": {"default": None, "options": [{"value": "SELF_ONLY", "label": "Only me"}]},
    "interactions": [{"key": "allowComment", "label": "Allow comments", "default": False, "disabledByCreator": False}],
    "declaration": {"text": "By posting, you agree to TikTok's Music Usage Confirmation.", "requiresConsent": True},
    "nextStep": "ask the user each choice; call again with tiktok_settings=...",
}
NEEDED = {"error": "tiktok_choices_needed", "message": "TikTok needs the account owner's own choices.", "tiktokChoices": CHOICES}
ANSWERS = {
    "privacyLevel": "SELF_ONLY",
    "allowComment": False,
    "allowDuet": False,
    "allowStitch": False,
    "commercialContent": {"enabled": False},
    "userConsented": True,
}


@pytest.fixture(autouse=True)
def _publish_scope():
    from app.mcp import context

    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


def _post(pid: str, platform: str = "tiktok") -> dict:
    return {"id": pid, "workspaceId": WID, "platform": platform, "accountId": f"acc-{pid}", "status": "draft"}


def _run(tool, posts: dict[str, dict], route, **kwargs):
    async def _wait_one(*_a, **_k):
        return {"complete": True, "platformStatus": {"tiktok": {"status": "success", "publishedUrl": "https://tt/1"}}}

    async def _wait_all(post_platforms, **_k):
        return {pid: {p: {"status": "success"}} for pid, p in post_platforms.items()}

    patches = [
        patch.object(server, "get_post_by_id", side_effect=lambda pid: dict(posts[pid]) if pid in posts else None),
        patch.object(server, "resolve_workspace_id", side_effect=lambda _w: WID),
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "_stamp_connections", side_effect=lambda p, *_a, **_k: p),
        patch.object(server, "_campaign_dispatch_guards", side_effect=lambda *_a, **_k: None),
        patch.object(server, "_wait_for_publish_completion", side_effect=_wait_one),
        patch.object(server, "_wait_for_campaign_completion", side_effect=_wait_all),
        patch.object(server.nextjs_client, "publish_post", side_effect=route),
        patch.object(server.nextjs_client, "schedule_post", side_effect=route),
    ]
    with ExitStack() as stack:
        for p in patches:
            stack.enter_context(p)
        return asyncio.run(tool(**kwargs))


class TestChoicesNeeded:
    def test_without_answers_the_route_s_questions_come_back_top_level(self):
        def route(_w, _pid, *_a, **kw):
            assert "tiktok_settings" not in kw
            raise nextjs_client.InternalRefusal(dict(NEEDED))

        result = _run(server.publish_post, {"p1": _post("p1")}, route, post_id="p1")
        assert result["error"] == "tiktok_choices_needed"
        assert result["postId"] == "p1"
        assert result["tiktokChoices"]["privacyLevel"]["default"] is None
        assert result["tiktokChoices"]["creator"]["nickname"] == "Antwork"

    def test_schedule_asks_the_same_way(self):
        def route(_w, _pid, _when, **_kw):
            raise nextjs_client.InternalRefusal(dict(NEEDED))

        result = _run(
            server.schedule_post, {"p1": _post("p1")}, route, post_id="p1", scheduled_for="2026-11-01T10:00:00Z"
        )
        assert result["error"] == "tiktok_choices_needed"
        assert "tiktokChoices" in result

    def test_it_is_an_expected_outcome_not_a_defect(self):
        assert "tiktok_choices_needed" in mcp_results._EXPECTED_CODES
        assert "tiktok_creator_unavailable" in mcp_results._EXPECTED_CODES


class TestAnswersReachTheRoute:
    def test_one_post_takes_the_answers_themselves(self):
        seen: list[tuple[str, dict | None]] = []

        def route(_w, pid, *_a, **kw):
            seen.append((pid, kw.get("tiktok_settings")))
            return {"success": True}

        result = _run(server.publish_post, {"p1": _post("p1")}, route, post_id="p1", tiktok_settings=ANSWERS)
        assert seen == [("p1", ANSWERS)]
        assert result["url"] == "https://tt/1"

    def test_schedule_passes_them_too(self):
        seen: list[dict | None] = []

        def route(_w, _pid, _when, **kw):
            seen.append(kw.get("tiktok_settings"))
            return {"success": True}

        _run(
            server.schedule_post,
            {"p1": _post("p1")},
            route,
            post_id="p1",
            scheduled_for="2026-11-01T10:00:00Z",
            tiktok_settings=ANSWERS,
        )
        assert seen == [ANSWERS]

    def test_several_posts_each_get_only_their_own(self):
        seen: dict[str, dict | None] = {}

        def route(_w, pid, *_a, **kw):
            seen[pid] = kw.get("tiktok_settings")
            if pid == "p2":
                raise nextjs_client.InternalRefusal(dict(NEEDED))
            return {"success": True}

        posts = {"p1": _post("p1"), "p2": _post("p2"), "x1": _post("x1", "x")}
        result = _run(server.publish_post, posts, route, post_ids=["p1", "p2", "x1"], tiktok_settings={"p1": ANSWERS})
        assert seen == {"p1": ANSWERS, "p2": None, "x1": None}
        by_id = {r["postId"]: r for r in result["posts"]}
        assert by_id["p2"]["error"] == "tiktok_choices_needed"
        assert by_id["p2"]["tiktokChoices"] == CHOICES
        assert by_id["p1"]["status"] == "success"

    def test_unkeyed_answers_for_several_posts_are_refused_before_anything_is_sent(self):
        calls: list[str] = []

        def route(_w, pid, *_a, **_kw):
            calls.append(pid)
            return {"success": True}

        result = _run(
            server.publish_post, {"p1": _post("p1"), "p2": _post("p2")}, route, post_ids=["p1", "p2"], tiktok_settings=ANSWERS
        )
        assert result["error"] == "invalid_arguments"
        assert "keyed by post id" in result["message"]
        assert calls == []


class TestTheRouteDecides:
    def test_bad_answers_are_refused_by_the_route_and_relayed_as_they_are(self):
        refusal = {**NEEDED, "problems": [{"field": "userConsented", "code": "consent_required", "message": "..."}]}

        def route(*_a, **_kw):
            raise nextjs_client.InternalRefusal(dict(refusal))

        result = _run(
            server.publish_post,
            {"p1": _post("p1")},
            route,
            post_id="p1",
            tiktok_settings={**ANSWERS, "userConsented": False},
        )
        assert result["error"] == "tiktok_choices_needed"
        assert result["problems"][0]["code"] == "consent_required"

    def test_the_tools_say_to_ask_and_never_choose(self):
        assert "never yours" in server.mcp.instructions
        assert "tiktok_settings" in server.mcp.instructions
        doc = server.publish_post.__doc__ or ""
        assert "never" in doc and "tiktok_settings" in doc
