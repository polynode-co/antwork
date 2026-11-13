/** Where the MCP server lives, and who we say we are. */

/**
 * Production MCP endpoint.
 *
 * There is no trailing slash and there must never be one: the agent-service
 * routes MCP with an ASGI middleware that matches `scope["path"] != "/mcp"`
 * exactly, so `POST /mcp/` never reaches the handler and falls through to
 * FastAPI as a 404 — a failure that reads like a routing bug rather than a
 * client bug. `new URL()` and most HTTP clients will happily add one.
 */
export const DEFAULT_MCP_URL = 'https://api.antwork.io/mcp'

export function mcpUrl(): string {
  const raw = process.env.ANTWORK_MCP_URL || DEFAULT_MCP_URL
  return raw.replace(/\/+$/, '')
}

/** Sent in `initialize`; the server stores it as the OAuth client's display name. */
export const CLIENT_NAME = 'Antwork CLI'
export const CLIENT_VERSION = '0.3.0'

/**
 * Requested at first login, all four of them, always.
 *
 * `write` implies `read` server-side, but `publish` and `media` are checked
 * explicitly (`agent-service/app/mcp/auth.py`). Asking for a narrower set now
 * and widening later forces the user through the whole browser consent flow
 * again, so there is nothing to gain by being frugal here.
 */
export const SCOPES = 'read write publish media'

/** Protocol version we advertise. The server accepts several; this is current. */
export const MCP_PROTOCOL_VERSION = '2025-06-18'
