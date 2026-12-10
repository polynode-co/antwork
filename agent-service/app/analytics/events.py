"""Event names emitted from the agent service.

Mirrors ``src/lib/events.ts`` on the Next.js side. The two halves of the
product write into the same PostHog project against the same ``distinct_id``
(the Firebase UID), so a name that drifts between them silently splits a funnel
rather than failing.

Never build an event name by interpolation. The web app shipped
``tool_${action}`` and ended up with production events under a name no code had written; a constant is the fix, on both sides.
"""

# Activation

# The first step of the activation funnel, and the only event in this file with
# an emitter on both sides of the product. That is normally the thing this
# module warns against — but an account can come into existence in either half,
# and a `sign_up` that fires only for web signups undercounts by exactly the
# MCP-first population, who are the users this product was repositioned around.
#
# Made safe by a shared durable latch rather than by convention: both emitters
# claim `users/{uid}.signupEventCapturedAt` in a transaction before sending, so
# whichever surface reaches an account first wins and the other is a no-op. See
# `claim_signup_event` here and `captureSignUpOnce` in `src/lib/signup-event.ts`.
# Do NOT add a third emitter without going through the same claim.
SIGN_UP = "sign_up"

AI_CLIENT_CONNECTED = "ai_client_connected"

# The other half of AI_CLIENT_CONNECTED, and the reason it exists: a connection
# ENDING without the user asking. When a refresh token is rejected the client
# has no move left but to send the user back through the consent screen, and
# `ai_client_connected` fires again when they approve — indistinguishable from a
# user who simply ran `/mcp` a second time.
#
# One prd user re-consented on 2026-08-31, six days into a thirty-day refresh
# TTL, and nothing in the data could say whether their grant had broken. That is
# a product outcome to COUNT (a grant died, the user paid for it in friction),
# not an `$exception` — there is no line of ours to change when a token
# legitimately expires. See the tier table in AGENTS.md.
AI_CLIENT_RECONNECT_REQUIRED = "ai_client_reconnect_required"

# The deliberate end of a connection, and the one churn signal the other two
# events cannot produce. `ai_client_reconnect_required` says a grant broke;
# this says a person chose to remove us. Claude.ai calls RFC 7009 /revoke on
# disconnect (twice — an access_token hint we no-op, then the refresh token),
# so the moment is observable; before this event it reached nothing but a log
# line.
#
# A product event, not an `$exception`: a user disconnecting is an outcome to
# count, and there is no line of ours to change when it happens. Pairs with
# `ai_client_connected` on the same `distinct_id` for a retention curve.
#
# Absent from this event: the client that deletes its local config and never
# calls /revoke. Nothing observes that — the grant just expires on its 30-day
# TTL. Do not read a low disconnect count as low churn.
AI_CLIENT_DISCONNECTED = "ai_client_disconnected"

# `mcp_session_started` (one per MCP handshake, deduped) was removed on
# 2026-10-17. It tracked a client process loading the connector, not a person
# acting, and PostHog's `$mcp_tools_list` now records the same thing on both
# protocols. Its history stays queryable under the old name.

# Tool-level usage is PostHog's own `$mcp_tool_call`, captured by the
# `posthog.mcp` SDK (`app/analytics/mcp_sdk.py`) since 2026-10-17. It replaced
# `mcp_tool_invoked`, which carried the same `tool_name` / `status` /
# `failure_class` / `client_surface` columns; the `mcp_tool_calls` saved view
# in PostHog joins the two at the cutover.
#
# One per tool call, read-only tools included, so keep it OUT of activation
# funnels — it answers "which tools get traction", not "did this user activate".
# The name is PostHog's, so it lives in `mcp_sdk.TOOL_CALL_EVENT`, not here.
POST_CREATED = "post_created"

# The AI acting on the second-network offer a first `publish_post` carried
# (#3626): get_connection_urls for a connect offer, create_post for the offered
# account for a draft one. `second_network_offer_shown` (MCP) is captured by
# Next.js, which decides the offer; both names are in `src/lib/events.ts`.
SECOND_NETWORK_OFFER_ACCEPTED = "second_network_offer_accepted"

# The self-hosted relay (`app/relay/`): an MCP connection forwarded to someone's
# own Antwork instance. `distinct_id` is the connection (`selfhosted:<id>`), not
# a Firebase user, so each connection counts on its own. Counts only: a JSON-RPC
# method name, an HTTP status, a reason code, the instance version. Never the
# instance's address, a tool's arguments or anything a tool answered.
SELF_HOSTED_RELAY_CONNECTED = "self_hosted_relay_connected"
SELF_HOSTED_RELAY_CALL = "self_hosted_relay_call"
SELF_HOSTED_RELAY_ERROR = "self_hosted_relay_error"
SELF_HOSTED_RELAY_DISCONNECTED = "self_hosted_relay_disconnected"

# NOTE: there is deliberately no POST_PUBLISHED here. Publishing is owned by the
# Next.js Cloud Tasks worker, which is the only code that knows a post actually
# reached the platform — this service only ever queues one. A constant with no
# emitter is an invitation to add a second, and two emitters for one event is a
# double count nobody notices until the numbers are already wrong.
