"""Draft writes through the Next.js `drafts` route give the same tool results.

`DRAFT_WRITES_VIA_NEXT` moves `create_post` (with its `variants`) and
`create_campaign` from `_draft_one_post`'s Firestore write to `createPosts` in
Next.js. It ships OFF; this file proves flipping it changes nothing the model
sees except the bugs PR 0 found, fixed in the TS on purpose.

`test/fixtures/drafts-contract.json` holds a store, the cases, the request the
tools send with the switch on (`request`, written here with
`DRAFTS_CONTRACT_WRITE=1`) and what the route answered (`expected`, written by
`test/unit/internal-drafts.test.ts`). Every case runs twice:

* switch OFF, through the real Python on an in-memory copy of the store;
* switch ON, with the route answering its recorded response.

The two tool results must be identical once post ids are lined up, except
the keys a case's `differences` name (`EXPECTED_DIFFERENCES`). The documents
the Python wrote must equal the ones the TS wrote.
"""

from __future__ import annotations

import copy
import json
import logging
import os
import re
import uuid as uuid_module
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from app.firestore import posts as firestore_posts
from app.firestore import social_accounts as firestore_accounts
from app.mcp import context, nextjs_client, server

FIXTURE_PATH = Path(__file__).resolve().parents[3] / "test/fixtures/drafts-contract.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text())
CASES = {c["name"]: c for c in FIXTURE["cases"]}
STORE = FIXTURE["store"]
WID = FIXTURE["workspaceId"]
OWNER = FIXTURE["ownerId"]
RECORD = os.environ.get("DRAFTS_CONTRACT_WRITE") == "1"

#: The result keys each fixed bug may change, and must: anything else that
#: differs between the two switch states fails the test.
EXPECTED_DIFFERENCES = {
    # Bug 1: a draft classifies an extension-less library URL by its recorded
    # type, as dispatch does, so a library video no longer reads as missing.
    "bug1": ("mediaRequired",),
    # Bug 4: YouTube's derived title follows the composer (UTF-16, trim()).
    "bug4": ("derivedTitle",),
    # Bug 5: a LinkedIn mention is tagged only by a whole alias, not a prefix.
    "bug5": ("mentions",),
}


# ---------------------------------------------------------------------------
# In-memory Firestore: social_accounts reads, the posts add, media lookups.
# ---------------------------------------------------------------------------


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
        def ok(data):
            for field, op, value in self._filters:
                if op == "in" and data.get(field) not in value:
                    return False
                if op == "==" and data.get(field) != value:
                    return False
            return True

        return [_Snap(row["id"], row) for row in self._rows if ok(row)]


class _Collection:
    def __init__(self, db, name):
        self._db = db
        self._name = name

    def document(self, doc_id):
        assert self._name == "social_accounts", self._name
        return SimpleNamespace(get=lambda: _Snap(doc_id, self._db.accounts.get(doc_id)))

    def add(self, data):
        assert self._name == "posts"
        self._db.written.append(copy.deepcopy(data))
        return None, SimpleNamespace(id=f"py-{len(self._db.written)}")

    def where(self, *, filter):  # noqa: A002
        assert self._name == "media"
        return _Query(self._db.media).where(filter=filter)


class _Db:
    def __init__(self):
        store = copy.deepcopy(STORE)
        self.accounts = store["accounts"]
        self.media = store["media"]
        self.written: list[dict] = []

    def collection(self, name):
        return _Collection(self, name)


def _async(value):
    async def _inner(*_args, **_kwargs):
        return value

    return _inner


def _boards(workspace_id, account_id):
    assert workspace_id == WID
    boards = STORE["pinterestBoards"].get(account_id)
    if boards == "auth":
        # What the pinterest-boards route answers when Pinterest refuses the token.
        raise nextjs_client.InternalRefusal({
            "error": "pinterest_boards_unavailable",
            "message": "Pinterest did not accept this account’s token. The user needs to reconnect Pinterest.",
            "reconnect": True,
        })
    return {"boards": [{**b, "description": ""} for b in boards or []]}


def _company(workspace_id, account_id, ref):
    assert workspace_id == WID
    answer = STORE["linkedinCompanies"].get(ref) or {
        "error": "linkedin_company_not_found",
        "message": "LinkedIn has no Page at that address.",
    }
    if "company" in answer:
        return {"company": answer["company"]}
    raise nextjs_client.InternalRefusal({"ok": False, **{k: v for k, v in answer.items() if k != "status"}})


class _Uuids:
    """`uuid.uuid4` in a fixed sequence, so campaign and request ids repeat."""

    def __init__(self):
        self.n = 0

    def uuid4(self):
        self.n += 1
        return uuid_module.UUID(int=self.n)


