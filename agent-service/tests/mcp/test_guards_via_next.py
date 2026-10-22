"""The dispatch guards in Next.js give `publish_post` / `schedule_post` the same results.

`GUARDS_VIA_NEXT` stops the tools running their own copy of the post checks
(character limit, text, media, video length, TikTok audience) and leaves them to
the publish-post / schedule-post / retry-post routes (`dispatch-guards.ts`),
whose refusal comes back as `InternalRefusal`. Account health stays here. It
ships OFF; this file proves flipping it changes nothing the model sees except
the differences named below.

`test/fixtures/dispatch-guards-contract.json` holds the posts, the cases and
what each route answered for each post (`answers`, written by
`test/unit/dispatch-guards-contract.test.ts`). Every case runs twice:

* switch OFF: the tools' own guards, the routes answering as they did before
  they had guards (a post that reaches them is accepted);
* switch ON: account health here, the routes answering as recorded.
"""

from __future__ import annotations

import copy
import json
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.firestore import posts as firestore_posts
from app.mcp import context, nextjs_client, server
from app.storage import firebase_storage

FIXTURE = json.loads(
    (Path(__file__).resolve().parents[3] / "test/fixtures/dispatch-guards-contract.json").read_text()
)
CASES = {c["name"]: c for c in FIXTURE["cases"]}
STORE = FIXTURE["store"]
ANSWERS = FIXTURE["answers"]
WID = FIXTURE["workspaceId"]

#: What flipping the switch changes on purpose.
EXPECTED_DIFFERENCES = {
    # Bug 2 (PR 0): hashtags fold into the text before the empty-text check,
    # as the publisher folds them, so a post that is only hashtags can go.
    "bug2",
    # Bug 3 (PR 0): a video's length rounds like the composer (150.5s reads
    # 2:31, not 2:30) in the `video_too_long` sentence.
    "bug3",
    # Account health runs here, before the route checks the post, so an
    # account to reconnect is reported before a problem with the post.
    "health_first",
}


def _load(value):
    if isinstance(value, dict):
        if set(value) == {"__ts"}:
            return datetime.fromisoformat(value["__ts"])
        return {k: _load(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_load(v) for v in value]
    return value


class _Snap:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return copy.deepcopy(self._data)


class _Query:
    def __init__(self, rows, filters=()):
        self._rows = rows
        self._filters = list(filters)

    def where(self, *, filter):  # noqa: A002 — the Firestore keyword
        return _Query(self._rows, [*self._filters, (filter.field_path, filter.op_string, filter.value)])

    def stream(self):
        def ok(row):
            for field, op, value in self._filters:
                if op == "in" and row.get(field) not in value:
                    return False
                if op == "==" and row.get(field) != value:
                    return False
            return True

        return [_Snap(r["id"], r) for r in self._rows if ok(r)]


class _Db:
    def __init__(self):
        self.posts = _load(copy.deepcopy(STORE["posts"]))
        self.media = copy.deepcopy(STORE["media"])

    def collection(self, name):
        if name == "media":
            return _Query(self.media)
        assert name == "posts", name
        return SimpleNamespace(document=lambda doc_id: SimpleNamespace(get=lambda: _Snap(doc_id, self.posts.get(doc_id))))


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


def _old_route(route, post_id, platform):
    """What the route said before it had guards: a post that reached it went."""
    answer = ANSWERS[route].get(post_id)
    if answer and answer["status"] == 200:
        return copy.deepcopy(answer["body"])
    if route == "publish-post":
        return {"success": True, "postId": post_id, "platform": platform, "message": "Post queued for immediate publishing"}
    if route == "schedule-post":
        return {"success": True, "postId": post_id, "scheduledFor": "2026-11-05T10:00:00.000Z", "platform": platform}
    return {
        "success": True, "postId": post_id, "scheduledFor": "2026-11-01T12:01:00.000Z",
        "platform": platform, "message": "Post rescheduled for retry",
    }


@pytest.fixture
def env(monkeypatch):
    db = _Db()
    state = SimpleNamespace(calls=[])
    monkeypatch.setattr(firestore_posts, "get_db", lambda: db)
    monkeypatch.setattr(firebase_storage, "ensure_firebase_token", lambda url: url)
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))

    async def _stamp(result, wid):
        assert wid == WID
        return {**result, "stamped": True}

    monkeypatch.setattr(server, "_stamp_connections", _stamp)

    async def _health(wid, account_id):
        assert wid == WID
        return copy.deepcopy(STORE["health"].get(account_id, []))

    monkeypatch.setattr(server, "_check_account_health", _health)

    async def _wait_one(post_id, platforms, timeout_seconds):
        return {"complete": True, "platformStatus": {p: {"status": "success", "url": f"https://live/{post_id}"} for p in platforms}}

    async def _wait_all(post_platforms, **_):
        return {pid: {p: {"status": "success", "url": f"https://live/{pid}"}} for pid, p in post_platforms.items()}

    monkeypatch.setattr(server, "_wait_for_publish_completion", _wait_one)
    monkeypatch.setattr(server, "_wait_for_campaign_completion", _wait_all)

    def _route(route):
        def _call(workspace_id, post_id, *rest):
            assert workspace_id == WID
            state.calls.append((route, post_id))
            platform = db.posts[post_id]["platform"]
            if not server.GUARDS_VIA_NEXT:
                return _old_route(route, post_id, platform)
            answer = ANSWERS[route][post_id]
            if answer["status"] >= 400:
                raise nextjs_client.InternalRefusal(copy.deepcopy(answer["body"]))
            return copy.deepcopy(answer["body"])

        return _call

    monkeypatch.setattr(nextjs_client, "publish_post", _route("publish-post"))
    monkeypatch.setattr(nextjs_client, "schedule_post", _route("schedule-post"))
    monkeypatch.setattr(nextjs_client, "retry_post", _route("retry-post"))
    context.set_user_context("u1", ["read", "write", "publish"])
    return state


