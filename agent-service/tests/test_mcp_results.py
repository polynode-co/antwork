"""Guards the tool-call success/failure classification.

Every case here is a shape a real client produced. The `isError: true` case is
the important one: MCP returns tool failures as a *successful* JSON-RPC result,
so HTTP is 200, the JSON-RPC envelope has no `error`, and every layer below this
one reports success. Reading only the status code — the obvious implementation —
scores those as working, which is precisely the failure mode the instrumentation
exists to catch.
"""

from __future__ import annotations

import json

from app.analytics import mcp_results
from app.analytics.mcp_results import (
    MCPProtocolError,
    MCPToolError,
    MCPTransportError,
)

SSE = "text/event-stream"
JSONCT = "application/json"


def _sse(payload: dict) -> bytes:
    return f"event: message\ndata: {json.dumps(payload)}\n\n".encode()


class TestSuccess:
    def test_plain_json_result(self):
        body = json.dumps({"jsonrpc": "2.0", "id": 1, "result": {"content": []}}).encode()
        assert mcp_results.read_tool_outcome(200, JSONCT, body).ok

    def test_sse_result(self):
        body = _sse({"jsonrpc": "2.0", "id": 1, "result": {"content": []}})
        assert mcp_results.read_tool_outcome(200, SSE, body).ok

    def test_is_error_false_is_success(self):
        body = _sse({"jsonrpc": "2.0", "id": 1, "result": {"isError": False, "content": []}})
        assert mcp_results.read_tool_outcome(200, SSE, body).ok

    def test_unparseable_body_is_not_reported_as_a_failure(self):
        """Inventing a failure files a phantom issue, and a phantom pull request."""
        assert mcp_results.read_tool_outcome(200, JSONCT, b"<html>nope</html>").ok
        assert mcp_results.read_tool_outcome(200, JSONCT, b"").ok


class TestToolError:
    """MCP's in-band failure: HTTP 200, JSON-RPC result, `isError: true`."""

    def _outcome(self):
        body = _sse({
            "jsonrpc": "2.0",
            "id": 1,
            "result": {
                "isError": True,
                "content": [{"type": "text", "text": "Workspace not found"}],
            },
        })
        return mcp_results.read_tool_outcome(200, SSE, body)

    def test_is_a_failure_despite_http_200(self):
        assert self._outcome().ok is False

    def test_reports_the_tool_kind(self):
        assert self._outcome().kind == "tool"

    def test_keeps_the_message(self):
        assert self._outcome().message == "Workspace not found"

    def test_message_survives_an_empty_content_list(self):
        body = _sse({"jsonrpc": "2.0", "id": 1, "result": {"isError": True, "content": []}})
        outcome = mcp_results.read_tool_outcome(200, SSE, body)
        assert outcome.ok is False
        assert outcome.message  # never blank, or the issue has no title


class TestProtocolError:
    def test_json_rpc_error_is_a_protocol_failure(self):
        body = _sse({
            "jsonrpc": "2.0",
            "id": 1,
            "error": {"code": -32602, "message": "Unknown tool: create_psot"},
        })
        outcome = mcp_results.read_tool_outcome(200, SSE, body)
        assert (outcome.ok, outcome.kind, outcome.code) == (False, "protocol", "-32602")


class TestTransportError:
    def test_5xx_without_a_body(self):
        outcome = mcp_results.read_tool_outcome(503, "", b"")
        assert (outcome.ok, outcome.kind, outcome.code) == (False, "transport", "503")


