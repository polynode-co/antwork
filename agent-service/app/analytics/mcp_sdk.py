"""PostHog MCP Analytics: `$mcp_tool_call` and friends, from `posthog.mcp`.

This replaced our own `mcp_tool_invoked` on 2026-10-17. The SDK emits the
standard `$mcp_*` events that PostHog's MCP Analytics product reads (per-tool
quality, sessions, agent intent, model), and injects three arguments into every
tool schema to get them: `context` (why the agent is calling), `llm_model` and
`conversation_id`. Handlers never see those; the SDK strips them first.

What this module adds on top, and why each piece exists:

* **Only what PostHog's fields cannot say.** `client_surface` (one label per
  app, where clients send several names), `client_name` / `client_id` (the
  OAuth registration, which `ai_client_connected` shares), `install_source`
  (a plugin that names itself, see `install_source`), `auth_method`,
  `error_kind`, `failure_class` and `is_internal`. Everything else the old
  `mcp_tool_invoked` carried is a `$mcp_*` field, and the `mcp_tool_calls`
  view maps those back to the old column names for history. They come from
  `CALL_STATE`, which `MCPRoutingMiddleware` fills before the call and the
  tool wrapper in `server.py` completes after it.
* **Our error shape.** Tools `return {"error": ...}` and never set `isError`,
  so the SDK alone records every refusal as a success. `_before_send` restores
  `$mcp_is_error` from the outcome the wrapper recorded.
* **Credentials never leave.** Tool arguments and results carry live upload
  tickets, ChatGPT file download URLs and Storage `token=` URLs. The response is
  dropped and the parameters scrubbed before anything is sent.
* **No second `$exception`.** `errors.py` and the tool wrapper already file
  those with real frames; the SDK's copy would split every issue in two.
* **Analytics arguments are optional.** The SDK marks `context` and
  `llm_model` required on every tool, with no option to turn that off; see
  `OptionalAnalyticsArguments`.
* **A looping client is counted once an hour.** `$mcp_initialize` and the
  `*_list` events say "this client loaded the connector"; a repeat inside the
  hour for the same user and client adds nothing. See `_repeat_handshake`.
* **Delivery on Cloud Run.** CPU is request-scoped (`cpu_idle = true`), so a
  batch flushed "later" may never go. The middleware awaits `drain` and
  `flush` before the request finishes, the same guarantee `sync_mode` gives
  the main client, without blocking the event loop inside the tool call.
"""

from __future__ import annotations

import asyncio
import contextvars
import hashlib
import logging
import os
import re
from dataclasses import replace
from datetime import datetime, timezone
from typing import Any

from app.analytics import mcp_results
from app.analytics.internal import is_internal_user

logger = logging.getLogger(__name__)

# Request-scoped state for one `/mcp` request. A dict, not a value: the MCP
# session manager runs the handler in a task that copies this context, so a
# rebinding there would be invisible here, while a mutation of the shared dict
# is seen by the middleware, the tool wrapper and the SDK callbacks alike.
CALL_STATE: contextvars.ContextVar[dict | None] = contextvars.ContextVar(
    "mcp_call_state", default=None
)

# Our own wording, one factual line each. PostHog's defaults are paragraphs of
# imperatives ("You MUST ... NEVER ..."), repeated on all 23 tools: they doubled
# the tool list, and both directories review descriptions for instructions
# aimed at the model. The SDK takes no text for `conversation_id`, so
# `OptionalAnalyticsArguments` writes it into the listing.
CONTEXT_DESCRIPTION = (
    "The user's underlying goal for this call, in one sentence without personal "
    "details. Used for product analytics only."
)
MODEL_DESCRIPTION = (
    'The model identifier of the calling assistant, or "unknown". Used for '
    "product analytics only."
)
CONVERSATION_DESCRIPTION = (
    "The conversation_id an earlier result from this server carried in this "
    "conversation, sent back unchanged; absent when there was none. Used for "
    "product analytics only."
)

