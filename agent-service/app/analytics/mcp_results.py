"""Read the outcome of a `tools/call` off the MCP response body.

Until this existed, `mcp_tool_invoked` was emitted the moment the MCP handler
returned, with no idea whether the call had worked. So nothing in the data could distinguish "connected and never asked for anything"
from "asked and got an error every time". Those need opposite fixes (onboarding
vs. a bug), so the difference has to be in the event.

A tool call can fail three ways, and all three are the same thing to the user
— they asked for something and did not get it:

* ``transport`` — the HTTP response itself failed (5xx, a timeout upstream).
* ``protocol`` — a JSON-RPC ``error`` object: unknown tool, malformed params.
  The tool never ran.
* ``tool`` — a normal JSON-RPC ``result`` carrying ``isError: true``. The tool
  ran and reported failure. This is the MCP spec's way of returning an error to
  the *model* rather than the transport, so it looks like success at every
  layer below this one.
* ``tool_reported`` — a successful-looking ``result`` whose payload is
  ``{"error": "..."}``. Without this it scores ``ok``: `server.py` returns
  that shape and never raises, because returning a dict is how every tool in this codebase
  signals failure. The SDK only sets ``isError`` from its own catch-all, so a
  `create_post` that failed completely arrived as HTTP 200, JSON-RPC ``result``,
  no ``isError`` — indistinguishable from a post that was created.

Reading that shape is safe because every tool is annotated ``-> dict[str, Any]``,
which makes the SDK set ``wrap_output=False`` and put the returned dict verbatim
into ``result.structuredContent``. So there is a typed, top-level place to look,
and this never has to guess by string-matching the human-readable text.

Kept pure and separate from `main.py` so the shapes can be tested against
recorded payloads without standing up an ASGI stack.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Iterator

# Error messages land in a PostHog property and in an issue title. Long ones are
# usually a stack trace or a serialized payload, which makes grouping worse, not
# better — the first line is the part that identifies the failure.
_MAX_MESSAGE_CHARS = 300

# A tool's `error` value is either a machine code (`over_character_limit`) or a
# sentence for the model to read ("Post not found."). Only the former belongs in
# `error_code`, which is a breakdown dimension: putting free prose there gives
# every distinct sentence its own bucket and makes the chart unreadable.
_MACHINE_CODE = re.compile(r"^[a-z][a-z0-9_]{0,39}$")

# Codes the product emits on purpose. Everything else is `unexpected`.
#
# `post_quota_exceeded` originates in Next.js (commit-post.ts) and reaches here
# through nextjs_client.InternalRefusal. It is a plan limit doing its job, so it
# must not be scored as a defect — omitting it would file a PostHog issue on
# every legitimate refusal, and free-plan users hitting their cap is the expected
# steady state rather than an incident.
_EXPECTED_CODES = frozenset(
    {
        "over_character_limit",
        # An X thread chain that cannot go out whole: a part over 280, too many parts, links in more than one.
        "invalid_thread",
        "account_needs_reconnect",
        # An account connected past the allowance whose checkout is not
        # finished. A billing state the user resolves on the web.
        "account_pending_payment",
        "post_quota_exceeded",
        "scheduled_time_required",
        # The pre-flight content rules in `platform_rules.py`. Every one of
        # these is the product reading the platform's own spec and refusing
        # before the post is sent — a Reel with no video, a YouTube Short over
        # the cap, a TikTok without its privacy level. The user has to change
        # the content; there is no line of ours to fix. `media_required` was
        # scoring `unexpected` on 2026-08-31 for exactly this.
        "media_required",
        # A ChatGPT send held until the image its upload never delivered is
        # added (#3555): the user adds the file; nothing of ours failed.
        "awaiting_media",
        "text_required",
        "unsupported_media",
        "video_too_long",
        "video_too_short",
        "video_unsupported",
        "media_too_large",
        "image_aspect_ratio",
        "too_many_cashtags",
        "tiktok_privacy_required",
        # A Slack post with no channel and no default: the user picks one.
        "slack_channel_required",
        # An Instagram post tagging a handle Instagram refused to tag on the
        # account's last post: the user removes or corrects the tag.
        "instagram_tag_unavailable",
        # A pin link Pinterest already blocked as spam on the account: the
        # user changes or removes the link.
        "pinterest_link_blocked",
        # A TikTok post sent without the user's choices for it, or with
        # choices TikTok does not offer: the refusal carries the questions the
        # model asks the user (`tiktokChoices`), then it calls again. And
        # TikTok saying the creator cannot post right now (a rate limit, the
        # day's cap), which the user retries later.
        "tiktok_choices_needed",
        "tiktok_creator_unavailable",
        # Plan limits, the same as `post_quota_exceeded` above. Next.js sends
        # `workspace_limit`; `workspace_limit_reached` is the older name.
        "workspace_limit",
        "workspace_limit_reached",
        "analytics_requires_upgrade",
        "comments_requires_upgrade",
        # `reply_to_comment` / comment reads on a network Antwork cannot read
        # yet or at all (`CommentsUnsupportedReason`: a comment scope the
        # app does not hold yet, LinkedIn personal, a Discord webhook…), and an
        # account connected before its comment scopes were asked for. The
        # answer is the feature.
        "comments_unsupported",
        "reconnect_for_comments",
        # A comment read or reply on a post that is not among the account's
        # own newest posts (someone else's included), or on one not published
        # yet: the comments engine's designed refusals (`src/lib/comments/
        # service.ts`). `not_own_post` scored `unexpected` on 2026-11-25.
        "not_own_post",
        "not_published",
        # `get_post` / `reply_to_comment` with an `account_id` that is not a
        # connected account of the workspace: a wrong id the model corrects
        # from list_social_accounts (#383; it answered `post_not_found`).
        "account_not_found",
        # `update_profile`: a network or field whose API does not let Antwork
        # change it (the user edits it in the network's app), a workspace that
        # holds every send for approval, a channel without the permission, a
        # bad value.
        "profile_unsupported",
        "profile_field_unsupported",
        "approval_required",
        "reconnect_for_profile",
        "invalid_profile",
        # Routines (`src/lib/routines/`): the routine's own mode, accounts and
        # post limit holding a run to what the user set, or a paused routine.
        "routine_not_found",
        "routine_paused",
        "routine_account_outside",
        "routine_drafts_only",
        "routine_no_publish",
        "routine_run_full",
        # `manage_routine`: a routine the AI set up refused for the user's
        # plan, a field, an account outside the workspace or the caller's role.
        "invalid_routine",
        "routine_limit_reached",
        "routine_account_not_in_workspace",
        "trigger_requires_upgrade",
        "trigger_unavailable",
        "role_forbidden",
        # Viral discovery (`fetch_platform_posts` with `source`): Free has
        # none, X searches have a weekly budget per owner, and a network can
        # refuse a creator handle that does not exist. Instagram reads
        # creators through Business Discovery, which an Instagram Login
        # account lacks: it is told to move to the Facebook-based login.
        "discovery_requires_upgrade",
        # Recurring posts (update_post repeat / evergreen): the plan, the
        # platform, the rule or the post refusing, each named in the answer.
        "recurring_requires_upgrade",
        "invalid_recurrence",
        "repeat_needs_scheduled_post",
        "recurrence_unsupported_platform",
        "recurrence_not_found",
        "post_not_bound",
        "discovery_x_weekly_limit",
        "creator_not_found",
        "instagram_reconnect_for_discovery",
        "reconnect_required",
        "platform_rate_limited",
        "platform_rejected",
        "platform_unavailable",
        # `add_media` past the owner's media storage (`storage-limit.ts`).
        "storage_limit_reached",
        # `get_post_context` declining to guess which of several accounts on a
        # platform the user meant. The refusal is the feature — guessing is what
        # would be the bug — and it reached prd as `unexpected` on 2026-09-01
        # because it was prose that the message heuristic below used to match
        # and no longer did after a copy edit.
        "account_ambiguous",
        # `get_post_context` for a platform with no account connected: the
        # answer is the connect link (`connectUrl`), the product working.
        "no_connected_account",
        # Drafting on an account paused above the owner's plan limit: the
        # answer is the picker (`chooseActiveUrl`) or an upgrade (2026-11-13).
        "account_paused",
        # `schedule_post` (one post or a campaign) past the 30-day Cloud Tasks
        # horizon, refused by the Next.js schedule route before anything is
        # written (#1436). The user picks an earlier date; nothing of ours to fix.
        "schedule_too_far",
        # The account's daily post cap, enforced when a post is committed
        # (daily-cap.ts). A product limit the model answers by scheduling later.
        "daily_cap_reached",
        "schedule_queue_full",
        # The account owner's own posting limit (`posting` on the account:
        # maxPostsPerDay / minGapMinutes), and `schedule_post(next_slot)` with
        # no slot set or none free (2026-10-30). The user's settings, not ours.
        "account_limit_reached",
        "no_posting_slots",
        "no_free_slot",
        # The same route refusing a time that has already passed, or a date it
        # cannot parse. Prose until 2026-10-13, when one past timestamp on a
        # five-post campaign schedule filed five $exceptions.
        "schedule_in_past",
        "invalid_scheduled_for",
        # publish / schedule / unschedule on a post that is already live. Was
        # prose until 2026-10-12 and filed three `$exception`s for one ChatGPT
        # session re-publishing an edited post.
        "post_already_published",
        # The post exists in another of the caller's workspaces; the answer names it.
        "post_in_other_workspace",
        # A draft sent from the web app under a new id; the answer names it.
        "post_replaced",
        # `get_post` / `delete_post` on a saved idea's id (#3442): the answer
        # names the idea calls to make instead, as "Post not found" did before.
        "is_an_idea",
        # The saved-idea engine's designed refusals (`IdeaRefusalCode`,
        # `src/lib/ideas/ideas.ts`), relayed by create_post / update_post /
        # delete_post on an idea: notes too long or empty, the plan's idea
        # cap, an idea already turned into posts, no account picked, a bad
        # `posts` list, an id that is no idea. Each answer says what to change.
        # `no_drafts_created` is left out: it carries the per-account draft
        # errors, which can be failures of ours.
        "invalid_idea",
        "idea_limit_reached",
        "idea_already_converted",
        "accounts_required",
        "invalid_posts",
        "idea_not_found",
        # The transport's body limit (`main.py`) refusing a request bigger
        # than any file we accept. Its code is the HTTP status:
        # `read_tool_outcome` below.
        "413",
        # Platform-standing guards in commit-post (posting-guards.ts): a post
        # repeating one already on the account, or landing within 10 minutes
        # of another. Refusals the model acts on by rewording or rescheduling.
        "duplicate_post",
        "posting_too_close",
        # A batch move that would land next to a post whose own change in the
        # same call was refused (batch-layout.ts): not made, `dependsOn` names it.
        "batch_conflict",
        # An X post with a link from a free account (posting-guards.ts): the
        # model removes the link or tells the user it needs a paid plan.
        "x_link_requires_paid",
        # An X post past the plan's fair-use ceiling, or a link past its
        # included links with no credit (x-allowance.ts): the model tells the
        # user, who buys credits, drops the link or waits for the cycle.
        "x_fair_use_reached",
        "x_link_credits_needed",
        # `add_media` given no source or more than one, or library items with
        # no target post. The refusal names the sources; the model retries.
        "invalid_arguments",
        # `add_media` called with no source at all: the chat's file never
        # reached the call (ChatGPT, 2026-11). The answer asks the user for it.
        "no_file_received",
        # `add_media(upload="<path>")`: a file path where the object goes
        # (#3546). The answer is `upload={}` and the curl that sends the file.
        "upload_is_a_path",
        # `add_media(media_ids=...)` naming nothing in this workspace's library.
        "media_not_found",
        # A batched publish_post / schedule_post (10) or create_post(posts=...)
        # (25) past its bound; the refusal says to send the rest in another call.
        "too_many_posts",
        # A story set over `_MAX_STORY_FRAMES` files: the model splits it.
        "too_many_story_frames",
        # The retry route finding the post no longer failed (publish_post
        # retries a failed post): it is already queued or published.
        "post_not_failed",
        # publish_post retrying a YouTube post whose channel hit its daily
        # upload limit less than 24 h ago (#3385): refused with the advice and
        # `earliestScheduledFor`, which the model offers to schedule_post.
        "youtube_upload_limit",
        # publish_post / schedule_post on a YouTube post the channel owner has
        # not said yes to (`youtube-send-gate.ts`): the answer is the ask
        # (`youtubeConsentNeeded`), and the retry carries `youtube_consent`.
        "youtube_consent_needed",
        # update_post replacing a published video's custom thumbnail
        # (`live-edit-refusals.ts`): YouTube allows custom thumbnails only on
        # a channel with a verified phone number, or refuses a channel that
        # changed too many recently. The refusal says how to verify or when to
        # retry; nothing of ours failed.
        "youtube_thumbnail_unverified_channel",
        "youtube_thumbnail_rate_limited",
        # A Pinterest board id or name the account does not have. The refusal
        # lists the account's boards and how to create one; the model retries
        # with a real one.
        "unknown_pinterest_board",
        "unknown_slack_channel",
        # `attach_media` given a URL outside the workspace's library (#1864).
        # The refusal names add_media(url=...), which imports it.
        "media_not_in_library",
        # Draft input the model fixes and resends (create_post, single or `posts`,
        # through the Next.js drafts route or `_draft_one_post`): more than
        # four versions, an Instagram tag that is not a username, a LinkedIn
        # company tag on the wrong platform, missing from the text or unknown
        # to LinkedIn, and TikTok settings, which only the account owner sets.
        "too_many_variants",
        "invalid_instagram_tag",
        "linkedin_company_wrong_platform",
        "linkedin_company_not_in_text",
        "linkedin_company_invalid",
        "linkedin_company_not_found",
        # LinkedIn failing the Page lookup (its outage, a refused token); a
        # failure of ours files its own $exception where it happens.
        "linkedin_company_lookup_failed",
        "tiktok_settings_need_the_creator",
        # publish_post / schedule_post given `tiktok_settings` for a post on
        # another platform (`resolveTikTokDispatch`, dispatch-settings.ts):
        # the model drops them and resends (#3589). Also the dispatch guard
        # for a stored YouTube spoken language that is not a language code
        # (#3614); the drafting and edit ones are API-only.
        "invalid_option",
        # A Pinterest post scheduled with no board to pin to (createPosts).
        "pinterest_board_required",
        # `add_media` refusals about the caller's own link or file. They carry
        # the code beside a prose `error` (see `_reported_error`); prd scored
        # the 403/429 and DNS ones as defects until 2026-10-30.
        "remote_http_error",
        "fetch_failed",
        "fetch_timeout",
        "blocked_url",
        "not_a_file",
        "private_link",
        "folder_link",
        "empty_folder",
        "design_link",
        "unsupported_type",
        "too_large",
        "empty_file",
        "unsupported_mime_type",
        # `delete_media` on a file still attached to a post.
        "media_in_use",
        # update_post's `newBoardName` refused by Pinterest (a duplicate name,
        # an expired token): relayed with Pinterest's reason.
        "pinterest_board_create_failed",
        # update_post on a post that is neither draft, scheduled nor failed
        # (the composer's rule, shared since the update-post route).
        "post_not_editable",
        # update_post's live edit of a published post (`editPublishedPost`):
        # a platform with no edit, a post with no platform id, a workspace
        # that requires approval, a disconnected account, text the platform
        # refuses before or when it is sent.
        "edit_not_supported_on_platform",
        "live_post_not_found",
        "approval_required",
        "account_unavailable",
        "invalid_text",
        # The same live edit on a YouTube video given a caption track, title,
        # tags or thumbnail that cannot go up (`edit-published-youtube.ts`):
        # refused with what is wrong; the model fixes it and resends.
        "invalid_change",
        "post_not_published",
        # Pinterest refusing Antwork's app access on a live edit (401 code 3,
        # #3231): on our side, not the user's token.
        "app_access_refused",
        # The app timing out on an internal call (a deploy's revision switch,
        # a cold start): the model retries. The latency alerts own the cause.
        "temporarily_unavailable",
        # `add_media(file=...)`: ChatGPT's short-lived download link expired or
        # was refused before the file was fetched; the user re-attaches it.
        "chatgpt_file_expired",
        # `add_media(file=...)`: a ChatGPT attachment that did not finish
        # copying to storage in time; the user uploads it on the Media page.
        "transfer_timeout",
    }
)

# Prose refusals that are equally deliberate — the model asked for something
# that is not there, left out a required argument, or reached for a tool it
# cannot call from where it is.
#
# A heuristic, and allowed to be one: this feeds `failure_class`, a property on
# a product event. It never decides whether an issue is filed, so getting it
# wrong costs a mislabelled row on a chart, not a phantom pull request.
#
# Every alternative below earned its place from a real prd message that scored
# `unexpected` while being the product working as designed. In order: the
# ChatGPT mobile placeholder (`add_media(file=...)`, `attach_chatgpt_file`
# until 2026-10-16), an
# iframe-internal tool called from chat (the since-removed
# `upload_media_inline`), a signed-in-elsewhere user (`get_connection_urls`),
# and two tools telling the model which argument to pass next
# (`get_post_context`, and the since-removed `refresh_post_metrics`), and
# `get_post_context` asked for a platform the workspace has no account on
# (2026-10-09), and `platform_options` naming a setting the platform does not
# have ("Unknown pinterest setting 'link'", 2026-10-16), and a client with a
# stale tool list calling a cut tool (`REMOVED_TOOLS` in server.py, e.g.
# `request_upload_url`), and three on 2026-10-18..19: a
# multi-workspace user's first call without `workspace_id` (the refusal lists
# the workspaces and the retry sets the default), `publish_post` called with no
# target, and `add_media(url=...)` given a chat or gallery page instead of a
# file, and on 2026-10-21 `fetch_platform_posts` for a platform the workspace
# has not connected, and on 2026-10-25 the `add_media(url=...)` rate limit
# ("Too many URL uploads in a short time"), which a Make.com scenario hit ten
# times in two minutes, and on 2026-10-29 `get_post_context` given a stale
# `account_id` ("No active account '<id>' in this workspace", Grok Bot), and on 2026-11-05 `create_post` given both `posts` and `text`
# ("... not both.", ChatGPT), and on 2026-11-07 `fetch_platform_posts` given an
# account id this workspace does not have ("No connected account found with id",
# Claude Code: the pattern above wanted a platform word between). Do NOT add a pattern here
# speculatively — a phrase nothing in prd has said is a phrase that will match
# something we did not intend.
_EXPECTED_MESSAGE = re.compile(
    r"(not found|is required|no fields to update|invalid |must be|"
    r"do not have permission|cannot be empty|access denied|"
    r"did not send|cannot be called|\bneeds an? |provide at least|"
    r"no antwork account found|no active (\w+ )?account|no connected (\w+ )?account found|"
    r"unknown \w+ setting|"
    r"no longer exists|^multiple workspaces|^pass post_ids|is a web page, not a file|"
    r"^too many url uploads|, not both\.$)",
    re.IGNORECASE,
)


# A plan limit doing its job: the user's plan does not allow the call, and the
# answer is the plan page. Not a failure at all, so `$mcp_tool_call` records it
# as `mcp_outcome = "plan_limit"` and leaves `$mcp_is_error` false (#3237), so
# a plan limit never reads as a failed task.
#
# Every plan-limit refusal's `message` carries `limitReply`'s instruction
# (src/lib/billing/limit-reply.ts), so the wording is the one source; the codes
# are the backstop for a refusal that reached the model without it.
_PLAN_LIMIT_MESSAGE = re.compile(r"\ba plan limit, not an error\b", re.IGNORECASE)
_PLAN_LIMIT_CODES = frozenset(
    {
        "post_quota_exceeded",
        "workspace_limit",
        "workspace_limit_reached",
        "analytics_requires_upgrade",
        "comments_requires_upgrade",
        "discovery_requires_upgrade",
        "recurring_requires_upgrade",
        "trigger_requires_upgrade",
        "storage_limit_reached",
        "daily_cap_reached",
        "x_link_requires_paid",
        "x_fair_use_reached",
        "x_link_credits_needed",
    }
)

PLAN_LIMIT = "plan_limit"


@dataclass(frozen=True)
class ToolOutcome:
    """What happened to one `tools/call`."""

    ok: bool
    kind: str | None = None  # transport | protocol | tool | tool_reported
    code: str | None = None
    message: str | None = None

    @property
    def expected(self) -> bool:
        """Whether this is a refusal the product means to make.

        "You are over LinkedIn's character limit" and "create_post threw" are
        both `ok=False`, but only one of them is a defect. Without the split, a
        chart of the error rate is dominated by the product working correctly
        and nobody looks at it twice.
        """
        if self.code in _EXPECTED_CODES or self.plan_limit:
            return True
        return bool(self.message and _EXPECTED_MESSAGE.search(self.message))

    @property
    def plan_limit(self) -> bool:
        """A refusal by the user's plan, which is not an error (#3237)."""
        if self.ok or self.kind != "tool_reported":
            return False
        if self.code in _PLAN_LIMIT_CODES:
            return True
        return bool(self.message and _PLAN_LIMIT_MESSAGE.search(self.message))