async def _run(case):
    tool = server.publish_post if case["tool"] == "publish_post" else server.schedule_post
    return await tool(**copy.deepcopy(case["args"]))


def _without(value, keys):
    if isinstance(value, dict):
        return {k: _without(v, keys) for k, v in value.items() if k not in keys}
    if isinstance(value, list):
        return [_without(v, keys) for v in value]
    return value


@pytest.mark.parametrize("name", sorted(CASES))
async def test_results_are_unchanged_by_the_switch(name, env, monkeypatch):
    case = CASES[name]
    monkeypatch.setattr(server, "GUARDS_VIA_NEXT", False)
    off = await _run(case)
    monkeypatch.setattr(server, "GUARDS_VIA_NEXT", True)
    on = await _run(case)

    differences = set(case.get("differences", []))
    if "bug2" in differences:
        assert off["error"] == "text_required"
        assert "error" not in on and on["platforms"]["x"]["status"] == "success"
    elif "bug3" in differences:
        assert off["error"] == on["error"] == "video_too_long"
        assert "2:30" in off["message"] and "2:31" in on["message"]
        assert _without(off, ("message",)) == _without(on, ("message",))
    elif "health_first" in differences:
        assert off["error"] == "over_character_limit"
        assert on["error"] == "account_needs_reconnect"
        assert on["stamped"] is True
    else:
        assert on == off


def test_the_routes_answer_every_case():
    assert set(ANSWERS) == {"publish-post", "schedule-post", "retry-post"}
    named = {d for c in FIXTURE["cases"] for d in c.get("differences", [])}
    assert named == EXPECTED_DIFFERENCES


def test_the_switch_ships_off():
    assert server.GUARDS_VIA_NEXT is False


async def test_with_the_switch_on_the_post_checks_do_not_run_here(env, monkeypatch):
    monkeypatch.setattr(server, "GUARDS_VIA_NEXT", True)

    def _boom(*_a, **_k):
        raise AssertionError("the post checks ran in the agent")

    monkeypatch.setattr(server, "_publish_blockers", _boom)
    monkeypatch.setattr(server, "_char_limit_info", _boom)
    result = await server.publish_post(post_id="over_x")
    assert result["error"] == "over_character_limit"
    assert env.calls == [("publish-post", "over_x")]


async def test_update_posts_old_path_still_checks_before_its_write(monkeypatch):
    # `update_post` with UPDATE_WRITES_VIA_NEXT off writes the edit before it
    # schedules, so it keeps the full check whatever this switch says.
    monkeypatch.setattr(server, "GUARDS_VIA_NEXT", True)
    monkeypatch.setattr(server, "_check_account_health", _async([]))
    post = {"id": "p", "workspaceId": WID, "platform": "x", "accountId": "acc_x", "text": "a" * 300}
    refusal = await server._campaign_dispatch_guards(post, WID, verb="schedule", full=True)
    assert refusal["error"] == "over_character_limit"
    assert await server._campaign_dispatch_guards(post, WID, verb="schedule") is None


def test_guard_codes_are_expected():
    from app.analytics import mcp_results

    assert sorted(c for c in server._GUARD_CODES if c not in mcp_results._EXPECTED_CODES) == []