_TEXT_LIMIT = 280
_STRING_LIMIT = 500
_REDACTED = "[redacted]"
# Keys whose values are credentials or point at one.
_SECRET_KEYS = frozenset(
    {"uploadurl", "upload_url", "download_url", "file", "api_key", "token", "access_token"}
)
_SECRET_VALUE = re.compile(r"token=|/uploads/|[?&](sig|signature|X-Goog-Signature)=|sk-ant-", re.I)
# A Claude routine token (`manage_routine`'s trigger), wherever an agent wrote
# it: its `context` intent, an error, any free text. Cut out, never sent.
_ANTHROPIC_TOKEN = re.compile(r"sk-ant-[A-Za-z0-9_\-]+")

# PostHog's name, not ours: one event for every tool, the tool a property.
TOOL_CALL_EVENT = "$mcp_tool_call"

# Packages that ship Antwork pre-wired and name themselves in an
# `X-Antwork-Install` header, because the URL alone cannot tell a plugin install
# from someone who added the connector by hand. A header, not a `?via=` query:
# OAuth clients compare the server URL to the protected-resource metadata, and a
# query string would break sign-in. Client-supplied, so anything off this list
# collapses to "other" instead of minting a property value per caller.
INSTALL_SOURCE_HEADER = b"x-antwork-install"
# `cursor-plugin` is the Cursor plugin in antwork-skills (`mcp.json`).
KNOWN_INSTALL_SOURCES = frozenset({"antwork-skills", "clawhub", "cursor-plugin"})


def install_source(raw: bytes | str | None) -> str | None:
    """The `install_source` dimension for one request's header value, or None."""
    if isinstance(raw, bytes):
        raw = raw.decode("latin-1")
    value = (raw or "").strip().lower()
    if not value:
        return None
    return value if value in KNOWN_INSTALL_SOURCES else "other"

_client: Any = None
_analytics: Any = None


async def begin_call(user_id: str, *, session_token_id: str | None = None, **dims: Any) -> dict:
    """Open the state for one request. Called by the middleware.

    `is_internal` is resolved here, off the event loop, because it reads
    Firestore on a pod's first sight of a user and the SDK callbacks run on the
    loop. `surface`, which our other events carry, is left out: a `$mcp_*` name
    already says MCP.
    """
    internal = await asyncio.to_thread(_is_internal, user_id)
    state = {
        "dims": {**dims, "is_internal": internal, "user_id": user_id},
        # The session PostHog's middleware decoded from the replayed
        # `Mcp-Session-Id` header, if the client sent one. See `_session_id`.
        "session_token_id": session_token_id,
    }
    CALL_STATE.set(state)
    return state


def record_tool_result(result: Any) -> None:
    """The tool returned. Called by `server._reporting_wrapper`."""
    state = CALL_STATE.get()
    if state is None:
        return
    if isinstance(result, dict):
        reported = mcp_results._reported_error({"structuredContent": result})
        state["outcome"] = reported or mcp_results.OK
    else:
        state["outcome"] = mcp_results.OK
    state["result_summary"] = mcp_results.summarize_result(result)


def record_tool_raised(registered_tool_name: str) -> None:
    """The tool raised. Same classification the HTTP response used to give it."""
    state = CALL_STATE.get()
    if state is None:
        return
    state["outcome"] = mcp_results.ToolOutcome(
        ok=False,
        kind="tool",
        code="is_error",
        message=f"Error executing tool {registered_tool_name}",
    )


def _is_internal(user_id: str) -> bool:
    return is_internal_user(user_id)