OK = ToolOutcome(ok=True)


def is_oversized_request(outcome: ToolOutcome) -> bool:
    """The transport refused the request body as too large (HTTP 413)."""
    return outcome.kind == "transport" and outcome.code == "413"


class MCPToolError(Exception):
    """A tool ran and reported failure — MCP's `isError: true`."""


class MCPProtocolError(Exception):
    """The MCP layer rejected the call before the tool ran."""


class MCPTransportError(Exception):
    """The HTTP response carrying the call failed."""


_EXCEPTION_TYPES: dict[str, type[Exception]] = {
    "tool": MCPToolError,
    "protocol": MCPProtocolError,
    "transport": MCPTransportError,
}


def fingerprint(outcome: ToolOutcome, tool_name: str) -> str:
    """Stable grouping key for one (tool, failure kind, code).

    Error tracking groups exceptions into issues, and an issue is the unit
    Self-driving investigates. Group too coarsely and every MCP failure becomes
    one unactionable issue titled "MCP tool error"; group too finely — by user,
    workspace id, or a message with an id in it — and the same bug files a fresh
    issue on every call, which is how an inbox becomes noise.

    Deliberately excludes the message: two `create_post` validation failures are
    one bug even when they name different fields.
    """
    return f"mcp_tool:{tool_name}:{outcome.kind or 'unknown'}:{outcome.code or 'unknown'}"


