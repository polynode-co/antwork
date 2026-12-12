import { CLIENT_NAME, CLIENT_VERSION, MCP_PROTOCOL_VERSION, mcpUrl } from './config.js'
import { accessToken } from './oauth.js'

interface JsonRpcError {
  code: number
  message: string
}

interface JsonRpcResponse {
  result?: {
    content?: Array<{ type: string; text?: string }>
    structuredContent?: Record<string, unknown>
    isError?: boolean
  }
  error?: JsonRpcError
}

/** A tool refused the request for a reason the user can act on. */
export class ToolError extends Error {
  constructor(
    message: string,
    readonly detail?: unknown
  ) {
    super(message)
    this.name = 'ToolError'
  }
}

let nextId = 1

async function rpc(method: string, params: Record<string, unknown>, token: string): Promise<JsonRpcResponse> {
  const res = await fetch(mcpUrl(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      // `json_response=True` on the server, so SSE is not required and asking
      // for it would only widen what we have to parse.
      Accept: 'application/json',
      'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
      // No `Origin` header, deliberately. The server allows a missing Origin
      // ("native, non-browser clients") but validates it when present, so the
      // safest value is none at all.
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
    // A redirect here would almost certainly be to `/mcp/`, which 404s. Failing
    // loudly beats silently following it and reporting "not found".
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  })

  if (res.status === 404) {
    throw new Error(
      `MCP endpoint not found at ${mcpUrl()}.\n` +
        'If that URL ends in a slash, drop it — the server matches /mcp exactly.'
    )
  }
  if (res.status === 401) {
    const err = new Error('unauthorized') as Error & { status?: number }
    err.status = 401
    throw err
  }
  if (!res.ok) {
    throw new Error(`MCP request failed (HTTP ${res.status}): ${await res.text()}`)
  }
  return (await res.json()) as JsonRpcResponse
}

/**
 * Call a tool, refreshing once on a 401.
 *
 * Access tokens live an hour and end at once when their grant is revoked, so a
 * 401 mid-session is routine rather than exceptional. Retry
 * exactly once: a second 401 with a token minted seconds ago means the refresh
 * token is the problem, and retrying again would just spin.
 */
export async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  let token = await accessToken()
  let response: JsonRpcResponse
  try {
    response = await rpc('tools/call', { name, arguments: args }, token)
  } catch (error) {
    if ((error as { status?: number }).status !== 401) throw error
    token = await accessToken()
    response = await rpc('tools/call', { name, arguments: args }, token)
  }

  if (response.error) {
    // -32002 is what `require_scope` raises when the token lacks a scope. It
    // arrives as a JSON-RPC error rather than an HTTP 403, so it would otherwise
    // surface as an opaque protocol failure.
    if (response.error.code === -32002) {
      throw new ToolError(
        `${response.error.message}\nThis token is missing a scope. Run \`antwork login\` again to re-consent.`
      )
    }
    throw new ToolError(response.error.message)
  }

  // The one failure the SDK *does* flag. A tool the server has never heard of
  // never reaches `server.py` at all, so it returns no `structuredContent` and
  // no JSON — just `isError: true` with the message as plain text:
  //
  //   {"result":{"content":[{"text":"Unknown tool: no_such_tool"}],"isError":true}}
  //
  // Read before the payload checks below, because none of them match that shape:
  // the text is not JSON, so it fell through to `return text` and the caller
  // printed "Unknown tool: …" to stdout and exited 0. A typo in a tool name
  // looked exactly like success to any script.
  if (response.result?.isError) {
    const message = response.result.content?.find((c) => c.type === 'text')?.text
    throw new ToolError(message || `Tool call failed: ${name}`, response.result)
  }

  const structured = response.result?.structuredContent
  // server.py returns `{"error": ...}` from tools rather than raising — 107 times,
  // with zero `raise` — so the SDK leaves `isError` unset and a failed call looks
  // exactly like a successful one until you read the payload.
  if (structured && typeof structured.error === 'string') {
    throw new ToolError(structured.error, structured)
  }

  if (structured) return structured

  const text = response.result?.content?.find((c) => c.type === 'text')?.text
  if (text) {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return text
    }
    // FastMCP mirrors the tool's dict into `content[0].text` as well as into
    // `structuredContent`. Checking both costs three lines and means a FastMCP
    // version that stops sending `structuredContent` degrades to a wrong-looking
    // success rather than a silent one.
    if (parsed && typeof parsed === 'object' && typeof (parsed as { error?: unknown }).error === 'string') {
      throw new ToolError((parsed as { error: string }).error, parsed)
    }
    return parsed
  }
  return response.result ?? null
}

/**
 * Optional in stateless mode — the server pre-marks the session initialized —
 * but it is what populates `clientInfo.name` for the connected-clients list and
 * the client name on PostHog's MCP events. One round trip on login only.
 */
export async function initialize(): Promise<void> {
  const token = await accessToken()
  await rpc(
    'initialize',
    {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: CLIENT_NAME, version: CLIENT_VERSION },
    },
    token
  )
}

/** A tool as `tools/list` describes it. `inputSchema` is a JSON Schema object. */
export interface McpTool {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

export async function listTools(): Promise<McpTool[]> {
  const token = await accessToken()
  const response = await rpc('tools/list', {}, token)
  // Keep `inputSchema`: `antwork tool <name> --help` reads it to show the
  // arguments, and dropping it here would leave the CLI with only a name.
  const tools = (response.result as unknown as { tools?: McpTool[] })?.tools
  return tools ?? []
}
