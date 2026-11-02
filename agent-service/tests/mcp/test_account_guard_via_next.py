"""The account check runs in the dispatch routes, and the tools relay its refusal as they relayed their own.

Until 2026-10-24 `publish_post`, `schedule_post`, a retry and `update_post`'s
schedule ran `_account_health_refusal` here before calling the route, and
`create_post` (one draft or `posts`) ran `_check_account_health` for the warning
beside a new draft. Both are `accountDispatchRefusal` / `draftAccountWarnings`
in `src/lib/posts/account-guard.ts` now, first in the publish-post,
schedule-post, retry-post and update-post routes and in the drafts route's
answer.

`test/fixtures/account-guard-contract.json` holds what the old Python answered
(`expected`), which `test/unit/account-guard.test.ts` holds the TS and the
routes to. This file requires the tools to turn the route's refusal into the
result the Python refusal gave: top level and stamped for one post, its own
`refused` entry in post order for several, and to send who is acting.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from app.mcp import context, nextjs_client, server

FIXTURE = json.loads(
    (Path(__file__).resolve().parents[3] / "test/fixtures/account-guard-contract.json").read_text()
)
REFUSAL = next(c["expected"] for c in FIXTURE["cases"] if c["name"] == "an expired token needs a reconnect")
PENDING = next(c for c in FIXTURE["cases"] if c["name"] == "an account waiting on payment")
WID = "ws-a"
POSTS = {
    "p-ok": {"id": "p-ok", "workspaceId": WID, "platform": "linkedin", "accountId": "acc-ok", "status": "draft"},
    "p-dead": {"id": "p-dead", "workspaceId": WID, "platform": "instagram", "accountId": "acc-expired", "status": "draft"},
    "p-dead-failed": {
        "id": "p-dead-failed", "workspaceId": WID, "platform": "instagram", "accountId": "acc-expired", "status": "failed",
    },
}


def _async(value):
    async def _inner(*_a, **_k):
        return value

    return _inner


@pytest.fixture
def env(monkeypatch):
    sent: list[tuple[str, str, dict]] = []

    async def stamp(payload, wid, **_k):
        assert wid == WID
        return {**payload, "stamped": True}

    def route(name):
        def _call(_wid, post_id, *_rest, **kwargs):
            sent.append((name, post_id, kwargs))
            if POSTS[post_id]["accountId"] == "acc-expired":
                raise nextjs_client.InternalRefusal(copy.deepcopy(REFUSAL))
            return {"success": True, "postId": post_id}

        return _call

    monkeypatch.setattr(server, "get_post_by_id", lambda pid: copy.deepcopy(POSTS.get(pid)))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "_wait_for_campaign_completion", _async({}))
    monkeypatch.setattr(nextjs_client, "publish_post", route("publish"))
    monkeypatch.setattr(nextjs_client, "schedule_post", route("schedule"))
    monkeypatch.setattr(nextjs_client, "retry_post", route("retry"))
    context.set_user_context("u1", ["read", "write", "publish"])
    return sent


async def test_one_post_reads_as_the_python_refusal(env):
    out = await server.publish_post(post_id="p-dead")
    assert out == {**REFUSAL, "postId": "p-dead", "stamped": True}
    assert env == [("publish", "p-dead", {"actor_id": "u1"})]


async def test_one_scheduled_post_too(env):
    out = await server.schedule_post(post_id="p-dead", scheduled_for="2026-11-05T10:00:00+00:00")
    assert out == {**REFUSAL, "postId": "p-dead", "stamped": True}
    assert env[0][2] == {"actor_id": "u1"}


async def test_a_retry_too(env):
    out = await server.publish_post(post_id="p-dead-failed")
    assert out == {**REFUSAL, "postId": "p-dead-failed", "stamped": True}
    assert env == [("retry", "p-dead-failed", {"actor_id": "u1"})]


async def test_in_a_batch_it_is_that_post_s_entry_in_post_order(env):
    out = await server.schedule_post(post_ids=["p-dead", "p-ok"], scheduled_for="2026-11-05T10:00:00+00:00")
    assert [e["postId"] for e in out["posts"]] == ["p-dead", "p-ok"]
    assert out["posts"][0] == {"postId": "p-dead", "status": "refused", **REFUSAL}
    assert list(out["posts"][0])[:2] == ["postId", "status"]
    assert out["scheduledCount"] == 1


async def test_a_batch_publish_too(env):
    out = await server.publish_post(post_ids=["p-ok", "p-dead"])
    assert [e["postId"] for e in out["posts"]] == ["p-dead", "p-ok"]
    assert out["posts"][0] == {"postId": "p-dead", "status": "refused", **REFUSAL}


def test_both_account_codes_are_dispatch_refusals():
    assert {"account_needs_reconnect", "account_pending_payment"} <= server._GUARD_CODES
    assert PENDING["expected"]["error"] == "account_pending_payment"


def test_the_python_check_is_gone():
    for name in ("_check_account_health", "_account_health_refusal", "_campaign_dispatch_guards", "_pending_payment_refusal"):
        assert not hasattr(server, name), name


def test_the_client_sends_the_actor(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append((url, payload)) or {})
    nextjs_client.publish_post("ws1", "p1", actor_id="u1")
    nextjs_client.schedule_post("ws1", "p1", "2026-11-05T10:00:00Z", actor_id="u1")
    nextjs_client.retry_post("ws1", "p1", actor_id="u1")
    assert [p for _, p in sent] == [
        {"postId": "p1", "actorId": "u1"},
        {"postId": "p1", "scheduledFor": "2026-11-05T10:00:00Z", "actorId": "u1"},
        {"postId": "p1", "actorId": "u1"},
    ]