def exception_for(outcome: ToolOutcome, tool_name: str) -> Exception:
    """Build the exception that represents this failure.

    The type is the failure kind and the message leads with the tool name, so
    an issue reads as "which tool broke, and how" without opening it.
    """
    exc_type = _EXCEPTION_TYPES.get(outcome.kind or "", MCPToolError)
    detail = outcome.message or "no detail"
    return exc_type(f"{tool_name}: {detail}")


def _clip(value: object, *, collapse: bool = True) -> str:
    text = str(value or "").strip()
    if collapse:
        # Collapse to the first line: multi-line messages are almost always a
        # trace appended to the actual error.
        text = text.splitlines()[0] if text else ""
    else:
        # Flatten every line onto one instead. A pydantic validation error puts
        # its first useless line ("1 validation error for XArguments") first and
        # the field name and reason on the lines after — dropping them leaves the
        # issue undiagnosable. The char cap still bounds a real trace.
        text = " ".join(text.split())
    if len(text) > _MAX_MESSAGE_CHARS:
        return text[:_MAX_MESSAGE_CHARS] + "…"
    return text


def _iter_payloads(body: bytes, content_type: str) -> Iterator[str]:
    """Yield each JSON document in the response.

    StreamableHTTP answers a POST either as `application/json` or as an SSE
    stream, depending on the client's `Accept` header — Claude.ai negotiates
    SSE, Claude Code does not. Both carry the same JSON-RPC envelope, so the
    caller must not have to care which one it got.
    """
    text = body.decode("utf-8", errors="replace")
    if "text/event-stream" in content_type.lower():
        for line in text.splitlines():
            stripped = line.strip()
            if stripped.startswith("data:"):
                yield stripped[len("data:"):].strip()
    else:
        yield text


