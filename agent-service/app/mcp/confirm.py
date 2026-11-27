"""The confirmation form before publish_post and schedule_post (#3530 step 2).

When the client can show a form (MCP elicitation, form mode, on the 2026-07-28
protocol), a send first answers `input_required` with a native form saying
what will happen ("Publish 3 posts now? Instagram, LinkedIn..."). The client
shows it to the person, not to the model, and retries the same call with the
answer. Only an accepted form, on a retry carrying the state this server
minted for exactly these posts, lets the send through. Decline or cancel
sends nothing.

Everyone else keeps today's flow, where the assistant asks in chat:

- an older-protocol client (ChatGPT, most IDEs): this stateless server cannot
  send it a request mid-call, so it never gets a form;
- a client that did not declare `elicitation`, or declared URL mode only;
- an Autopilot run (`routine_id`): the routine's mode is the standing
  approval, and nobody is there to answer a form;
- with the flag off (`confirm_form_enabled`: on outside prd for now).

Workspaces that require approval still answer `pending_approval` after the
form: the form approves the send, not the post's review.

The round-trip works on any Cloud Run instance: `requestState` is sealed with
a key every instance derives from `MCP_CONNECT_SECRET`
(`request_state_security`), and the SDK binds it to the tool's name and
arguments and here to the user.
"""

from __future__ import annotations

import contextvars
import hashlib
import hmac
import json
import os
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from mcp.server.request_state import RequestStateSecurity
from mcp_types import ElicitRequest, ElicitRequestFormParams, InputRequiredResult
from mcp_types.version import MODERN_PROTOCOL_VERSIONS

#: The one input request this server makes, keyed in `inputRequests`.
INPUT_KEY = "antwork_confirm_send"
_STATE_PREFIX = "antwork-confirm-send:v1:"
_MODERN = frozenset(MODERN_PROTOCOL_VERSIONS)
_SNIPPET = 60


def confirm_form_enabled() -> bool:
    """`MCP_CONFIRM_FORM_ENABLED` (1/0) when set; otherwise on everywhere but prd."""
    raw = os.getenv("MCP_CONFIRM_FORM_ENABLED", "").strip().lower()
    if raw:
        return raw in ("1", "true", "yes", "on")
    return os.getenv("APP_ENV", "").strip().lower() != "prd"


# ---------------------------------------------------------------------------
# The round: what this tools/call can do and what it carries back
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Round:
    form: bool
    """The client declared form-mode elicitation on a 2026-07-28 request."""
    responses: dict[str, Any] | None
    state: str | None
    """The `requestState` this server minted, already verified and unsealed by the SDK."""


_round: contextvars.ContextVar[Round | None] = contextvars.ContextVar("antwork_confirm_round", default=None)


def _declares_form(ctx: Any) -> bool:
    caps = getattr(getattr(ctx, "session", None), "client_capabilities", None)
    elicitation = getattr(caps, "elicitation", None)
    if elicitation is None:
        return False
    # A bare `elicitation: {}` means form mode (claude.ai declares exactly that).
    return getattr(elicitation, "form", None) is not None or getattr(elicitation, "url", None) is None


async def round_middleware(ctx: Any, call_next: Callable[[Any], Awaitable[Any]]) -> Any:
    """Record the round for the tool beneath; runs inside the SDK's request-state boundary."""
    if ctx.method != "tools/call":
        return await call_next(ctx)
    params = ctx.params or {}
    current = None
    if ctx.protocol_version in _MODERN:
        responses = params.get("inputResponses")
        state = params.get("requestState")
        current = Round(
            form=_declares_form(ctx),
            responses=responses if isinstance(responses, dict) else None,
            state=state if isinstance(state, str) else None,
        )
    token = _round.set(current)
    try:
        return await call_next(ctx)
    finally:
        _round.reset(token)


def form_available() -> bool:
    """Whether this call can ask through a form (cheap: decide before reading any post)."""
    current = _round.get()
    return bool(current and current.form and confirm_form_enabled())


