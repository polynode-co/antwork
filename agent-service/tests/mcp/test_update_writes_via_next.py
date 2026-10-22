"""`update_post` through the Next.js `update-post` route gives the same tool results.

`UPDATE_WRITES_VIA_NEXT` moves `update_post` from `firestore.posts.update_post`
plus the schedule / unschedule calls to `updatePost` in Next.js, the composer's
edit. It ships OFF; this file proves flipping it changes nothing the model sees
except the rule Iker chose on purpose (`EXPECTED_DIFFERENCES`).

`test/fixtures/update-post-contract.json` holds a store, the cases, the request
the tool sends with the switch on (`request`, written here with
`UPDATE_CONTRACT_WRITE=1`) and what the route answered (`expected`: the body
and the post as the route left it, written by
`test/unit/internal-update-post.test.ts`). Every case runs twice:

* switch OFF, through the real Python on an in-memory copy of the store, the
  old schedule / unschedule routes answering as they did;
* switch ON, with the route answering its recorded response.

The two tool results must be identical, and so must the post each left behind.
"""

from __future__ import annotations

import copy
import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from google.cloud.firestore_v1 import DELETE_FIELD, SERVER_TIMESTAMP

from app.firestore import posts as firestore_posts
from app.firestore import social_accounts as firestore_accounts
from app.mcp import context, nextjs_client, server
from app.storage import firebase_storage

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/update-post-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
CASES = {c["name"]: c for c in FIXTURE["cases"]}
STORE = FIXTURE["store"]
WID = FIXTURE["workspaceId"]
ACTOR = FIXTURE["actorId"]
NOW = datetime.fromisoformat(FIXTURE["now"])
RECORD = os.environ.get("UPDATE_CONTRACT_WRITE") == "1"
RESCHEDULE_PREFIX = "Updated other fields but failed to reschedule: "

#: Behaviour Iker chose for both surfaces, which the switch brings to MCP.
EXPECTED_DIFFERENCES = {
    # An edit is refused once ANY platform reports the post live (the web
    # rule). The agent only refused `status == "published"`.
    "published_rule",
}


# ---------------------------------------------------------------------------
# The store: `{"__ts": iso}` is a timestamp.
# ---------------------------------------------------------------------------