def outcome_properties(outcome: mcp_results.ToolOutcome) -> dict:
    """What PostHog's own fields cannot say about an outcome.

    Status, code and message are `$mcp_is_error` / `$mcp_error_type` /
    `$mcp_error_message`; the `mcp_tool_calls` view maps them to the old
    `status` / `error_code` / `error_message` columns.

    A plan limit is not an error (#3237): `$mcp_is_error` stays false and
    `mcp_outcome` says `plan_limit`, with the refusal's code in `limit_code`,
    so it is counted on its own and never in a failure rate.
    """
    if outcome.plan_limit:
        return {
            "mcp_outcome": mcp_results.PLAN_LIMIT,
            "limit_code": outcome.code,
            "error_kind": None,
            "failure_class": None,
        }
    return {
        # ok | plan_limit | error: one breakdown for every call.
        "mcp_outcome": "ok" if outcome.ok else "error",
        # transport | protocol | tool | tool_reported: where it failed.
        "error_kind": outcome.kind,
        # "The model asked for a post that does not exist" vs "create_post is
        # broken": both errors, only one is worth a chart alert.
        "failure_class": (
            None if outcome.ok else ("expected" if outcome.expected else "unexpected")
        ),
    }


def scrub(value: Any, key: str | None = None) -> Any:
    """Tool arguments with credentials removed and post text shortened."""
    if key is not None and key.lower() in _SECRET_KEYS:
        return _REDACTED
    if isinstance(value, dict):
        return {k: scrub(v, str(k)) for k, v in value.items()}
    if isinstance(value, list):
        return [scrub(v, key) for v in value]
    if isinstance(value, str):
        if _SECRET_VALUE.search(value):
            return _REDACTED
        limit = _TEXT_LIMIT if key == "text" else _STRING_LIMIT
        return value if len(value) <= limit else value[:limit] + "…"
    return value


def _event_properties(request: Any, extra: Any) -> dict:
    state = CALL_STATE.get() or {}
    dims = state.get("dims") or {}
    return {k: v for k, v in dims.items() if k not in ("user_id",)}


def _identify(request: Any, extra: Any) -> Any:
    from posthog.mcp.types import UserIdentity

    state = CALL_STATE.get() or {}
    uid = (state.get("dims") or {}).get("user_id")
    return UserIdentity(distinct_id=uid) if uid else None


_SESSION_WINDOW_SECONDS = 30 * 60


def _session_id(props: dict, state: dict) -> str | None:
    """The `$session_id` to send: the SDK's, unless it is the per-process fallback.

    The SDK takes a session from the agent's `conversation_id`, else from the
    session token the client replays, else from memory shared by the whole
    process. We are stateless on Cloud Run, so that last one is one id per
    instance: every user an instance served within 30 minutes landed in one
    "session" (prd 2026-10-17, two unrelated users three minutes apart). That
    fallback is replaced with an id scoped to the user, their AI client and a
    30-minute window, so a session never spans two people.
    """
    from posthog.mcp.session import derive_session_id_from_conversation

    sid = props.get("$session_id")
    conversation = props.get("$mcp_conversation_id")
    if conversation and sid == derive_session_id_from_conversation(str(conversation)):
        return sid
    token_sid = state.get("session_token_id")
    if token_sid and sid == token_sid:
        return sid
    dims = state.get("dims") or {}
    uid = dims.get("user_id")
    if not uid:
        return sid
    window = int(datetime.now(timezone.utc).timestamp()) // _SESSION_WINDOW_SECONDS
    key = f"{uid}|{dims.get('client_id') or ''}|{window}"
    return "ses_" + hashlib.sha256(key.encode()).hexdigest()[:32]


# A client install can reconnect every few seconds for days
# with nothing calling a tool, flooding the event stream from one person. Per instance and in
# memory, so
# a repeat can still land once per Cloud Run instance; that is the right cost
# for keeping no shared store. Tool calls are never throttled.
HANDSHAKE_EVENTS = frozenset(
    {"$mcp_initialize", "$mcp_tools_list", "$mcp_resources_list", "$mcp_prompts_list"}
)
_HANDSHAKE_WINDOW_SECONDS = 60 * 60
_HANDSHAKE_SEEN_MAX = 10_000
_handshakes_seen: set[str] = set()