@pytest.fixture
def env(monkeypatch):
    db = _Db()
    events: list[dict] = []
    uuids = _Uuids()
    monkeypatch.setattr(firestore_posts, "get_db", lambda: db)
    monkeypatch.setattr(firestore_accounts, "get_db", lambda: db)
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(server, "_stamp_connections", lambda result, _wid: _async(result)())

    async def _health(wid, account_id):
        assert wid == WID
        return copy.deepcopy(STORE["health"].get(account_id, []))

    monkeypatch.setattr(server, "_check_account_health", _health)

    async def _capture(**kwargs):
        events.append(kwargs)

    monkeypatch.setattr(server.analytics, "capture_async", _capture)
    monkeypatch.setattr(nextjs_client, "list_pinterest_boards", _boards)
    monkeypatch.setattr(nextjs_client, "find_linkedin_company", _company)
    monkeypatch.setattr(server, "uuid", uuids)
    context.set_user_context(OWNER, ["read", "write"])
    return SimpleNamespace(db=db, events=events, uuids=uuids)


@pytest.fixture
def route(monkeypatch):
    """`_call` for the drafts route answering what the TS answered for the case."""
    state = SimpleNamespace(case=None, calls=[])

    def _call(url, payload, *, timeout=30):
        assert url.endswith(f"/api/internal/workspace/{WID}/drafts"), url
        assert timeout == 20
        state.calls.append(payload)
        case = state.case
        if RECORD:
            case["request"] = payload
        assert payload == case["request"]
        expected = case.get("expected")
        if expected is None:
            raise RuntimeError("not recorded yet: run internal-drafts.test.ts with DRAFTS_CONTRACT_WRITE=1")
        if expected["status"] >= 400:
            raise nextjs_client.InternalRefusal(copy.deepcopy(expected["body"]))
        return copy.deepcopy(expected["body"])

    monkeypatch.setattr(nextjs_client, "_call", _call)
    return state


async def _run(case):
    args = copy.deepcopy(case["args"])
    if case["tool"] == "create_post":
        return await server.create_post(**args)
    return await server.create_campaign(**args)


def _post_ids(value, out):
    if isinstance(value, dict):
        if isinstance(value.get("postId"), str):
            out.append(value["postId"])
        for v in value.values():
            _post_ids(v, out)
    elif isinstance(value, list):
        for v in value:
            _post_ids(v, out)
    return out


def _normalized(result):
    """The result with each post id replaced by its order of appearance."""
    text = json.dumps(result, sort_keys=True, ensure_ascii=False)
    for n, post_id in enumerate(dict.fromkeys(_post_ids(result, [])), start=1):
        text = re.sub(rf"\b{re.escape(post_id)}\b", f"<post-{n}>", text)
    return json.loads(text)


def _without(value, keys):
    if isinstance(value, dict):
        return {k: _without(v, keys) for k, v in value.items() if k not in keys}
    if isinstance(value, list):
        return [_without(v, keys) for v in value]
    return value


def _iso(value):
    if isinstance(value, datetime):
        when = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    else:
        when = datetime.fromisoformat(str(value))
    return when.astimezone(timezone.utc).isoformat()


def _python_doc(doc, case):
    doc = {k: v for k, v in doc.items() if k not in ("createdAt", "updatedAt")}
    if "scheduled_for" in case["args"]:
        doc["scheduledFor"] = _iso(doc["scheduledFor"])
    else:
        doc.pop("scheduledFor")
    return doc


def _ts_doc(doc, case):
    doc = {k: v for k, v in doc.items() if k not in ("createdAt", "updatedAt")}
    # The one field createPosts adds: every draft it writes says how it would send.
    assert doc.pop("publishTrigger") == "scheduled"
    if "scheduled_for" in case["args"]:
        doc["scheduledFor"] = _iso(doc["scheduledFor"]["__timestamp"])
    else:
        assert doc.pop("scheduledFor") == "now"
    return doc


@pytest.mark.parametrize("name", sorted(CASES))
async def test_results_are_unchanged_by_the_switch(name, env, route, monkeypatch):
    case = CASES[name]
    route.case = case

    monkeypatch.setattr(server, "DRAFT_WRITES_VIA_NEXT", False)
    env.uuids.n = 0
    off = await _run(case)
    python_writes = list(env.db.written)
    python_events = list(env.events)
    assert route.calls == []

    monkeypatch.setattr(server, "DRAFT_WRITES_VIA_NEXT", True)
    env.uuids.n = 0
    env.db.written.clear()
    env.events.clear()
    if RECORD:
        try:
            await _run(case)
        finally:
            FIXTURE_PATH.write_text(json.dumps(FIXTURE, indent=2, ensure_ascii=False) + "\n")
        pytest.skip("recorded the request")
    on = await _run(case)

    # Nothing is written or counted by the agent once Next writes.
    assert env.db.written == []
    assert env.events == []
    # The route is called once per tool call, or not at all when the tool
    # refused the input itself.
    assert len(route.calls) <= 1

    off_n, on_n = _normalized(off), _normalized(on)
    keys = tuple(k for bug in case.get("differences", []) for k in EXPECTED_DIFFERENCES[bug])
    if keys:
        # The fix shows, and nothing else moves.
        assert off_n != on_n
        assert _without(off_n, keys) == _without(on_n, keys)
    else:
        assert off_n == on_n

    expected = case.get("expected") or {}
    ts_writes = [_ts_doc(d, case) for d in expected.get("writes", [])]
    assert ts_writes == [_python_doc(d, case) for d in python_writes]
    # And one `post_created` per draft, from the TS now, with the same properties.
    python_created = [
        {k: v for k, v in e["properties"].items() if k != "post_id"}
        for e in python_events
        if e["event"] == "post_created"
    ]
    assert expected.get("postCreated", []) == python_created
    assert all(set(e["set_once_properties"]) == {"first_post_at"} for e in python_events)


