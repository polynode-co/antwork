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
# legitimately expires. See the tier table in CLAUDE.md.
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

MCP_SESSION_STARTED = "mcp_session_started"

# Tool-level usage. Replaces the Firestore `mcp_tool_calls` collection (and the
# datalake's `mcp_usage_daily` model built on it), retired 2026-08-02.
#
# One per tool call, read-only tools included, so keep it OUT of activation
# funnels — it answers "which tools get traction", not "did this user activate".
#
# `_invoked`, not `_called`: `mcp_tool_called` collides with PostHog's built-in
# MCP taxonomy (they ship `$mcp_tool_call` as "the canonical replacement for the
# legacy `mcp_tool_call`"). PostHog filed our events under its own schema and
# rendered them as "MCP tool called — in-tree (legacy)" — a name and a
# deprecation marker we neither chose nor control. The tell was that
# `mcp_tool_called` did not appear in this project's event list while our other
# custom events did.
#
# ONE event for all 39 tools, with the tool as a `tool_name` PROPERTY. Never
# split this per tool: a new event name per tool means every new tool is
# silently missing from every existing insight, and "total tool calls" becomes
# an enumeration that goes stale on the next release. The same reasoning killed
# the computed `tool_${action}` names on the web side.
MCP_TOOL_INVOKED = "mcp_tool_invoked"
POST_CREATED = "post_created"

# NOTE: there is deliberately no POST_PUBLISHED here. Publishing is owned by the
# Next.js Cloud Tasks worker, which is the only code that knows a post actually
# reached the platform — this service only ever queues one. A constant with no
# emitter is an invitation to add a second, and two emitters for one event is a
# double count nobody notices until the numbers are already wrong.