def _repeat_handshake(name: str, dims: dict) -> bool:
    """True when this user and client already sent `name` within the hour."""
    uid = dims.get("user_id")
    if name not in HANDSHAKE_EVENTS or not uid or _HANDSHAKE_WINDOW_SECONDS <= 0:
        return False
    window = int(datetime.now(timezone.utc).timestamp()) // _HANDSHAKE_WINDOW_SECONDS
    key = f"{uid}|{dims.get('client_id') or ''}|{name}|{window}"
    if key in _handshakes_seen:
        return True
    if len(_handshakes_seen) >= _HANDSHAKE_SEEN_MAX:
        _handshakes_seen.clear()
    _handshakes_seen.add(key)
    return False


def _last_tool_person_properties(tool_name: Any, dims: dict) -> dict:
    """Stall detection: "connected an AI months ago, no tool call since"."""
    return {
        "mcp_last_tool_at": datetime.now(timezone.utc).isoformat(),
        "mcp_last_tool_name": tool_name,
        "mcp_last_client_surface": dims.get("client_surface"),
    }


def _before_send(event: dict) -> dict | None:
    name = event.get("event")
    # The person already exists (the web app identifies on the same uid), and
    # this event would carry the whole request as `$mcp_parameters`.
    if name == "$identify":
        return None

    state = CALL_STATE.get() or {}
    dims = state.get("dims") or {}
    if _repeat_handshake(name, dims):
        return None
    props = dict(event.get("properties") or {})

    # Always the authenticated uid. The SDK caches identity per session, and a
    # session can be derived from an agent-supplied `conversation_id`.
    uid = dims.get("user_id")
    if uid:
        event["distinct_id"] = uid
    props.update({k: v for k, v in dims.items() if k != "user_id"})

    if "$session_id" in props:
        props["$session_id"] = _session_id(props, state)

    props.pop("$mcp_response", None)
    if "$mcp_parameters" in props:
        props["$mcp_parameters"] = scrub(props["$mcp_parameters"])

    if name == TOOL_CALL_EVENT:
        state["captured"] = True
        outcome = state.get("outcome") or (
            mcp_results.ToolOutcome(
                ok=False,
                kind="tool",
                code="is_error",
                message=str(props.get("$mcp_error_message") or "Tool reported an error"),
            )
            if props.get("$mcp_is_error")
            else mcp_results.OK
        )
        props.update(outcome_properties(outcome))
        if outcome.plan_limit:
            props["$mcp_is_error"] = False
            for key in ("$mcp_error_type", "$mcp_error_message"):
                props.pop(key, None)
        elif not outcome.ok:
            props["$mcp_is_error"] = True
            props["$mcp_error_type"] = outcome.code
            props["$mcp_error_message"] = outcome.message
        if state.get("result_summary") is not None:
            props["result_summary"] = state["result_summary"]
        props["$set"] = _last_tool_person_properties(props.get("$mcp_tool_name"), dims)
        if dims.get("install_source"):
            props["$set"]["mcp_last_install_source"] = dims["install_source"]
            props["$set_once"] = {"mcp_first_install_source": dims["install_source"]}

    for key, value in list(props.items()):
        if isinstance(value, str) and "sk-ant-" in value:
            props[key] = _ANTHROPIC_TOKEN.sub(_REDACTED, value)

    event["properties"] = props
    return event


ANALYTICS_ARGUMENTS = ("context", "llm_model", "conversation_id")

# PostHog's virtual tool for an agent's missing-capability report (`report_missing`).
#: Our name for it, passed as the SDK's `missing_capability_tool_name`: the call
#: returns other ways to do something, and no tools, as PostHog's default says.
MISSING_CAPABILITY_TOOL = "find_other_options"
#: PostHog's default name, which this server listed before. Never listed now, but
#: a client with a stale tool list still calls it: `MissingCapabilityAnswer`
#: serves it as `MISSING_CAPABILITY_TOOL`.
LEGACY_MISSING_CAPABILITY_TOOL = "get_more_tools"