def _result_text(result: dict) -> str:
    """The human-readable half of a `CallToolResult`."""
    content = result.get("content")
    if not isinstance(content, list):
        return ""
    parts = [
        block.get("text", "")
        for block in content
        if isinstance(block, dict) and block.get("type") == "text"
    ]
    return " ".join(p for p in parts if p)


def _transport_reason(body: bytes) -> str | None:
    """The `error.message` of a JSON error body, clipped; None otherwise."""
    try:
        payload = json.loads(body.decode("utf-8", errors="replace"))
    except Exception:
        # error-reporting: log-only — an error page that is not JSON has no reason to read.
        return None
    error = payload.get("error") if isinstance(payload, dict) else None
    if isinstance(error, dict) and error.get("message"):
        return _clip(error.get("message"), collapse=False)
    return None


def read_tool_outcome(status: int, content_type: str, body: bytes) -> ToolOutcome:
    """Classify one `tools/call` response. Never raises.

    Returns ``OK`` when nothing parseable is found. An unreadable body means we
    could not tell, and inventing a failure would put a phantom issue in error
    tracking — which is worse than under-reporting, because a false issue costs
    review time and, once self-driving is on, a pull request.
    """
    if status >= 400:
        # The SDK's own refusals (a parse or validation error) carry a JSON-RPC
        # error naming why; keep it, or the issue reads only "HTTP 400".
        reason = _transport_reason(body)
        message = f"HTTP {status}: {reason}" if reason else f"HTTP {status}"
        return ToolOutcome(ok=False, kind="transport", code=str(status), message=message)

    for raw in _iter_payloads(body, content_type):
        if not raw:
            continue
        try:
            payload = json.loads(raw)
        except Exception:
            # error-reporting: log-only — this loop scans candidate payloads and
            # most are not JSON. A non-match is the normal case, not a failure.
            continue
        if not isinstance(payload, dict):
            continue

        error = payload.get("error")
        if isinstance(error, dict):
            return ToolOutcome(
                ok=False,
                kind="protocol",
                code=str(error.get("code", "unknown")),
                message=_clip(error.get("message")),
            )

        result = payload.get("result")
        if isinstance(result, dict):
            if result.get("isError") is True:
                return ToolOutcome(
                    ok=False,
                    kind="tool",
                    code="is_error",
                    message=_clip(_result_text(result), collapse=False) or "Tool reported an error",
                )
            reported = _reported_error(result)
            if reported is not None:
                return reported
            return OK

    return OK


