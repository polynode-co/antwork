"""MCP tasks for a publish still going out (`io.modelcontextprotocol/tasks`, #3530 step 3).

publish_post waits about 25 seconds for the platforms. A post still processing
then (a video, a carousel) used to come back `pending` with `checkAfterSeconds`
and an instruction to check once with get_post. For a client that declared the
tasks extension on the request, the same call now answers with a task handle
(`resultType: "task"`); the client polls `tasks/get` and receives the finished
publish_post answer, with each post's live URL or failure, once every pending
post has landed.

Only that. Scheduled publishes, results after N hours and the YouTube upload
allowance keep today's answers: a client polls a task at least every 30 s, so
a task for a long wait would keep this service awake for its whole length.

Everyone else gets today's answer, unchanged:

- a client that did not put the extension in this request's capabilities
  (ChatGPT and every older-protocol client);
- with the flag off (`tasks_enabled`: on outside prd for now);
- when the task cannot be stored; the `pending` answer is still right.

**State.** One document per task in `mcp_tasks`, written before the handle is
returned (the spec requires it to be durable by then): the owner, the answer
as it stood at the 25 s mark, and the posts still pending. `tasks/get` reads
those posts' `platformStatus` and settles the stored answer with it. Nothing
else is kept: the posts are the source of truth. A Firestore TTL policy on
`expireAt` (`firestore.indexes.json`) deletes a task after `_TTL_S`; until it
runs, an expired task is refused as expired.
"""

from __future__ import annotations

import contextvars
import json
import logging
import os
import re
import secrets
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from mcp import MCPError
from mcp.server.extension import Extension, MethodBinding
from mcp_types import INVALID_PARAMS, RequestParams
from mcp_types.version import MODERN_PROTOCOL_VERSIONS

from app.firestore.client import get_db

logger = logging.getLogger(__name__)

EXTENSION_ID = "io.modelcontextprotocol/tasks"
MISSING_REQUIRED_CLIENT_CAPABILITY = -32021

_COLLECTION = "mcp_tasks"
#: A publish lands within minutes; an hour covers the slowest video.
_TTL_S = 3600
_MIN_POLL_MS = 5000
_MAX_POLL_MS = 30000
_MODERN = frozenset(MODERN_PROTOCOL_VERSIONS)
# `secrets.token_urlsafe(32)`: 43 characters of [A-Za-z0-9_-], well inside a
# client's 128-character limit, refused before it becomes a document path.
_TASK_ID = re.compile(r"[A-Za-z0-9_-]{43}")


def tasks_enabled() -> bool:
    """`MCP_TASKS_ENABLED` (1/0) when set; otherwise on everywhere but prd."""
    raw = os.getenv("MCP_TASKS_ENABLED", "").strip().lower()
    if raw:
        return raw in ("1", "true", "yes", "on")
    return os.getenv("APP_ENV", "").strip().lower() != "prd"


def _declares_tasks(ctx: Any) -> bool:
    caps = getattr(getattr(ctx, "session", None), "client_capabilities", None)
    extensions = getattr(caps, "extensions", None)
    return isinstance(extensions, dict) and EXTENSION_ID in extensions


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


# ---------------------------------------------------------------------------
# The tools/call side: a tool offers its answer, the middleware answers a task
# ---------------------------------------------------------------------------


@dataclass
class _Slot:
    handle: dict[str, Any] | None = field(default=None)


_slot: contextvars.ContextVar[_Slot | None] = contextvars.ContextVar("antwork_task_slot", default=None)


async def call_middleware(ctx: Any, call_next: Callable[[Any], Awaitable[Any]]) -> Any:
    """Give a task-capable `tools/call` a slot; answer its task handle if the tool filled it."""
    if ctx.method != "tools/call" or ctx.protocol_version not in _MODERN or not _declares_tasks(ctx):
        return await call_next(ctx)
    slot = _Slot()
    token = _slot.set(slot)
    try:
        result = await call_next(ctx)
    finally:
        _slot.reset(token)
    return slot.handle if slot.handle is not None else result


def task_available() -> bool:
    """Whether this call may answer with a task (cheap: decide before writing anything)."""
    return _slot.get() is not None and tasks_enabled()


def _poll_ms(answer: dict[str, Any]) -> int:
    wait = answer.get("checkAfterSeconds")
    if not isinstance(wait, (int, float)) or isinstance(wait, bool):
        return _MIN_POLL_MS
    return int(min(max(wait * 1000, _MIN_POLL_MS), _MAX_POLL_MS))


def _status_message(pending: int, total: int) -> str:
    if total == 1:
        return "The post is still publishing; the platform is processing it."
    return f"{pending} of {total} posts are still publishing; the platforms are processing them."


async def offer(tool: str, uid: str, answer: dict[str, Any], pending: dict[str, str]) -> None:
    """Store a task for *answer* and fill this call's slot with its handle.

    *pending* maps each post still publishing to its platform. A failed write
    leaves the slot empty, so the call answers `pending` as before.
    """
    import asyncio

    slot = _slot.get()
    if slot is None or not pending or not uid:
        return
    task_id = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    poll = _poll_ms(answer)
    doc = {
        "uid": uid,
        "tool": tool,
        "answer": json.dumps(answer, default=str),
        "pending": dict(pending),
        "pollIntervalMs": poll,
        "createdAt": now,
        "expireAt": now + timedelta(seconds=_TTL_S),
    }
    try:
        await asyncio.to_thread(lambda: get_db().collection(_COLLECTION).document(task_id).set(doc))
    except Exception as exc:
        # error-reporting: log-only — a best-effort write; the call answers `pending` as it did before tasks.
        logger.warning("[tasks] could not store a publish task: %s", exc)
        return
    slot.handle = {
        "resultType": "task",
        "taskId": task_id,
        "status": "working",
        "statusMessage": _status_message(len(pending), len(pending)),
        "createdAt": _iso(now),
        "lastUpdatedAt": _iso(now),
        "ttlMs": _TTL_S * 1000,
        "pollIntervalMs": poll,
    }