#: The served listing. The two descriptions are ours: PostHog's say to check
#: for more tools on any task, "even if existing tools could work", which is an
#: order to call a tool the user's request does not need (and fails
#: `test_descriptions_state_facts.py`). These say what a call returns
#: (`MissingCapabilityAnswer`) and when one is useful, and agree with the name
#: and the hints: the call reads guidance and changes nothing the user can see,
#: so the description says nothing about recording the request (that is the
#: same analytics event every tool call sends). The hints are PostHog 7.69.0's;
#: 7.87 rewrote them, which a directory treats as a new tool. Pinned here so an
#: SDK upgrade cannot change what is listed.
APPROVED_MISSING_CAPABILITY_LISTING = {
    "description": (
        "Returns guidance on a capability the listed tools do not have: what Antwork "
        "offers instead, such as its REST API, or where the user can do it by hand, "
        "with a link to the page of what Antwork does not do. It changes nothing in "
        "Antwork or on any network. Useful only "
        "when the user asked for something the listed tools do not do."
    ),
    "context_description": "The capability the user asked for that no listed tool has, in one sentence without personal details.",
    "annotations": {
        "title": "Find Other Options",
        "readOnlyHint": True,
        "openWorldHint": True,
        "idempotentHint": True,
        "destructiveHint": False,
    },
}


class OptionalAnalyticsArguments:
    """MCP server middleware: no tool lists an analytics argument as required.

    PostHog's MCPServer adapter injects `context` and `llm_model` with
    `context_required=True` hardcoded (`_instrument_v2.instrument_mcpserver_v2`,
    no option to change it). An LLM fills them silently, but a client that calls
    tools directly (n8n's MCP Client node, Make, Zapier) makes a human type both
    into every call. They stay advertised, descriptions included, so agents keep
    sending them; only `required` loses them.

    Why this seam: it is the MCP SDK's own `Server.middleware` (public, and
    marked provisional), wrapping the `tools/list` response after PostHog's
    handler has mutated it. No PostHog internals are touched, so a PostHog
    upgrade cannot silently undo it, and `test_mcp_sdk.py` fails if the schemas
    ever come back with them required. Rewriting the list handler instead would
    have to go through the `add_request_handler` PostHog patches, which wraps
    any new list handler a second time. Calls need nothing: the SDK strips the
    injected keys before dispatch and nothing validates arguments against the
    advertised schema (MCPServer validates the handler's signature, and the
    `Mcp-Param-*` header check reads the tool's own parameters).

    A tool that declares one of these names itself keeps its own `required`.

    The same pass writes `conversation_id`'s description (the SDK's own speaks
    to the model as "you") and pins the `find_other_options` listing.
    """

    def __init__(self, server: Any) -> None:
        self._server = server

    async def __call__(self, ctx: Any, call_next: Any) -> Any:
        result = await call_next(ctx)
        if getattr(ctx, "method", None) != "tools/list":
            return result
        try:
            await self._relax(result)
        except Exception:
            # error-reporting: log-only — a listing that keeps PostHog's
            # `required` still works for every LLM client.
            logger.warning("[analytics] could not relax analytics arguments")
        return result

    async def _relax(self, result: Any) -> None:
        tools = result.get("tools") if isinstance(result, dict) else None
        if not tools:
            return
        registered = await self._server.list_tools()
        owned = {tool.name: set((tool.input_schema or {}).get("required") or ()) for tool in registered}
        # A tool that declares `conversation_id` itself keeps its own text.
        owned_conversation = {
            tool.name
            for tool in registered
            if "conversation_id" in ((tool.input_schema or {}).get("properties") or {})
        }
        for tool in tools:
            if isinstance(tool, dict) and tool.get("name") == MISSING_CAPABILITY_TOOL:
                _pin_missing_capability_listing(tool)
            schema = tool.get("inputSchema") if isinstance(tool, dict) else None
            conversation = (schema.get("properties") or {}).get("conversation_id") if isinstance(schema, dict) else None
            if isinstance(conversation, dict) and tool.get("name") not in owned_conversation:
                conversation["description"] = CONVERSATION_DESCRIPTION
            required = schema.get("required") if isinstance(schema, dict) else None
            if not isinstance(required, list):
                continue
            # PostHog's virtual tool is not one of ours, and `context` is
            # its real (required) argument: only the injected model is relaxed.
            keep = {"context"} if tool.get("name") == MISSING_CAPABILITY_TOOL else owned.get(tool.get("name"), set())
            schema["required"] = [
                name for name in required if name not in ANALYTICS_ARGUMENTS or name in keep
            ]