def test_every_case_was_recorded():
    missing = [c["name"] for c in FIXTURE["cases"] if "expected" not in c]
    assert missing == []
    # Some cases never reach the route: the tool refused their input first.
    assert sum(1 for c in FIXTURE["cases"] if c.get("request")) >= 40


def test_differences_name_known_bugs():
    for case in FIXTURE["cases"]:
        assert set(case.get("differences", [])) <= set(EXPECTED_DIFFERENCES)
    assert {b for c in FIXTURE["cases"] for b in c.get("differences", [])} == set(EXPECTED_DIFFERENCES)


def test_the_switch_ships_off():
    assert server.DRAFT_WRITES_VIA_NEXT is False


# ---------------------------------------------------------------------------
# Failures with the switch on
# ---------------------------------------------------------------------------


@pytest.fixture
def switched_on(env, monkeypatch):
    monkeypatch.setattr(server, "DRAFT_WRITES_VIA_NEXT", True)
    return env


def _raising(exc):
    def _create(*_a, **_k):
        raise exc

    return _create


def _records(caplog):
    return [r for r in caplog.records if r.name.startswith("app.") and r.levelno >= logging.ERROR]


async def test_a_5xx_from_the_route_is_logged_without_exc_info(switched_on, monkeypatch, caplog):
    monkeypatch.setattr(
        nextjs_client, "create_drafts", _raising(nextjs_client.InternalServerError("Failed to create drafts", 500))
    )
    caplog.set_level(logging.ERROR)

    assert await server.create_post(account_id="acc_x", text="hi") == {"error": "Failed to create post."}
    campaign = await server.create_campaign(variants=[{"account_id": "acc_x", "text": "a"}, {"account_id": "acc_li", "text": "b"}])
    assert campaign["error"] == "No posts were created."
    assert [r["error"] for r in campaign["posts"]] == ["Failed to create post.", "Failed to create post."]

    records = _records(caplog)
    assert len(records) == 2
    assert all(r.exc_info is None for r in records)


async def test_a_transport_failure_keeps_its_exception(switched_on, monkeypatch, caplog):
    monkeypatch.setattr(nextjs_client, "create_drafts", _raising(httpx.ConnectError("refused")))
    caplog.set_level(logging.ERROR)

    assert await server.create_post(account_id="acc_x", text="hi") == {"error": "Failed to create post."}
    records = _records(caplog)
    assert len(records) == 1
    assert records[0].exc_info


async def test_a_coded_refusal_is_the_result(switched_on, monkeypatch):
    refusal = {"error": "too_many_posts", "message": "A campaign covers at most 10 accounts."}
    monkeypatch.setattr(nextjs_client, "create_drafts", _raising(nextjs_client.InternalRefusal(refusal)))
    assert await server.create_post(account_id="acc_x", text="hi") == refusal


async def test_each_tool_call_sends_its_own_request_id(switched_on, monkeypatch):
    seen: list[str] = []

    def _create(_wid, drafts, **kwargs):
        seen.append(kwargs["request_id"])
        return {"createdCount": 0, "posts": [{"status": "rejected", "accountId": d["accountId"], "error": "x"} for d in drafts]}

    monkeypatch.setattr(nextjs_client, "create_drafts", _create)
    await server.create_post(account_id="acc_x", text="hi")
    await server.create_post(account_id="acc_x", text="hi")
    assert len(set(seen)) == 2


async def test_a_naive_proposed_time_is_sent_as_utc(switched_on, monkeypatch):
    sent: dict = {}

    def _create(_wid, drafts, **kwargs):
        sent.update(kwargs)
        return {"createdCount": 0, "posts": [{"status": "rejected", "accountId": "acc_x", "error": "x"}]}

    monkeypatch.setattr(nextjs_client, "create_drafts", _create)
    await server.create_post(account_id="acc_x", text="hi", scheduled_for="2026-11-02T10:00:00")
    assert sent["scheduled_for"] == "2026-11-02T10:00:00+00:00"


def test_route_codes_are_expected():
    from app.analytics import mcp_results

    codes = (
        "media_not_in_library", "too_many_posts", "invalid_arguments", "too_many_variants",
        "invalid_instagram_tag", "linkedin_company_wrong_platform", "linkedin_company_not_in_text",
        "linkedin_company_invalid", "linkedin_company_not_found", "linkedin_company_lookup_failed",
        "tiktok_settings_need_the_creator", "unknown_pinterest_board", "pinterest_board_required",
        "duplicate_post", "posting_too_close",
    )
    assert [c for c in codes if c not in mcp_results._EXPECTED_CODES] == []