def _load(value):
    if isinstance(value, dict):
        if set(value) == {"__ts"}:
            return datetime.fromisoformat(value["__ts"].replace("Z", "+00:00"))
        return {k: _load(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_load(v) for v in value]
    return value


def _dump(value):
    if isinstance(value, datetime):
        when = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return {"__ts": when.astimezone(timezone.utc).isoformat()}
    if isinstance(value, dict):
        if set(value) == {"__ts"}:
            return _dump(_load(value))
        return {k: _dump(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_dump(v) for v in value]
    return value


def _comparable(doc):
    """A post as both sides leave it: the write time is the clock's, not the edit's."""
    return {k: v for k, v in _dump(doc).items() if k != "updatedAt"}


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


def _apply(doc, fields):
    for path, value in fields.items():
        *parents, leaf = path.split(".")
        node = doc
        for part in parents:
            node = node.setdefault(part, {})
        if value is DELETE_FIELD:
            node.pop(leaf, None)
        elif value is SERVER_TIMESTAMP:
            node[leaf] = NOW
        else:
            node[leaf] = copy.deepcopy(value)


class _Db:
    def __init__(self):
        store = _load(copy.deepcopy(STORE))
        self.posts = store["posts"]
        self.accounts = store["accounts"]
        self.media = store["media"]

    def collection(self, name):
        if name == "media":
            return _Query(self.media)
        rows = {"posts": self.posts, "social_accounts": self.accounts}[name]

        class _Doc:
            def __init__(self, doc_id):
                self.doc_id = doc_id

            def get(self):
                return _Snap(self.doc_id, rows.get(self.doc_id))

            def update(self, fields):
                assert name == "posts", name
                _apply(rows[self.doc_id], fields)

        return SimpleNamespace(document=_Doc)


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


class _Clock(datetime):
    @classmethod
    def now(cls, tz=None):
        return NOW if tz else NOW.replace(tzinfo=None)


def _boards(workspace_id, account_id):
    assert workspace_id == WID
    return {"boards": [{**b, "description": ""} for b in STORE["pinterestBoards"].get(account_id) or []]}


def _create_board(workspace_id, account_id, name):
    assert workspace_id == WID
    answer = STORE["boardCreate"][name]
    if "board" in answer:
        return {"board": {**answer["board"], "description": ""}}
    # What the pinterest-boards/create route answered when Pinterest refused.
    raise nextjs_client.InternalRefusal({
        "error": "pinterest_board_create_failed",
        "message": f"Pinterest did not create the board: {answer['message']}",
        "reconnect": False,
    })


@pytest.fixture
def env(monkeypatch):
    db = _Db()
    state = SimpleNamespace(db=db, case=None, old_calls=[])
    monkeypatch.setattr(firestore_posts, "get_db", lambda: db)
    monkeypatch.setattr(firestore_accounts, "get_db", lambda: db)
    monkeypatch.setattr(firebase_storage, "ensure_firebase_token", lambda url: url)
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "datetime", _Clock)

    async def _stamp(result, wid):
        assert wid == WID
        return {**result, "stamped": True}

    monkeypatch.setattr(server, "_stamp_connections", _stamp)

    async def _health(wid, account_id):
        assert wid == WID
        return copy.deepcopy(STORE["health"].get(account_id, []))

    monkeypatch.setattr(server, "_check_account_health", _health)
    monkeypatch.setattr(nextjs_client, "list_pinterest_boards", _boards)
    monkeypatch.setattr(nextjs_client, "create_pinterest_board", _create_board)

    # The old schedule-post / unschedule-post routes, as the switch-off path
    # called them. A refusal the route recorded for this case is what they said.
    def _schedule(workspace_id, post_id, scheduled_for):
        assert workspace_id == WID
        state.old_calls.append(("schedule", post_id, scheduled_for))
        refused = ((state.case.get("expected") or {}).get("body") or {}).get("refused")
        if refused:
            message = refused.get("error", "")
            if message.startswith(RESCHEDULE_PREFIX):
                raise nextjs_client.InternalServerError(message[len(RESCHEDULE_PREFIX):], 400)
            raise nextjs_client.InternalRefusal({k: v for k, v in refused.items() if k not in ("postId", "stamped")})
        when = datetime.fromisoformat(scheduled_for.replace("Z", "+00:00"))
        _apply(db.posts[post_id], {
            "status": "scheduled",
            "scheduledFor": when if when.tzinfo else when.replace(tzinfo=timezone.utc),
            "workspaceId": WID,
            "ownerId": db.posts[post_id]["ownerId"],
            "updatedAt": NOW,
            "cloudTaskName": "tasks/new",
        })
        return {"success": True}

    def _unschedule(workspace_id, post_id):
        assert workspace_id == WID
        state.old_calls.append(("unschedule", post_id))
        _apply(db.posts[post_id], {"status": "draft", "updatedAt": NOW, "cloudTaskName": DELETE_FIELD})
        return {"success": True}

    monkeypatch.setattr(nextjs_client, "schedule_post", _schedule)
    monkeypatch.setattr(nextjs_client, "unschedule_post", _unschedule)
    context.set_user_context(ACTOR, ["read", "write", "publish"])
    return state


@pytest.fixture
def route(monkeypatch, env):
    """`_call` for the update-post route answering what the TS answered for the case."""
    state = SimpleNamespace(calls=[])

    def _call(url, payload, *, timeout=30):
        assert url.endswith(f"/api/internal/workspace/{WID}/update-post"), url
        assert timeout == 20
        state.calls.append(payload)
        case = env.case
        if RECORD:
            case["request"] = payload
        assert payload == case["request"]
        expected = case.get("expected")
        if expected is None:
            raise RuntimeError("not recorded yet: run internal-update-post.test.ts with UPDATE_CONTRACT_WRITE=1")
        if expected["status"] >= 400:
            message = (expected["body"] or {}).get("error")
            if expected["status"] >= 500:
                raise nextjs_client.InternalServerError(message, expected["status"])
            raise nextjs_client.InternalRefusal(copy.deepcopy(expected["body"]))
        # The post as the route left it.
        env.db.posts[payload["postId"]] = _load(copy.deepcopy(expected["post"]))
        env.db.posts[payload["postId"]]["updatedAt"] = NOW
        return copy.deepcopy(expected["body"])

    monkeypatch.setattr(nextjs_client, "_call", _call)
    return state


async def _run(case):
    return await server.update_post_tool(**copy.deepcopy(case["args"]))


@pytest.mark.parametrize("name", sorted(CASES))
async def test_results_are_unchanged_by_the_switch(name, env, route, monkeypatch):
    case = CASES[name]
    env.case = case
    post_id = case["args"]["post_id"]

    monkeypatch.setattr(server, "UPDATE_WRITES_VIA_NEXT", False)
    off = await _run(case)
    off_post = _comparable(env.db.posts[post_id])
    assert route.calls == []

    env.db.__init__()
    monkeypatch.setattr(server, "UPDATE_WRITES_VIA_NEXT", True)
    if RECORD:
        try:
            await _run(case)
        finally:
            FIXTURE_PATH.write_text(json.dumps(FIXTURE, indent=2, ensure_ascii=False) + "\n")
        pytest.skip("recorded the request")
    env.old_calls.clear()
    on = await _run(case)
    on_post = _comparable(env.db.posts[post_id])

    # One call to the route, or none when the tool refused the input itself;
    # never the old schedule / unschedule routes.
    assert len(route.calls) == (1 if case.get("request") else 0)
    assert env.old_calls == []

    if "published_rule" in case.get("differences", []):
        assert off["success"] is True
        assert on == {
            "error": "post_already_published",
            "message": server._published_post_refusal({"status": "published"}, post_id)["message"],
            "postId": post_id,
        }
        assert on_post == _comparable(STORE["posts"][post_id])
        return

    assert on == off
    assert on_post == off_post


def test_every_case_was_recorded():
    assert [c["name"] for c in FIXTURE["cases"] if c.get("request") and "expected" not in c] == []
    # Some cases never reach the route: the tool refused their input first.
    assert sum(1 for c in FIXTURE["cases"] if c.get("request")) >= 35


def test_differences_name_known_rules():
    named = {d for c in FIXTURE["cases"] for d in c.get("differences", [])}
    assert named == EXPECTED_DIFFERENCES


def test_the_switch_ships_off():
    assert server.UPDATE_WRITES_VIA_NEXT is False


# ---------------------------------------------------------------------------
# Failures with the switch on
# ---------------------------------------------------------------------------


@pytest.fixture
def switched_on(env, monkeypatch):
    monkeypatch.setattr(server, "UPDATE_WRITES_VIA_NEXT", True)
    return env


def _raising(exc):
    def _update(*_a, **_k):
        raise exc

    return _update


def _records(caplog):
    return [r for r in caplog.records if r.name.startswith("app.") and r.levelno >= logging.ERROR]


async def test_a_5xx_from_the_route_is_logged_without_exc_info(switched_on, monkeypatch, caplog):
    monkeypatch.setattr(
        nextjs_client, "update_post", _raising(nextjs_client.InternalServerError("Failed to update post.", 500))
    )
    caplog.set_level(logging.ERROR)
    assert await server.update_post_tool(post_id="p_x_draft", text="hi") == {"error": "Failed to update post."}
    records = _records(caplog)
    assert len(records) == 1
    assert records[0].exc_info is None


async def test_a_schedule_failure_after_the_write_says_so(switched_on, monkeypatch, caplog):
    message = "Updated other fields but failed to reschedule: Failed to schedule post"
    monkeypatch.setattr(nextjs_client, "update_post", _raising(nextjs_client.InternalServerError(message, 500)))
    caplog.set_level(logging.ERROR)
    result = await server.update_post_tool(post_id="p_x_draft", status="scheduled", scheduled_for="2026-11-05T10:00:00Z")
    assert result == {"error": message}
    assert all(r.exc_info is None for r in _records(caplog))


async def test_a_transport_failure_keeps_its_exception(switched_on, monkeypatch, caplog):
    monkeypatch.setattr(nextjs_client, "update_post", _raising(httpx.ConnectError("refused")))
    caplog.set_level(logging.ERROR)
    assert await server.update_post_tool(post_id="p_x_draft", text="hi") == {"error": "Failed to update post."}
    records = _records(caplog)
    assert len(records) == 1
    assert records[0].exc_info


async def test_a_coded_refusal_is_the_result(switched_on, monkeypatch):
    refusal = {"error": "invalid_arguments", "message": "postId is required."}
    monkeypatch.setattr(nextjs_client, "update_post", _raising(nextjs_client.InternalRefusal(refusal)))
    assert await server.update_post_tool(post_id="p_x_draft", text="hi") == {**refusal, "postId": "p_x_draft"}


async def test_the_publish_scope_is_still_decided_before_the_call(switched_on, monkeypatch):
    calls: list = []
    monkeypatch.setattr(nextjs_client, "update_post", lambda *a, **k: calls.append(k) or {})
    context.set_user_context(ACTOR, ["read", "write"])
    with pytest.raises(Exception):
        await server.update_post_tool(post_id="p_x_draft", status="scheduled", scheduled_for="2026-11-05T10:00:00Z")
    assert calls == []


async def test_a_naive_time_is_sent_as_utc(switched_on, monkeypatch):
    sent: dict = {}

    def _update(_wid, _pid, **kwargs):
        sent.update(kwargs)
        return {"refused": {"error": "x"}}

    monkeypatch.setattr(nextjs_client, "update_post", _update)
    await server.update_post_tool(post_id="p_x_draft", scheduled_for="2026-11-05T10:00:00")
    assert sent["scheduledFor"] == "2026-11-05T10:00:00+00:00"
    assert sent["status"] == "scheduled"


def test_route_codes_are_expected():
    from app.analytics import mcp_results

    codes = (
        "post_already_published", "post_not_editable", "schedule_in_past", "schedule_too_far",
        "invalid_scheduled_for", "scheduled_time_required", "invalid_arguments",
        "unknown_pinterest_board", "pinterest_board_create_failed", "tiktok_settings_need_the_creator",
        "post_quota_exceeded", "daily_cap_reached", "schedule_queue_full", "duplicate_post",
        "posting_too_close", "over_character_limit", "media_required", "unsupported_media",
        "video_too_long", "text_required", "tiktok_privacy_required",
    )
    assert [c for c in codes if c not in mcp_results._EXPECTED_CODES] == []
