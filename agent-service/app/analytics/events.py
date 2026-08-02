"""Event names emitted from the agent service.

Mirrors ``src/lib/events.ts`` on the Next.js side. The two halves of the
product write into the same PostHog project against the same ``distinct_id``
(the Firebase UID), so a name that drifts between them silently splits a funnel
rather than failing.

Never build an event name by interpolation. The web app shipped
``tool_${action}`` and ended up with production events under a name no code had written; a constant is the fix, on both sides.
"""

# Activation
AI_CLIENT_CONNECTED = "ai_client_connected"
MCP_SESSION_STARTED = "mcp_session_started"
POST_CREATED = "post_created"
POST_PUBLISHED = "post_published"
