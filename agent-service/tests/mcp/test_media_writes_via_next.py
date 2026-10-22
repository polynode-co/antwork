"""Media writes through the Next.js `post-media` route give the same tool results.

`MEDIA_WRITES_VIA_NEXT` moves `attach_media`, every `add_media` source and the
upload ticket from the Firestore helpers here to `attachMedia` in Next.js.
It ships OFF; this file proves flipping it changes nothing the model sees.

`test/fixtures/post-media-contract.json` holds a Firestore store, the cases,
and what the route answered for each (written by
`test/unit/internal-post-media.test.ts` from the TS). Every case runs twice:

* switch OFF, through the real Python helpers on an in-memory copy of the store;
* switch ON, with `nextjs_client.attach_media` answering the route's recorded
  response.

Both tool results must be identical, and the writes the Python made must equal
the writes the TS made. The exception is a case naming a bug the TS fixes
(`differences`, `EXPECTED_DIFFERENCES`): its blocker must differ, and only it.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from google.api_core.datetime_helpers import DatetimeWithNanoseconds
from google.cloud.firestore_v1 import SERVER_TIMESTAMP, ArrayUnion

from app.firestore import posts as firestore_posts
from app.mcp import context, nextjs_client, server

FIXTURE = json.loads(
    (Path(__file__).resolve().parents[3] / "test/fixtures/post-media-contract.json").read_text()
)
CASES = {c["name"]: c for c in FIXTURE["cases"]}
ACTOR = "u1"

#: The result keys each fixed bug may change, and must.
EXPECTED_DIFFERENCES = {
    # Bug 1 (PR 0): the blocker classifies an extension-less library URL by its
    # recorded type, as the draft and dispatch checks do. The Python read the
    # extension only, so a library video on TikTok read as `media_required`.
    "bug1": ("publishBlocker", "publishBlockers"),
}


def _without(value, keys):
    if isinstance(value, dict):
        return {k: _without(v, keys) for k, v in value.items() if k not in keys}
    if isinstance(value, list):
        return [_without(v, keys) for v in value]
    return value


# ---------------------------------------------------------------------------
# In-memory Firestore: the calls get_post_by_id, attach/append_media_to_post,
# get_media_types_by_url and find_media_reuse_on_account make.
# ---------------------------------------------------------------------------


def _hydrate(value):
    if isinstance(value, list):
        return [_hydrate(v) for v in value]
    if isinstance(value, dict):
        if "__timestamp" in value:
            return DatetimeWithNanoseconds.from_rfc3339(value["__timestamp"])
        return {k: _hydrate(v) for k, v in value.items()}
    return value


class _Snap:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return _hydrate(json.loads(json.dumps(self._data))) if self._data is not None else None


class _Query:
    def __init__(self, rows, filters=()):
        self._rows = rows
        self._filters = list(filters)

    def where(self, *, filter):  # noqa: A002 — the Firestore keyword
        return _Query(self._rows, [*self._filters, (filter.field_path, filter.op_string, filter.value)])

    def stream(self):
        def ok(data):
            for field, op, value in self._filters:
                if op == "in" and data.get(field) not in value:
                    return False
                if op == "==" and data.get(field) != value:
                    return False
            return True

        return [_Snap(i, d) for i, d in sorted(self._rows.items()) if ok(d)]


class _PostRef:
    def __init__(self, db, doc_id):
        self._db = db
        self._id = doc_id

    def get(self):
        return _Snap(self._id, self._db.posts.get(self._id))

    def update(self, fields):
        post = self._db.posts[self._id]
        for key, value in fields.items():
            if key == "content.mediaUrls":
                content = post.setdefault("content", {})
                current = list(content.get("mediaUrls") or [])
                if isinstance(value, ArrayUnion):
                    for u in value.values:
                        if u not in current:
                            current.append(u)
                    content["mediaUrls"] = current
                else:
                    content["mediaUrls"] = list(value)
            else:
                post[key] = value
        self._db.written.add(self._id)


class _Collection:
    def __init__(self, db, name):
        self._db = db
        self._name = name

    def document(self, doc_id):
        assert self._name == "posts"
        return _PostRef(self._db, doc_id)

    def where(self, *, filter):  # noqa: A002
        rows = self._db.posts if self._name == "posts" else {m["id"]: m for m in self._db.media}
        return _Query(rows).where(filter=filter)


class _Db:
    def __init__(self):
        store = json.loads(json.dumps(FIXTURE["store"]))
        self.posts = store["posts"]
        self.media = store["media"]
        self.written: set[str] = set()

    def collection(self, name):
        return _Collection(self, name)

    def writes(self):
        out = {}
        for pid in sorted(self.written):
            post = self.posts[pid]
            assert post["updatedAt"] is SERVER_TIMESTAMP
            out[pid] = {"mediaUrls": post["content"]["mediaUrls"], "updatedBy": post["updatedBy"]}
        return out


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


@pytest.fixture
def db(monkeypatch):
    fake = _Db()
    monkeypatch.setattr(firestore_posts, "get_db", lambda: fake)
    monkeypatch.setattr(server, "resolve_workspace_id", _async("ws1"))
    monkeypatch.setattr(server, "_stamp_connections", lambda result, _wid: _async(result)())
    context.set_user_context(ACTOR, ["read", "write"])
    return fake


@pytest.fixture
def route(monkeypatch):
    """`nextjs_client.attach_media` answering what the TS answered for the case."""
    calls: list[dict] = []

    def _attach(workspace_id, post_ids, media_urls, *, mode, actor_id):
        calls.append({"wid": workspace_id, "postIds": post_ids, "mediaUrls": media_urls, "mode": mode, "actor": actor_id})
        for case in FIXTURE["cases"]:
            req = case["request"]
            if (req["postIds"], req["mediaUrls"], req["mode"]) == (post_ids, media_urls, mode):
                assert workspace_id == case["workspaceId"]
                assert actor_id == req["actorId"]
                expected = case["expected"]
                if expected["status"] >= 400:
                    raise nextjs_client.InternalRefusal(expected["body"])
                return json.loads(json.dumps(expected["body"]))
        raise AssertionError(f"no fixture case for {post_ids} {media_urls} {mode}")

    monkeypatch.setattr(nextjs_client, "attach_media", _attach)
    return calls


async def _run(case):
    req = case["request"]
    if req["mode"] == "replace":
        (post_id,) = req["postIds"]
        return await server.attach_media(post_id=post_id, media_urls=req["mediaUrls"])
    return await server._attach_to_posts(
        case["workspaceId"], req["mediaUrls"], req["postIds"], updated_by=req["actorId"]
    )


@pytest.mark.parametrize("name", sorted(CASES))
async def test_results_are_unchanged_by_the_switch(name, db, route, monkeypatch):
    case = CASES[name]

    monkeypatch.setattr(server, "MEDIA_WRITES_VIA_NEXT", False)
    off = await _run(case)
    python_writes = db.writes()
    assert route == []

    monkeypatch.setattr(server, "MEDIA_WRITES_VIA_NEXT", True)
    on = await _run(case)

    keys = tuple(k for bug in case.get("differences", []) for k in EXPECTED_DIFFERENCES[bug])
    if keys:
        # The fix shows, and nothing else moves.
        assert on != off
        assert _without(on, keys) == _without(off, keys)
    else:
        assert on == off
    assert len(route) == 1
    # And the TS wrote what the Python wrote.
    assert case["expected"]["writes"] == python_writes


def test_differences_name_known_bugs():
    named = {b for c in FIXTURE["cases"] for b in c.get("differences", [])}
    assert named == set(EXPECTED_DIFFERENCES)


def test_every_case_was_recorded_from_the_ts():
    assert all("expected" in c for c in FIXTURE["cases"])
    assert {c["request"]["mode"] for c in FIXTURE["cases"]} == {"append", "replace"}


def test_the_switch_ships_off():
    assert server.MEDIA_WRITES_VIA_NEXT is False


# ---------------------------------------------------------------------------
# Failures with the switch on
# ---------------------------------------------------------------------------


def _raising(exc):
    def _attach(*_a, **_k):
        raise exc

    return _attach


@pytest.fixture
def switched_on(db, monkeypatch):
    monkeypatch.setattr(server, "MEDIA_WRITES_VIA_NEXT", True)


def _records(caplog):
    return [r for r in caplog.records if r.name.startswith("app.") and r.levelno >= logging.ERROR]


async def test_a_5xx_from_the_route_is_logged_without_exc_info(switched_on, monkeypatch, caplog):
    monkeypatch.setattr(
        nextjs_client, "attach_media", _raising(nextjs_client.InternalServerError("Failed to attach media", 500))
    )
    caplog.set_level(logging.ERROR)

    assert await server.attach_media(post_id="p_x", media_urls=["https://x/a.jpg"]) == {
        "error": "Failed to attach media to post p_x."
    }
    appended = await server._attach_to_posts("ws1", ["https://x/a.jpg"], ["p_x", "p_tt"], updated_by=ACTOR)
    assert appended["attached"] == []
    assert [m["postId"] for m in appended["notAttached"]] == ["p_x", "p_tt"]
    assert {m["reason"] for m in appended["notAttached"]} == {"attach_failed"}

    records = _records(caplog)
    assert len(records) == 2
    assert all(r.exc_info is None for r in records)


async def test_a_transport_failure_keeps_its_exception(switched_on, monkeypatch, caplog):
    monkeypatch.setattr(nextjs_client, "attach_media", _raising(httpx.ConnectError("refused")))
    caplog.set_level(logging.ERROR)

    assert await server.attach_media(post_id="p_x", media_urls=["https://x/a.jpg"]) == {
        "error": "Failed to attach media to post p_x."
    }
    appended = await server._attach_to_posts("ws1", ["https://x/a.jpg"], ["p_x"], updated_by=ACTOR)
    assert appended["notAttached"][0]["reason"] == "attach_failed"

    records = _records(caplog)
    assert len(records) == 2
    assert all(r.exc_info for r in records)


async def test_no_targets_makes_no_call(switched_on, route):
    assert await server._attach_to_posts("ws1", ["https://x/a.jpg"], [], updated_by=ACTOR) == {
        "attached": [],
        "notAttached": [],
        "publishBlockers": {},
    }
    assert route == []


async def test_an_unresolved_workspace_is_post_not_found_without_a_call(switched_on, route, monkeypatch):
    monkeypatch.setattr(server, "resolve_workspace_id", _async(None))
    assert await server.attach_media(post_id="p_x", media_urls=[]) == {"error": "Post not found."}
    assert route == []


async def test_the_upload_ticket_attaches_through_the_route_as_its_user(switched_on, monkeypatch):
    from app.uploads import router

    calls: list[dict] = []

    def _attach(workspace_id, post_ids, media_urls, *, mode, actor_id):
        calls.append({"wid": workspace_id, "postIds": post_ids, "mediaUrls": media_urls, "mode": mode, "actor": actor_id})
        return {"attached": post_ids, "notAttached": [], "publishBlockers": {}}

    monkeypatch.setattr(nextjs_client, "attach_media", _attach)
    monkeypatch.setattr(server, "_measure_video_duration", _async(None))
    monkeypatch.setattr(router, "register_media_record", lambda *_a, **_k: ("m9", "image"))
    ticket = SimpleNamespace(wid="ws1", uid="ticket-user", post_ids=("p_x", "p_tt"))

    response = await router._register_and_attach(ticket, "https://x/new.jpg", "image/jpeg", 10)

    assert calls == [
        {"wid": "ws1", "postIds": ["p_x", "p_tt"], "mediaUrls": ["https://x/new.jpg"], "mode": "append", "actor": "ticket-user"}
    ]
    body = json.loads(response.body)
    assert body["attached"] == ["p_x", "p_tt"]
    assert body["mediaId"] == "m9"


def test_route_codes_are_expected():
    from app.analytics import mcp_results

    for code in ("media_not_in_library", "too_many_posts", "invalid_arguments"):
        assert code in mcp_results._EXPECTED_CODES