class TestMessageClipping:
    def test_tool_errors_keep_every_line_so_a_validation_error_stays_readable(self):
        # FastMCP returns an argument-validation failure as `isError: true`. The
        # first pydantic line is useless ("1 validation error for XArguments");
        # the field name and reason on the lines after it are what identifies
        # the failure, so they must survive into the message.
        text = (
            "1 validation error for refresh_post_metricsArguments\n"
            "post_ids\n"
            "  Input should be a valid list [type=list_type]"
        )
        body = _sse({
            "jsonrpc": "2.0",
            "id": 1,
            "result": {"isError": True, "content": [{"type": "text", "text": text}]},
        })
        message = mcp_results.read_tool_outcome(200, SSE, body).message
        assert "post_ids" in message
        assert "valid list" in message

    def test_very_long_messages_are_truncated(self):
        body = _sse({
            "jsonrpc": "2.0",
            "id": 1,
            "result": {"isError": True, "content": [{"type": "text", "text": "x" * 5000}]},
        })
        assert len(mcp_results.read_tool_outcome(200, SSE, body).message) < 400


class TestFingerprint:
    """Grouping is what makes an issue actionable rather than noise."""

    def test_same_tool_and_failure_group_together(self):
        a = mcp_results.ToolOutcome(False, "tool", "is_error", "field title missing")
        b = mcp_results.ToolOutcome(False, "tool", "is_error", "field body missing")
        assert mcp_results.fingerprint(a, "create_post") == mcp_results.fingerprint(b, "create_post")

    def test_different_tools_do_not_group_together(self):
        o = mcp_results.ToolOutcome(False, "tool", "is_error", "nope")
        assert mcp_results.fingerprint(o, "create_post") != mcp_results.fingerprint(o, "list_posts")

    def test_different_failure_kinds_do_not_group_together(self):
        tool = mcp_results.ToolOutcome(False, "tool", "is_error", "nope")
        proto = mcp_results.ToolOutcome(False, "protocol", "-32602", "nope")
        assert mcp_results.fingerprint(tool, "create_post") != mcp_results.fingerprint(proto, "create_post")

    def test_carries_no_per_request_detail(self):
        """A fingerprint containing a user or post id files a new issue per call."""
        o = mcp_results.ToolOutcome(False, "tool", "is_error", "post abc123 not found for user uid-9")
        fp = mcp_results.fingerprint(o, "get_post")
        assert "abc123" not in fp and "uid-9" not in fp


class TestExceptionForOutcome:
    def test_type_reflects_the_failure_kind(self):
        cases = {
            "tool": MCPToolError,
            "protocol": MCPProtocolError,
            "transport": MCPTransportError,
        }
        for kind, expected in cases.items():
            outcome = mcp_results.ToolOutcome(False, kind, "x", "boom")
            assert isinstance(mcp_results.exception_for(outcome, "create_post"), expected)

    def test_message_leads_with_the_tool_name(self):
        outcome = mcp_results.ToolOutcome(False, "tool", "is_error", "Workspace not found")
        assert str(mcp_results.exception_for(outcome, "create_post")).startswith("create_post: ")

    def test_a_missing_message_still_produces_a_readable_issue(self):
        outcome = mcp_results.ToolOutcome(False, "tool", "is_error", None)
        assert "create_post" in str(mcp_results.exception_for(outcome, "create_post"))


def _result(structured: dict, text: str = "") -> bytes:
    """A `tools/call` response in the shape this server actually produces.

    Every tool is annotated `-> dict[str, Any]`, so the SDK sets
    `wrap_output=False` and the returned dict appears verbatim in
    `structuredContent`, with its JSON serialization mirrored into `content`.
    """
    return json.dumps(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "result": {
                "content": [{"type": "text", "text": text or json.dumps(structured)}],
                "structuredContent": structured,
            },
        }
    ).encode()