# ---------------------------------------------------------------------------
# The form
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Item:
    post_id: str
    platform: str
    """Display name, e.g. "LinkedIn"."""
    text: str
    when: str | None = None
    """schedule_post's time for this post: ISO 8601 or `next_slot`; None for publish."""


def _when(value: str | None) -> str:
    if not value:
        return "now"
    if value.strip().lower().replace("-", "_") == "next_slot":
        return "at its next free slot"
    try:
        moment = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        # error-reporting: log-only — the time is shown as given; the schedule itself refuses a bad one.
        return value
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    offset = moment.utcoffset()
    zone = "UTC" if not offset else moment.strftime("UTC%z")
    if zone != "UTC":
        zone = f"{zone[:-2]}:{zone[-2:]}"
    return f"{moment.strftime('%a %d %b %Y, %H:%M')} {zone}"


def _snippet(text: str) -> str:
    flat = " ".join((text or "").split())
    return flat if len(flat) <= _SNIPPET else flat[: _SNIPPET - 1].rstrip() + "…"


def message(action: str, items: Sequence[Item]) -> str:
    count = len(items)
    noun = "post" if count == 1 else "posts"
    head = f"Publish {count} {noun} now?" if action == "publish" else f"Schedule {count} {noun}?"
    lines = []
    for item in items:
        where = item.platform if action == "publish" else f"{item.platform}, {_when(item.when)}"
        snippet = _snippet(item.text)
        lines.append(f"• {where}: “{snippet}”" if snippet else f"• {where}")
    tail = "Approve to send. Decline or cancel and nothing goes out."
    return "\n".join([head, "", *lines, "", tail])


def _fingerprint(action: str, items: Sequence[Item]) -> str:
    rows = sorted([item.post_id, item.when or ""] for item in items)
    digest = hashlib.sha256(json.dumps([action, rows], separators=(",", ":")).encode()).hexdigest()
    return _STATE_PREFIX + digest[:32]


def _action(response: Any) -> str | None:
    if isinstance(response, dict):
        value = response.get("action")
    else:
        value = getattr(response, "action", None)
    return value if isinstance(value, str) else None


def declined(action: str, count: int) -> dict[str, Any]:
    verb = "published" if action == "publish" else "scheduled"
    noun = "post was" if count == 1 else "posts were"
    return {
        "success": False,
        "declined": True,
        "sent": False,
        "message": f"The user declined in Antwork's confirmation form: no {noun} {verb}, and nothing changed.",
        "nextStep": "Ask the user what to change. Send again only when they ask.",
    }


def ask(action: str, items: Sequence[Item]) -> InputRequiredResult | dict[str, Any] | None:
    """None: send. A dict: the user declined. An InputRequiredResult: show the form first."""
    current = _round.get()
    if not items or current is None:
        return None
    expected = _fingerprint(action, items)
    response = (current.responses or {}).get(INPUT_KEY)
    if response is not None and current.state == expected:
        return None if _action(response) == "accept" else declined(action, len(items))
    return InputRequiredResult(
        input_requests={
            INPUT_KEY: ElicitRequest(
                params=ElicitRequestFormParams(
                    message=message(action, items),
                    requested_schema={"type": "object", "properties": {}},
                )
            )
        },
        request_state=expected,
    )


# ---------------------------------------------------------------------------
# requestState across instances
# ---------------------------------------------------------------------------


def _user_principal(ctx: Any) -> str | None:
    from app.mcp.context import get_user_id

    try:
        uid = get_user_id()
    except LookupError:
        # error-reporting: log-only — no user on this request (unauthenticated); the state is then not user-bound.
        return None
    return f"user:{uid}" if uid else None


def request_state_security() -> RequestStateSecurity | None:
    """One key for every instance, derived from `MCP_CONNECT_SECRET`; None (process-local) without it."""
    secret = os.getenv("MCP_CONNECT_SECRET", "")
    if not secret:
        return None
    key = hmac.new(secret.encode(), b"antwork/mcp/request-state/v1", hashlib.sha256).digest()
    return RequestStateSecurity(keys=[key], bind_principal=_user_principal)