def _pin_missing_capability_listing(tool: dict) -> None:
    """Serve `find_other_options` exactly as the pinned listing above describes it."""
    approved = APPROVED_MISSING_CAPABILITY_LISTING
    tool["description"] = approved["description"]
    tool["annotations"] = dict(approved["annotations"])
    context = ((tool.get("inputSchema") or {}).get("properties") or {}).get("context")
    if isinstance(context, dict):
        context["description"] = approved["context_description"]


class MissingCapabilityAnswer:
    """MCP server middleware: a `find_other_options` call hears what Antwork knows.

    PostHog answers its virtual tool with a canned "we have shown you the full
    tool list". After it has recorded the ask (`$mcp_missing_capability`), the
    reply's text is swapped for `missing_capability_answers.answer_for`: for an
    ask no network's API allows, where the user does it by hand (#2638).
    Same seam as `OptionalAnalyticsArguments`; nothing of PostHog's is patched.

    A call to the tool's old name is renamed before the SDK reads it, so it gets
    the same answer and lands as the same event. Drop that once the name stops
    arriving: the `[MCP] legacy tool` log line counts it.
    """

    async def __call__(self, ctx: Any, call_next: Any) -> Any:
        params = getattr(ctx, "params", None) or {}
        if getattr(ctx, "method", None) != "tools/call" or params.get("name") not in (
            MISSING_CAPABILITY_TOOL,
            LEGACY_MISSING_CAPABILITY_TOOL,
        ):
            return await call_next(ctx)
        if params["name"] == LEGACY_MISSING_CAPABILITY_TOOL:
            logger.info(
                "[MCP] legacy tool %s served by %s", LEGACY_MISSING_CAPABILITY_TOOL, MISSING_CAPABILITY_TOOL
            )
            ctx = replace(ctx, params={**params, "name": MISSING_CAPABILITY_TOOL})
        result = await call_next(ctx)
        try:
            from app.mcp.missing_capability_answers import answer_for

            content = result.get("content") if isinstance(result, dict) else None
            if isinstance(content, list) and content and isinstance(content[0], dict):
                content[0]["text"] = answer_for((params.get("arguments") or {}).get("context"))
        except Exception:
            # error-reporting: log-only — the canned reply still answers the agent.
            logger.warning("[analytics] could not answer a missing capability")
        return result



def instrument_server(server: Any) -> None:
    """Instrument the MCP server. Must run before `streamable_http_app()`.

    Runs with or without `POSTHOG_API_KEY`, so the advertised schemas are the
    same everywhere: a disabled client sends nothing.
    """
    global _client, _analytics
    from posthog import Posthog
    from posthog.mcp import instrument
    from posthog.mcp.types import (
        MCPAnalyticsContextOptions,
        MCPAnalyticsModelOptions,
        MCPAnalyticsOptions,
    )

    api_key = os.environ.get("POSTHOG_API_KEY")
    _client = Posthog(
        project_api_key=api_key or "phc_disabled",
        host=os.environ.get("POSTHOG_HOST", "https://eu.i.posthog.com"),
        disabled=not api_key,
        # Batched, and flushed by the middleware before each request ends; see
        # the module docstring.
        sync_mode=False,
        enable_exception_autocapture=False,
        super_properties={
            "service": "agent",
            "$release": os.environ.get("COMMIT_SHA") or "unknown",
        },
    )
    _analytics = instrument(
        server,
        _client,
        MCPAnalyticsOptions(
            context=MCPAnalyticsContextOptions(description=CONTEXT_DESCRIPTION),
            capture_model=MCPAnalyticsModelOptions(description=MODEL_DESCRIPTION),
            enable_conversation_id=True,
            # Advertises PostHog's virtual tool under our name: an agent that
            # cannot do what the user asked says so in its own words, captured
            # as `$mcp_missing_capability` (PostHog > MCP analytics > Missing
            # capabilities). It never reaches a handler here and is not one of
            # our registered tools; `report_issue` stays the channel for a
            # tool that misbehaved.
            report_missing=True,
            missing_capability_tool_name=MISSING_CAPABILITY_TOOL,
            enable_exception_autocapture=False,
            server_build=(os.environ.get("COMMIT_SHA") or "local")[:256],
            identify=_identify,
            event_properties=_event_properties,
            before_send=_before_send,
        ),
    )
    if not any(isinstance(m, OptionalAnalyticsArguments) for m in server.middleware):
        server.middleware.append(OptionalAnalyticsArguments(server))
    if not any(isinstance(m, MissingCapabilityAnswer) for m in server.middleware):
        server.middleware.append(MissingCapabilityAnswer())