def _reported_error(result: dict) -> ToolOutcome | None:
    """The `{"error": "..."}` a tool returned, if it returned one.

    Three restrictions, each closing a specific false positive:

    * **`structuredContent` only**, never the text blocks. A post whose body
      mentions the word "error" is not a failure.
    * **Top level only**, never recursive. `_format_publish_results` answers
      ``{"results": [{"postId": ..., "error": ...}]}`` for a campaign where
      some posts went out and some did not — those are per-item outcomes
      inside a successful call.
    * **A truthy `str` only.** ``{"error": None}`` and ``{"error": ""}`` are not
      failures, and a future nested ``{"error": {...}}`` is left alone rather
      than guessed at.

    A result like ``{"postId": ..., "error": "Post not found."}``
    is intentionally caught: it has other keys, but it genuinely did fail.
    """
    structured = result.get("structuredContent")
    if not isinstance(structured, dict):
        return None

    error = structured.get("error")
    if not isinstance(error, str) or not error.strip():
        return None

    message = _clip(error)
    if _MACHINE_CODE.match(message):
        code = message
        # {"error": "invalid_arguments", "message": "<which argument>"}: keep the
        # sentence, or the event says only the code and nobody can tell which
        # of a tool's refusals fired (#2934).
        detail = structured.get("message")
        if isinstance(detail, str) and detail.strip():
            message = _clip(detail)
    else:
        # A prose `error` may carry its machine code beside it
        # (`_url_upload_failure_response`: {"error": "<sentence>", "code": "fetch_failed"}).
        sibling = structured.get("code")
        code = sibling if isinstance(sibling, str) and _MACHINE_CODE.match(sibling) else "message"
    return ToolOutcome(ok=False, kind="tool_reported", code=code, message=message)