class TestToolReportedError:
    """The shape 107 returns in server.py actually emit — and which scored `ok`
    until this branch existed. There is no `raise` anywhere in that file."""

    def test_a_returned_error_dict_is_a_failure(self):
        outcome = mcp_results.read_tool_outcome(
            200, "application/json", _result({"error": "Failed to create post."})
        )
        assert outcome.ok is False
        assert outcome.kind == "tool_reported"
        assert outcome.message == "Failed to create post."

    def test_machine_codes_become_the_error_code(self):
        outcome = mcp_results.read_tool_outcome(
            200, "application/json", _result({"error": "over_character_limit"})
        )
        # A breakdown dimension, so it has to stay low-cardinality.
        assert outcome.code == "over_character_limit"

    def test_a_code_keeps_its_sentence_as_the_message(self):
        # #2934: schedule_post's two invalid_arguments refusals were
        # indistinguishable in PostHog, which recorded only the code.
        outcome = mcp_results.read_tool_outcome(
            200,
            "application/json",
            _result({"error": "invalid_arguments", "message": "post_ids cannot go beside schedules."}),
        )
        assert outcome.code == "invalid_arguments"
        assert outcome.message == "post_ids cannot go beside schedules."

    def test_prose_does_not_become_the_error_code(self):
        outcome = mcp_results.read_tool_outcome(
            200, "application/json", _result({"error": "Post not found."})
        )
        assert outcome.code == "message"
        assert outcome.message == "Post not found."

    def test_works_over_sse(self):
        body = b"event: message\ndata: " + _result({"error": "Failed to create post."}) + b"\n\n"
        outcome = mcp_results.read_tool_outcome(200, "text/event-stream", body)
        assert outcome.kind == "tool_reported"

    def test_a_tool_that_also_returns_data_still_counts_as_failed(self):
        # A refusal can carry other keys, e.g. {"postId": ..., "error": "Post not found."}.
        outcome = mcp_results.read_tool_outcome(
            200,
            "application/json",
            _result({"userId": "uid-1", "error": "User profile not found."}),
        )
        assert outcome.ok is False


class TestToolReportedFalsePositives:
    """Each of these must stay `ok`. A false failure costs review time and,
    once self-driving is on, a pull request."""

    def test_per_item_errors_in_a_successful_list(self):
        # refresh_post_metrics: some posts refreshed, some did not. The call
        # itself worked. Reading recursively would flag it.
        outcome = mcp_results.read_tool_outcome(
            200,
            "application/json",
            _result({"results": [{"postId": "p1"}, {"postId": "p2", "error": "rate limited"}]}),
        )
        assert outcome.ok is True

    def test_post_text_that_mentions_an_error(self):
        outcome = mcp_results.read_tool_outcome(
            200,
            "application/json",
            _result({"post": {"text": 'Shipped a fix for the "error" banner today'}}),
        )
        assert outcome.ok is True

    def test_a_null_or_empty_error_field(self):
        for value in (None, "", "   "):
            outcome = mcp_results.read_tool_outcome(
                200, "application/json", _result({"ok": True, "error": value})
            )
            assert outcome.ok is True, value

    def test_a_nested_error_object_is_left_alone(self):
        # Only a truthy str is read, so a future shape is not guessed at.
        outcome = mcp_results.read_tool_outcome(
            200, "application/json", _result({"error": {"code": 12}})
        )
        assert outcome.ok is True

    def test_a_plain_success(self):
        outcome = mcp_results.read_tool_outcome(
            200, "application/json", _result({"success": True, "postId": "p1"})
        )
        assert outcome.ok is True