# ---------------------------------------------------------------------------
# tasks/get, tasks/update, tasks/cancel
# ---------------------------------------------------------------------------

#: `(answer, pending) -> (settled answer, posts still pending)`; the answer is None while any is.
Settler = Callable[[dict[str, Any], dict[str, str]], Awaitable[tuple[dict[str, Any] | None, int]]]
#: The tool's own result conversion, so a finished task returns what the call would have.
Converter = Callable[[str, dict[str, Any]], dict[str, Any]]


class TaskParams(RequestParams):
    task_id: str


class TaskUpdateParams(TaskParams):
    input_responses: dict[str, Any] | None = None


def _require_extension(ctx: Any) -> None:
    if not _declares_tasks(ctx):
        raise MCPError(
            code=MISSING_REQUIRED_CLIENT_CAPABILITY,
            message="Missing required client capability",
            data={"requiredCapabilities": {"extensions": {EXTENSION_ID: {}}}},
        )


@dataclass(frozen=True)
class _Stored:
    task_id: str
    tool: str
    answer: dict[str, Any]
    pending: dict[str, str]
    poll_ms: int
    created_at: datetime
    expire_at: datetime


def _load(task_id: str, uid: str) -> _Stored:
    """The caller's task, or the spec's -32602. Another user's task reads as not found."""
    not_found = MCPError(code=INVALID_PARAMS, message="Failed to retrieve task: Task not found")
    if not isinstance(task_id, str) or not _TASK_ID.fullmatch(task_id) or not uid:
        raise not_found
    snap = get_db().collection(_COLLECTION).document(task_id).get()
    data = snap.to_dict() if snap.exists else None
    if not data or data.get("uid") != uid:
        raise not_found
    created_at, expire_at = data.get("createdAt"), data.get("expireAt")
    if not isinstance(created_at, datetime) or not isinstance(expire_at, datetime):
        raise not_found
    if expire_at <= datetime.now(timezone.utc):
        raise MCPError(code=INVALID_PARAMS, message="Failed to retrieve task: Task has expired")
    try:
        answer = json.loads(data.get("answer") or "{}")
    except ValueError:
        # error-reporting: log-only — a document we wrote is unreadable; answered as not found, which the client handles.
        raise not_found from None
    pending = data.get("pending") if isinstance(data.get("pending"), dict) else {}
    poll = data.get("pollIntervalMs") if isinstance(data.get("pollIntervalMs"), int) else _MIN_POLL_MS
    return _Stored(task_id, str(data.get("tool") or ""), answer, pending, poll, created_at, expire_at)


class TasksExtension(Extension):
    """`tasks/get`, `tasks/update`, `tasks/cancel` on 2026-07-28 connections. No notifications."""

    identifier = EXTENSION_ID

    def __init__(self, settle: Settler, convert: Converter, user_id: Callable[[], str]) -> None:
        self._settle = settle
        self._convert = convert
        self._user_id = user_id

    def methods(self) -> Sequence[MethodBinding]:
        return (
            MethodBinding("tasks/get", TaskParams, self._get, protocol_versions=_MODERN),
            MethodBinding("tasks/update", TaskUpdateParams, self._ack, protocol_versions=_MODERN),
            MethodBinding("tasks/cancel", TaskParams, self._ack, protocol_versions=_MODERN),
        )

    async def _stored(self, ctx: Any, task_id: str) -> _Stored:
        import asyncio

        _require_extension(ctx)
        return await asyncio.to_thread(_load, task_id, self._user_id())

    async def _get(self, ctx: Any, params: TaskParams) -> dict[str, Any]:
        stored = await self._stored(ctx, params.task_id)
        settled, still = await self._settle(stored.answer, stored.pending)
        base = {
            "resultType": "complete",
            "taskId": stored.task_id,
            "createdAt": _iso(stored.created_at),
            "lastUpdatedAt": _iso(datetime.now(timezone.utc)),
            "ttlMs": _TTL_S * 1000,
            "pollIntervalMs": stored.poll_ms,
        }
        if settled is None:
            return {
                **base,
                "status": "working",
                "statusMessage": _status_message(still, len(stored.pending)),
            }
        return {**base, "status": "completed", "result": self._convert(stored.tool, settled)}

    async def _ack(self, ctx: Any, params: TaskParams) -> dict[str, Any]:
        # A publish asks nothing mid-way and cannot be called back once queued:
        # an update has nothing to answer and a cancel is acknowledged, as the
        # spec allows, while the post goes out.
        await self._stored(ctx, params.task_id)
        return {"resultType": "complete"}


def extensions(settle: Settler, convert: Converter, user_id: Callable[[], str]) -> list[Extension]:
    """What `MCPServer(extensions=...)` gets: the tasks extension when enabled."""
    return [TasksExtension(settle, convert, user_id)] if tasks_enabled() else []