# What a tool returned, as shape and flags only, for `result_summary` on
# `$mcp_tool_call`. The call carries the agent's intent (`$mcp_intent`) but the
# response is dropped in `before_send`, so "did the user get what they asked
# for" could only be guessed from errors and retries. The
# raw response stays out: it holds post text, signed URLs and ids. This keeps
# keys, booleans, numbers, list lengths and the machine codes of a few known
# enum keys, and nothing else.
_SUMMARY_ENUM_KEYS = frozenset(
    {"status", "reason", "code", "error", "platform", "kind", "state", "outcome", "mode", "type"}
)
_SUMMARY_MAX_KEYS = 40
# Field names, not data: some results are maps keyed by account or post id,
# and an id must not become a key in the summary. Generated ids carry digits
# or start upper-case; our field names do neither.
_FIELD_NAME = re.compile(r"^[a-z][a-zA-Z_]{0,39}$")
_SUMMARY_MAX_CHARS = 2000
# Agent-facing fields counted wherever they appear, whatever their shape: the
# flags above only count booleans and enum codes, and these are a dict
# (`proposedTimeConflict`, `mediaRequired`, `settingsRequired`), a list
# (`similarRecent`) or prose (`advice`). Inside `posts[]` they were invisible,
# so whether #2385/#2388 fired could not be read off the event (2026-11-09).
# Presence is counted, never the value.
_SUMMARY_PRESENCE_KEYS = frozenset(
    {
        "proposedTimeConflict",
        "similarRecent",
        "duplicateOf",
        "overLimit",
        "mediaRequired",
        "settingsRequired",
        "advice",
        "autoRetrying",
        "waitingUntil",
        "stale",
    }
)
# What a per-item count keeps when the whole summary runs over the cap.
_SUMMARY_KEPT_ITEM_KEYS = _SUMMARY_PRESENCE_KEYS | {"code", "error"}