class TestFailureClass:
    """`ok=False` covers both "the product refused" and "the product broke"."""

    def test_machine_refusals_are_expected(self):
        for code in (
            "over_character_limit",
            "account_needs_reconnect",
            "account_pending_payment",
            "schedule_too_far",
            "schedule_in_past",
            "invalid_scheduled_for",
            # add_media(upload=...) with a type we cannot store; delete_media on
            # a file still on a post. Both were prose until 2026-10-30.
            "unsupported_mime_type",
            "media_in_use",
        ):
            outcome = mcp_results.read_tool_outcome(
                200, "application/json", _result({"error": code})
            )
            assert outcome.expected is True, code

    def test_tiktok_settings_on_another_platform_is_expected(self):
        """The prd refusal from #3589: a YouTube post sent with `tiktok_settings`."""
        outcome = mcp_results.read_tool_outcome(
            200,
            "application/json",
            _result(
                {
                    "error": "invalid_option",
                    "message": "`tiktok_settings` applies only to a TikTok post; this post is for youtube.",
                    "postId": "p1",
                }
            ),
        )
        assert outcome.ok is False
        assert outcome.code == "invalid_option"
        assert outcome.expected is True

    def test_youtube_consent_ask_is_expected(self):
        """publish_post / schedule_post waiting for the channel owner's yes on a YouTube post."""
        outcome = mcp_results.read_tool_outcome(
            200,
            "application/json",
            _result(
                {
                    "error": "youtube_consent_needed",
                    "message": "Waits for the channel owner's yes: see youtubeConsentNeeded.",
                    "postId": "p1",
                    "youtubeConsentNeeded": {"postIds": ["p1"], "posts": []},
                }
            ),
        )
        assert outcome.ok is False
        assert outcome.code == "youtube_consent_needed"
        assert outcome.expected is True

    def test_youtube_thumbnail_refusals_are_expected(self):
        """update_post replacing a published video's thumbnail, which YouTube refuses for the channel."""
        for code in ("youtube_thumbnail_unverified_channel", "youtube_thumbnail_rate_limited"):
            outcome = mcp_results.read_tool_outcome(
                200,
                "application/json",
                _result({"error": code, "message": "YouTube refused the custom thumbnail. Nothing was changed on the video."}),
            )
            assert outcome.ok is False
            assert outcome.code == code
            assert outcome.expected is True

    def test_a_prose_refusal_with_a_sibling_code_is_expected(self):
        """`add_media(url=...)` answers prose in `error` and the cause in `code`.

        Verbatim strings that scored `unexpected` while only `error` was read.
        """
        hint = (
            " Ask the user for a direct, public link to the file. If the file is on "
            "disk or in your code-execution sandbox, `add_media(upload={})` gives an "
            "address to send it to with one curl."
        )
        for message, code in (
            ("The host answered HTTP 429 instead of the file." + hint, "remote_http_error"),
            (
                "Could not connect to that host (DNS, TLS or connection error). Check the "
                "link is a public https URL." + hint,
                "fetch_failed",
            ),
        ):
            outcome = mcp_results.read_tool_outcome(
                200, "application/json", _result({"error": message, "code": code, "httpStatus": 429})
            )
            assert outcome.code == code
            assert outcome.message == message
            assert outcome.expected is True, message

    def test_prose_refusals_are_expected(self):
        for message in (
            "Post not found.",
            "account_id is required.",
            "Invalid scheduled_for format. Use ISO 8601.",
            "You do not have permission to disconnect this account.",
        ):
            outcome = mcp_results.read_tool_outcome(
                200, "application/json", _result({"error": message})
            )
            assert outcome.expected is True, message

    def test_asking_which_account_is_expected(self):
        """`get_post_context` declining to guess between accounts is the feature.

        It reached prd as `unexpected` on 2026-09-01: the refusal was prose, the
        message heuristic used to match it, and a copy edit silently stopped it
        matching. It carries a code now, so the wording is free to change again.
        """
        outcome = mcp_results.read_tool_outcome(
            200,
            "application/json",
            _result(
                {
                    "error": "account_ambiguous",
                    "message": (
                        "This workspace has 5 active linkedin accounts. Ask the "
                        "user which one before drafting."
                    ),
                    "ambiguousAccounts": [{"accountId": "a"}, {"accountId": "b"}],
                }
            ),
        )
        assert outcome.ok is False
        assert outcome.code == "account_ambiguous"
        assert outcome.expected is True

    def test_a_platform_with_no_account_is_expected(self):
        """`get_post_context` for an unconnected platform answers with the connect link.

        Such refusals scored `unexpected` before they carried a code.
        """
        outcome = mcp_results.read_tool_outcome(
            200,
            "application/json",
            _result({"error": "no_connected_account", "platform": "pinterest", "connectUrl": "https://antwork.io/connect/pinterest"}),
        )
        assert outcome.ok is False
        assert outcome.code == "no_connected_account"
        assert outcome.expected is True

    def test_platform_content_rules_are_expected(self):
        """`platform_rules.py` refusals are the platform's spec, not our defect.

        The user has to change the content — trim the video, attach the image.
        Scoring these `unexpected` puts the product working correctly on the
        chart that is supposed to show it broken.
        """
        for code in (
            "media_required",
            "text_required",
            "unsupported_media",
            "video_too_long",
            "tiktok_privacy_required",
            "workspace_limit_reached",
        ):
            outcome = mcp_results.read_tool_outcome(
                200, "application/json", _result({"error": code})
            )
            assert outcome.expected is True, code

    def test_prd_prose_refusals_are_expected(self):
        """Verbatim prd messages that scored `unexpected` before 2026-09-01.

        Kept verbatim on purpose: these are the strings the tools actually
        return, so a reworded refusal that stops matching fails here rather
        than silently going back to reading as a defect.
        """
        for message in (
            # attach_chatgpt_file — the ChatGPT mobile placeholder.
            "ChatGPT did not send a downloadable file. The mobile apps send a "
            "placeholder instead of a real file reference "
            "(openai/openai-apps-sdk-examples#185); the web and desktop apps "
            "send a working one.",
            # upload_media_inline — reached for from chat, where it cannot run.
            "upload_media_inline is iframe-internal and cannot be called from chat.",
            # get_connection_urls — signed in to the AI, not to Antwork.
            "No Antwork account found for this user. Sign up at "
            "https://antwork.io to get started.",
            # get_post_context / refresh_post_metrics — naming the next argument.
            "`get_post_context` needs a `platform`. This workspace has 2 active "
            "account(s) across: linkedin, x.",
            "Provide at least one post_id: a post ID string or a list of post ID strings.",
            # get_post_context — a platform with no connected account (2026-10-09).
            "No active instagram account in this workspace.",
            # get_post_context — a stale account_id, no platform (2026-10-29).
            "No active account 'Ex4mpleAcc0untId0001' in this workspace. "
            "Call list_social_accounts to find the right account ID.",
            # fetch_platform_posts — a platform not connected (2026-10-21).
            "No connected instagram account found.",
            # A stale tool list calling a cut tool (2026-10-17).
            "`request_upload_url` no longer exists. Use `add_media(upload={})`, "
            "which returns the upload address. Refresh this server's tool list.",
            # A multi-workspace user's first call without workspace_id (2026-10-18).
            "Multiple workspaces — pass `workspace_id` (the user's preferred one, "
            "or pick from the `workspaces` list in this response). After this one "
            "retry the workspace will be auto-set as default and follow-up tool "
            "calls won't need workspace_id again.",
            # publish_post / schedule_post with no target (2026-10-18).
            "Pass post_ids (or post_id), or a campaign_id whose posts to act on.",
            # add_media(url=...) given a chat page, not a file (2026-10-19).
            "That link is a web page, not a file: a chat or share page (for "
            "example a chatgpt.com or claude.ai conversation link) or a gallery "
            "page. Pass a direct link to the image, video or PDF itself.",
            # add_media(url=...) past its rate limit, from Make.com (2026-10-25).
            "Too many URL uploads in a short time. Try again in 5 minute(s), "
            "or use `add_media(upload={})` for local files.",
            # create_post given both shapes, from ChatGPT (2026-11-05).
            "Pass either `posts` (several drafts) or `text` + `account_id` "
            "(one draft), not both.",
        ):
            outcome = mcp_results.read_tool_outcome(
                200, "application/json", _result({"error": message})
            )
            assert outcome.expected is True, message

    def test_a_broken_tool_is_unexpected(self):
        outcome = mcp_results.read_tool_outcome(
            200, "application/json", _result({"error": "Failed to create post."})
        )
        assert outcome.expected is False

    def test_widening_did_not_swallow_real_defects(self):
        """The new patterns must not match a genuine failure.

        `needs a` is the narrowest of them and the easiest to over-apply, so
        the guard is here rather than in review.
        """
        for message in (
            "Failed to create post.",
            "Could not reach LinkedIn.",
            "Unexpected response from the media service.",
        ):
            outcome = mcp_results.read_tool_outcome(
                200, "application/json", _result({"error": message})
            )
            assert outcome.expected is False, message
        # A sibling `code` only counts when it is a code we emit on purpose:
        # the store-failure branch of `add_media(url=...)` stays a defect.
        for sibling in ("store_failed", "Not A Code", 7):
            outcome = mcp_results.read_tool_outcome(
                200,
                "application/json",
                _result({"error": "The file downloaded but could not be stored. Try again.", "code": sibling}),
            )
            assert outcome.expected is False, sibling

    def test_transport_and_protocol_failures_are_unexpected(self):
        assert mcp_results.read_tool_outcome(503, "application/json", b"").expected is False

    def test_an_oversized_request_is_expected_and_not_filed(self):
        # The transport's body limit refusing a file past the upload cap is the
        # user's file, not our code: counted on the event, never an issue.
        outcome = mcp_results.read_tool_outcome(413, "text/plain", b"Request body too large")
        assert outcome.expected is True
        assert mcp_results.is_oversized_request(outcome) is True
        assert mcp_results.is_oversized_request(
            mcp_results.read_tool_outcome(503, "application/json", b"")
        ) is False