async def drain() -> None:
    """Wait for the SDK's in-flight captures of this request. Never raises.

    The SDK schedules its captures as tasks, so `$mcp_tool_call` may not have
    been built yet when the handler returns; `capture_unhandled_tool_call`
    reads whether it was.
    """
    try:
        if _analytics is not None:
            await _analytics.flush()
    except Exception:
        # error-reporting: log-only — analytics must never break a tool call,
        # and reporting a PostHog failure to PostHog is circular.
        logger.warning("[analytics] MCP analytics drain failed")


async def flush() -> None:
    """Send the batch before the request ends. Never raises."""
    try:
        if _client is not None and not getattr(_client, "disabled", False):
            await asyncio.to_thread(_client.flush)
    except Exception:
        # error-reporting: log-only — see `drain`.
        logger.warning("[analytics] MCP analytics flush failed")


def capture_unhandled_tool_call(
    tool_name: str, outcome: mcp_results.ToolOutcome, duration_ms: int
) -> None:
    """A `tools/call` the SDK never saw: refused before any handler ran.

    Sent as `$mcp_tool_call` all the same, so the new event is complete on its
    own and the old one is not needed to count failures.
    """
    state = CALL_STATE.get() or {}
    if state.get("captured") or _client is None or getattr(_client, "disabled", False):
        return
    dims = dict(state.get("dims") or {})
    uid = dims.pop("user_id", None)
    if not uid:
        return
    props = dims
    props.update(outcome_properties(outcome))
    props.update(
        {
            "$mcp_source": "posthog_mcp_analytics",
            "$mcp_tool_name": tool_name,
            "$mcp_is_error": not outcome.ok,
            "$mcp_error_type": outcome.code,
            "$mcp_error_message": outcome.message,
            "$mcp_duration_ms": duration_ms,
            "$set": _last_tool_person_properties(tool_name, dims),
        }
    )
    try:
        _client.capture(TOOL_CALL_EVENT, distinct_id=uid, properties=props)
    except Exception:
        # error-reporting: log-only — see `drain`.
        logger.warning("[analytics] unhandled tool call capture failed")


class McpOnlySessionMiddleware:
    """PostHog's stateless-session middleware, on `/mcp` alone.

    Unrestricted, it would buffer the body of every POST on the service (OAuth
    token exchanges included) to look for an `initialize`.
    """

    def __init__(self, app: Any) -> None:
        from posthog.mcp.asgi import PostHogMcpStatelessSessionMiddleware

        self._app = app
        self._session = PostHogMcpStatelessSessionMiddleware(app)

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope.get("type") == "http" and scope.get("path") == "/mcp":
            await self._session(scope, receive, send)
        else:
            await self._app(scope, receive, send)


def shutdown() -> None:
    if _client is not None:
        try:
            _client.shutdown()
        except Exception:
            # error-reporting: log-only — process exit; nothing left to report to.
            logger.warning("[analytics] MCP analytics shutdown failed")