def _summary_scalar(key: str, value: object) -> object | None:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, str) and key in _SUMMARY_ENUM_KEYS and _MACHINE_CODE.match(value):
        return value
    return None


def _present(key: str, value: object) -> bool:
    """A `_SUMMARY_PRESENCE_KEYS` field that is set, in any shape but a bool."""
    return key in _SUMMARY_PRESENCE_KEYS and not isinstance(value, bool) and bool(value)


def _summarize_items(items: list) -> dict:
    """Per list of dicts: how many of each enum value, of each true flag, and of
    each presence field set. A per-item prose `error` (one target of a batch
    failing) counts as the code `message`, as `_reported_error` scores it."""
    counts: dict[str, dict[str, int] | int] = {}
    for item in items:
        if not isinstance(item, dict):
            continue
        for key, value in item.items():
            if not _FIELD_NAME.match(str(key)):
                continue
            scalar = _summary_scalar(key, value)
            if scalar is None and key == "error" and isinstance(value, str) and value.strip():
                scalar = "message"
            if scalar is None and _present(key, value):
                scalar = True
            if isinstance(scalar, bool):
                if scalar:
                    counts[key] = int(counts.get(key, 0)) + 1
            elif isinstance(scalar, str):
                bucket = counts.setdefault(key, {})
                if isinstance(bucket, dict):
                    bucket[scalar] = bucket.get(scalar, 0) + 1
    return counts