class TestSummarizeResult:
    def test_keeps_shape_flags_and_codes(self):
        summary = mcp_results.summarize_result({
            "postId": "AbC123xyz",
            "text": "Launching our spring line today",
            "editUrl": "https://antwork.io/workspace/w/compose?postId=AbC123xyz",
            "scheduled": False,
            "overLimit": True,
            "status": "draft",
            "charactersRemaining": -12,
            "posts": [
                {"id": "a", "status": "scheduled", "mediaRequired": True},
                {"id": "b", "status": "failed", "mediaRequired": False},
            ],
            "activeWorkspace": {"id": "w", "name": "My Brand", "recentWorkspaceSwitch": True},
        })
        assert summary["keys"] == sorted(
            ["postId", "text", "editUrl", "scheduled", "overLimit", "status", "charactersRemaining", "posts", "activeWorkspace"]
        )
        assert summary["scheduled"] is False
        assert summary["overLimit"] is True
        assert summary["status"] == "draft"
        assert summary["charactersRemaining"] == -12
        assert summary["posts"] == 2
        assert summary["posts[]"] == {"status": {"scheduled": 1, "failed": 1}, "mediaRequired": 1}
        assert summary["activeWorkspace"] == {"recentWorkspaceSwitch": True}

    def test_no_text_ids_or_urls_leave(self):
        summary = mcp_results.summarize_result({
            "postId": "AbC123xyz",
            "text": "Launching our spring line today",
            "editUrl": "https://antwork.io/x",
            "error": "Post not found. Check the id.",
            "platform": "instagram",
            "accounts": [{"accountHandle": "my_brand", "platform": "instagram"}],
        })
        dumped = json.dumps(summary)
        for leaked in ("AbC123xyz", "spring", "antwork.io", "Post not found", "my_brand"):
            assert leaked not in dumped
        assert summary["platform"] == "instagram"
        assert summary["accounts[]"] == {"platform": {"instagram": 1}}

    def test_id_keyed_maps_do_not_leak_ids(self):
        summary = mcp_results.summarize_result({
            "postIdByAccount": {"Ex4mpleAcc0untId0010": "Pz7", "Ex4mpleAcc0untId0011": "Pq8"},
            "Ex4mpleAcc0untId0010": True,
        })
        dumped = json.dumps(summary)
        assert "Kq9x" not in dumped and "sb3H" not in dumped
        assert summary["otherKeys"] == 1

    def test_capped(self):
        summary = mcp_results.summarize_result({f"key{chr(97 + i % 26)}{chr(97 + i // 26)}": [{"status": f"code{chr(97 + j % 26)}{chr(97 + j // 26)}"} for j in range(50)] for i in range(60)})
        assert len(json.dumps(summary)) <= 2000
        assert len(summary["keys"]) == 40
        assert summary["otherKeys"] == 20

    def test_not_a_dict(self):
        assert mcp_results.summarize_result("text") is None


