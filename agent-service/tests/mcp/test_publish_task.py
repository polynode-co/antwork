"""A publish still going out answers an MCP task (`app/mcp/tasks.py`, #3530 step 3).

Driven through the real `/mcp` middleware and session manager on both wire
revisions. The send and the reads are stubbed; `mcp_tasks` is an in-memory
stand-in for Firestore. What is under test: who gets a task, what `tasks/get`
answers while the posts are processing and once they land, and that everyone
else keeps today's `pending` answer.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

import anyio
import pytest

from app.analytics import mcp_sdk
from app.main import MCPRoutingMiddleware
from app.mcp import server, tasks

USER = {"userId": "user-1", "scopes": ["read", "write", "publish"], "clientId": None}
OTHER_USER = {**USER, "userId": "user-2"}
WID = "ws-1"
TASKS_CAPS = {"extensions": {tasks.EXTENSION_ID: {}}}
PENDING_NEXT_STEP = "Still publishing: it finishes on its own. Do not call publish_post again, and do not poll."


class _Doc:
    def __init__(self, store: dict, key: str, fail: bool):
        self._store, self._key, self._fail = store, key, fail

    def set(self, data):
        if self._fail:
            raise OSError("firestore unavailable")
        self._store[self._key] = dict(data)

    def get(self):
        data = self._store.get(self._key)
        return type("Snap", (), {"exists": data is not None, "to_dict": lambda _self: dict(data) if data else None})()


class _FakeDb:
    def __init__(self, fail: bool = False):
        self.docs: dict[str, dict] = {}
        self.fail = fail

    def collection(self, name):
        assert name == "mcp_tasks"
        db = self
        return type("Col", (), {"document": lambda _self, key: _Doc(db.docs, key, db.fail)})()


@pytest.fixture(autouse=True)
def _no_firestore_for_analytics(monkeypatch):
    monkeypatch.setattr(mcp_sdk, "_is_internal", lambda uid: False)


@pytest.fixture
def db(monkeypatch):
    fake = _FakeDb()
    monkeypatch.setattr(tasks, "get_db", lambda: fake)
    return fake


@pytest.fixture
def platform(monkeypatch):
    """The posts' live `platformStatus`, which the test moves along; sends stubbed."""
    # The publish worker writes a platform's entry once it lands: none yet is "still publishing".
    status: dict[str, dict[str, Any]] = {"p-vid": {}, "p-li": {}}

    async def resolve_wid(_workspace_id=None):
        return WID

    async def single_target(post_id, _workspace_id, preloaded=None):
        return {"id": post_id, "workspaceId": WID, "platform": "youtube"}, WID

    async def publish_single(post, wid, tiktok=None):
        return {
            "postId": post["id"],
            "platforms": {"youtube": {"status": "pending"}},
            "pending": True,
            "message": "Publish is still in progress; it finishes on its own.",
            "checkAfterSeconds": 40,
            "nextStep": PENDING_NEXT_STEP,
            "activeWorkspace": {"id": WID},
        }

    async def resolve_campaign_targets(wid, ids, campaign_id):
        posts = {
            "p-vid": {"id": "p-vid", "workspaceId": WID, "platform": "youtube"},
            "p-li": {"id": "p-li", "workspaceId": WID, "platform": "linkedin"},
        }
        return [posts[i] for i in ids], []

    async def queue_publish(wid, post_id, tiktok=None):
        return {"queued": True}

    async def wait(live, **_kw):
        return {
            "p-li": {"linkedin": {"status": "success", "publishedUrl": "https://linkedin.example/p-li"}},
            "p-vid": {},
        }

    async def passthrough(payload, *_a, **_k):
        return payload

    monkeypatch.setattr(server, "_resolve_wid", resolve_wid)
    monkeypatch.setattr(server, "_single_target", single_target)
    monkeypatch.setattr(server, "_publish_single", publish_single)
    monkeypatch.setattr(server, "_resolve_campaign_targets", resolve_campaign_targets)
    monkeypatch.setattr(server, "_queue_publish", queue_publish)
    monkeypatch.setattr(server, "_wait_for_campaign_completion", wait)
    monkeypatch.setattr(server, "_stamp_connections", passthrough)
    monkeypatch.setattr(server, "_with_first_publish_offers", passthrough)
    monkeypatch.setattr(
        server, "get_post_by_id", lambda pid: {"id": pid, "workspaceId": WID, "platformStatus": status.get(pid, {})}
    )
    return status


def _meta(caps: dict) -> dict:
    return {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": {"name": "claude-code", "version": "2.1.331"},
        "io.modelcontextprotocol/clientCapabilities": caps,
    }


def _call(arguments: dict, caps: dict | None = None, protocol: str = "2026-07-28") -> dict:
    params: dict[str, Any] = {"name": "publish_post", "arguments": arguments}
    if protocol == "2026-07-28":
        params["_meta"] = _meta(TASKS_CAPS if caps is None else caps)
    return {"jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": params}