def summarize_result(result: object) -> dict | None:
    if not isinstance(result, dict):
        return None
    fields = sorted(str(k) for k in result if _FIELD_NAME.match(str(k)))
    keys = fields[:_SUMMARY_MAX_KEYS]
    summary: dict[str, object] = {"keys": keys}
    if len(result) > len(keys):
        summary["otherKeys"] = len(result) - len(keys)
    for key in keys:
        value = result[key]
        if isinstance(value, list):
            summary[key] = len(value)
            items = _summarize_items(value)
            if items:
                summary[f"{key}[]"] = items
        elif isinstance(value, dict):
            nested = {
                k: v for k in value
                if _FIELD_NAME.match(str(k)) and (v := _summary_scalar(k, value[k])) is not None
            }
            if nested:
                summary[key] = nested
            elif _present(key, value):
                summary[key] = True
        else:
            scalar = _summary_scalar(key, value)
            if scalar is None and _present(key, value):
                scalar = True
            if scalar is not None:
                summary[key] = scalar
    if len(json.dumps(summary, default=str)) > _SUMMARY_MAX_CHARS:
        # The selected per-item fields outlive the rest of the item counts.
        trimmed: dict[str, object] = {}
        for k, v in summary.items():
            if k.endswith("[]") and isinstance(v, dict):
                kept = {f: c for f, c in v.items() if f in _SUMMARY_KEPT_ITEM_KEYS}
                if kept:
                    trimmed[k] = kept
            elif not isinstance(v, dict):
                trimmed[k] = v
        summary = trimmed
    if len(json.dumps(summary, default=str)) > _SUMMARY_MAX_CHARS:
        summary = {k: v for k, v in summary.items() if not k.endswith("[]") and not isinstance(v, dict)}
    if len(json.dumps(summary, default=str)) > _SUMMARY_MAX_CHARS:
        summary = {"keys": keys}
    return summary