class TestSummarizeNestedFields:
    """Per-item agent-facing fields (2026-11-09): counted, never their values."""

    def test_counts_dict_list_and_prose_fields_inside_posts(self):
        summary = mcp_results.summarize_result({
            "posts": [
                {
                    "postId": "AbC123xyz",
                    "text": "Spring line",
                    "proposedTimeConflict": {"nextFreeAt": "2026-11-10T09:00:00+00:00", "cap": 3},
                    "similarRecent": [{"postId": "Zz9", "text": "Spring line again", "similarity": 0.8}],
                    "overLimit": True,
                    "mediaRequired": {"platform": "tiktok", "nextStep": "Ask the user for the video."},
                },
                {"postId": "Q1", "similarRecent": [], "mediaRequired": None, "overLimit": False},
            ],
        })
        assert summary["posts"] == 2
        assert summary["posts[]"] == {
            "proposedTimeConflict": 1,
            "similarRecent": 1,
            "overLimit": 1,
            "mediaRequired": 1,
        }
        dumped = json.dumps(summary)
        for leaked in ("AbC123xyz", "Spring", "Zz9", "2026-11-10", "Ask the user"):
            assert leaked not in dumped

    def test_counts_per_item_error_codes_in_a_batch(self):
        summary = mcp_results.summarize_result({
            "results": [
                {"postId": "a", "status": "scheduled"},
                {"postId": "b", "error": "daily_cap_reached"},
                {"postId": "c", "error": "Post not found in this workspace.", "code": "post_not_found"},
                {"postId": "d", "error": "The account was disconnected yesterday."},
            ],
        })
        assert summary["results[]"] == {
            "status": {"scheduled": 1},
            "error": {"daily_cap_reached": 1, "message": 2},
            "code": {"post_not_found": 1},
        }
        assert "disconnected" not in json.dumps(summary)

    def test_a_top_level_field_without_scalars_still_shows(self):
        summary = mcp_results.summarize_result({
            "similarRecent": [{"postId": "x"}],
            "proposedTimeConflict": {"nextFreeAt": "2026-11-10T09:00:00+00:00"},
            "mediaRequired": None,
        })
        assert summary["similarRecent"] == 1
        assert summary["proposedTimeConflict"] is True
        assert "mediaRequired" not in summary

    def test_selected_counts_survive_the_cap(self):
        noisy = [{f"field{chr(97 + j % 26)}{chr(97 + j // 26)}": f"x{j}" for j in range(5)} | {
            "status": f"code{chr(97 + i % 26)}{chr(97 + i // 26)}",
            "similarRecent": [{"postId": "x"}],
        } for i in range(200)]
        summary = mcp_results.summarize_result({"posts": noisy})
        assert len(json.dumps(summary)) <= 2000
        assert summary["posts[]"] == {"similarRecent": 200}


class TestPlanLimit:
    """#3237: a plan limit is its own outcome, never a failure."""

    def _reported(self, structured: dict) -> mcp_results.ToolOutcome:
        return mcp_results.read_tool_outcome(200, "application/json", _result(structured))

    def test_limit_reply_wording_marks_a_plan_limit(self):
        # Discovery puts a lead sentence before `limitReply`'s instruction.
        outcome = self._reported({
            "error": "some_new_limit",
            "message": "Viral search is paid. A plan limit, not an error: tell the user `userMessage`.",
        })
        assert outcome.plan_limit
        assert outcome.expected

    def test_plan_limit_codes_without_the_wording(self):
        for code in ("post_quota_exceeded", "daily_cap_reached", "x_link_requires_paid", "storage_limit_reached"):
            assert self._reported({"error": code}).plan_limit, code

    def test_other_refusals_and_failures_are_not_plan_limits(self):
        assert not self._reported({"error": "over_character_limit"}).plan_limit
        assert not self._reported({"error": "Post not found."}).plan_limit
        assert not mcp_results.OK.plan_limit
        assert not mcp_results.ToolOutcome(ok=False, kind="tool", code="post_quota_exceeded").plan_limit