def _task_request(method: str, task_id: str, caps: dict | None = None) -> dict:
    return {
        "jsonrpc": "2.0",
        "id": 10,
        "method": method,
        "params": {"taskId": task_id, "_meta": _meta(TASKS_CAPS if caps is None else caps)},
    }


def _scope(payload: dict, protocol: str) -> dict:
    headers = [
        (b"host", b"api.antwork.io"),
        (b"content-type", b"application/json"),
        (b"accept", b"application/json, text/event-stream"),
        (b"mcp-protocol-version", protocol.encode()),
    ]
    if protocol == "2026-07-28":
        params = payload["params"]
        name = params.get("name") or params.get("taskId") or ""
        headers += [(b"mcp-method", payload["method"].encode()), (b"mcp-name", name.encode())]
    return {
        "type": "http",
        "method": "POST",
        "path": "/mcp",
        "raw_path": b"/mcp",
        "root_path": "",
        "http_version": "1.1",
        "scheme": "https",
        "query_string": b"",
        "server": ("api.antwork.io", 443),
        "client": ("203.0.113.1", 1234),
        "headers": headers,
    }


async def _post(payload: dict, protocol: str = "2026-07-28", token: dict = USER) -> dict:
    from mcp.server.transport_security import TransportSecuritySettings

    server.mcp.streamable_http_app(
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    body = json.dumps(payload).encode()
    delivered = False

    async def receive():
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    out = {"body": b""}

    async def send(message):
        if message["type"] == "http.response.body":
            out["body"] += message.get("body", b"") or b""

    async with server.mcp.session_manager.run():
        with anyio.move_on_after(10):
            await MCPRoutingMiddleware(app=None)._handle_authenticated(_scope(payload, protocol), receive, send, token)
    return json.loads(out["body"])


def _tool_payload(result: dict) -> dict:
    structured = result.get("structuredContent")
    if isinstance(structured, dict):
        return structured.get("result", structured)
    return json.loads(result["content"][0]["text"])


async def _start(arguments: dict) -> dict:
    result = (await _post(_call(arguments)))["result"]
    assert result["resultType"] == "task", result
    return result


# --- a client with the extension ------------------------------------------


async def test_still_publishing_answers_a_stored_task(db, platform):
    handle = await _start({"post_id": "p-vid"})
    assert handle["status"] == "working"
    assert len(handle["taskId"]) <= 128
    assert handle["ttlMs"] == 3_600_000
    # checkAfterSeconds 40 asks for 40 s; held to the 30 s every client honours.
    assert handle["pollIntervalMs"] == 30_000
    stored = db.docs[handle["taskId"]]
    assert stored["uid"] == "user-1" and stored["pending"] == {"p-vid": "youtube"}
    assert stored["expireAt"] - stored["createdAt"] == timedelta(hours=1)


async def test_get_is_working_until_the_post_lands_then_returns_the_answer(db, platform):
    handle = await _start({"post_id": "p-vid"})
    working = (await _post(_task_request("tasks/get", handle["taskId"])))["result"]
    assert working["resultType"] == "complete"
    assert working["status"] == "working"
    assert "result" not in working

    platform["p-vid"] = {"youtube": {"status": "success", "publishedUrl": "https://youtube.example/v"}}
    done = (await _post(_task_request("tasks/get", handle["taskId"])))["result"]
    assert done["status"] == "completed"
    answer = _tool_payload(done["result"])
    assert answer["platforms"]["youtube"] == {"status": "success", "url": "https://youtube.example/v"}
    assert answer["url"] == "https://youtube.example/v"
    for gone in ("pending", "message", "checkAfterSeconds", "nextStep"):
        assert gone not in answer
    # Everything else the call answered is kept.
    assert answer["activeWorkspace"] == {"id": WID}


async def test_a_failed_publish_completes_with_the_reason(db, platform):
    handle = await _start({"post_id": "p-vid"})
    platform["p-vid"] = {"youtube": {"status": "failed", "errorMessage": "Video too long", "actionableAdvice": "Trim it"}}
    done = (await _post(_task_request("tasks/get", handle["taskId"])))["result"]
    assert done["status"] == "completed"
    detail = _tool_payload(done["result"])["platforms"]["youtube"]
    assert detail == {
        "status": "failed",
        "error": "Video too long",
        "advice": "Trim it",
        "helpUrl": "https://antwork.io/docs/troubleshooting/post-failed#youtube",
    }


async def test_a_batch_task_settles_the_pending_posts_and_keeps_the_rest(db, platform):
    handle = await _start({"post_ids": ["p-li", "p-vid"]})
    assert db.docs[handle["taskId"]]["pending"] == {"p-vid": "youtube"}

    platform["p-vid"] = {"youtube": {"status": "success", "publishedUrl": "https://youtube.example/v"}}
    done = (await _post(_task_request("tasks/get", handle["taskId"])))["result"]
    answer = _tool_payload(done["result"])
    assert answer["publishedCount"] == 2 and answer["success"] is True
    assert {e["postId"]: e["status"] for e in answer["posts"]} == {"p-li": "success", "p-vid": "success"}
    assert set(answer["urls"]) == {"https://linkedin.example/p-li", "https://youtube.example/v"}
    assert "pending" not in answer


async def test_another_user_cannot_read_the_task(db, platform):
    handle = await _start({"post_id": "p-vid"})
    reply = await _post(_task_request("tasks/get", handle["taskId"]), token=OTHER_USER)
    assert reply["error"]["code"] == -32602


async def test_an_unknown_or_expired_task_is_refused(db, platform):
    unknown = await _post(_task_request("tasks/get", "x" * 43))
    assert unknown["error"]["code"] == -32602

    handle = await _start({"post_id": "p-vid"})
    db.docs[handle["taskId"]]["expireAt"] = datetime.now(timezone.utc) - timedelta(seconds=1)
    expired = await _post(_task_request("tasks/get", handle["taskId"]))
    assert expired["error"]["code"] == -32602
    assert "expired" in expired["error"]["message"]


async def test_tasks_methods_need_the_extension_on_the_request(db, platform):
    handle = await _start({"post_id": "p-vid"})
    reply = await _post(_task_request("tasks/get", handle["taskId"], caps={}))
    assert reply["error"]["code"] == -32021
    assert reply["error"]["data"]["requiredCapabilities"]["extensions"] == {tasks.EXTENSION_ID: {}}


@pytest.mark.parametrize("method", ["tasks/cancel", "tasks/update"])
async def test_cancel_and_update_are_acknowledged(db, platform, method):
    handle = await _start({"post_id": "p-vid"})
    reply = await _post(_task_request(method, handle["taskId"]))
    assert reply["result"]["resultType"] == "complete"


async def test_discover_declares_the_extension(db):
    payload = {"jsonrpc": "2.0", "id": 1, "method": "server/discover", "params": {"_meta": _meta({})}}
    result = (await _post(payload))["result"]
    assert result["capabilities"]["extensions"][tasks.EXTENSION_ID] == {}


# --- everyone else: today's answer -----------------------------------------


async def test_a_client_without_the_extension_gets_pending(db, platform):
    result = (await _post(_call({"post_id": "p-vid"}, caps={})))["result"]
    assert result.get("resultType") == "complete"
    answer = _tool_payload(result)
    assert answer["pending"] is True and answer["checkAfterSeconds"] == 40
    assert db.docs == {}


async def test_an_older_protocol_client_gets_pending(db, platform):
    result = (await _post(_call({"post_id": "p-vid"}, protocol="2025-11-25"), protocol="2025-11-25"))["result"]
    assert _tool_payload(result)["pending"] is True
    assert db.docs == {}


async def test_a_publish_that_landed_answers_as_today(db, platform, monkeypatch):
    async def published(post, wid, tiktok=None):
        return {"postId": post["id"], "platforms": {"youtube": {"status": "success"}}, "url": "https://youtube.example/v"}

    monkeypatch.setattr(server, "_publish_single", published)
    result = (await _post(_call({"post_id": "p-vid"})))["result"]
    assert result.get("resultType") == "complete"
    assert _tool_payload(result)["url"] == "https://youtube.example/v"
    assert db.docs == {}


async def test_a_task_that_cannot_be_stored_answers_pending(platform, monkeypatch):
    monkeypatch.setattr(tasks, "get_db", lambda: _FakeDb(fail=True))
    result = (await _post(_call({"post_id": "p-vid"})))["result"]
    assert result.get("resultType") == "complete"
    assert _tool_payload(result)["pending"] is True


async def test_flag_off_answers_pending(db, platform, monkeypatch):
    monkeypatch.setenv("MCP_TASKS_ENABLED", "0")
    result = (await _post(_call({"post_id": "p-vid"})))["result"]
    assert _tool_payload(result)["pending"] is True
    assert db.docs == {}


@pytest.mark.parametrize(
    "env,expected",
    [
        ({"APP_ENV": "prd"}, False),
        ({"APP_ENV": "dev"}, True),
        ({}, True),
        ({"APP_ENV": "prd", "MCP_TASKS_ENABLED": "1"}, True),
    ],
)
def test_on_outside_prd_unless_the_flag_says_otherwise(monkeypatch, env, expected):
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("MCP_TASKS_ENABLED", raising=False)
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    assert tasks.tasks_enabled() is expected


def test_schedule_post_never_answers_a_task():
    # Step 3 is the publish wait only.
    import inspect

    source = inspect.getsource(server.schedule_post)
    assert "_publish_answer" not in source and "tasks." not in source
