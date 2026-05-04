// Shared MCP App ↔ host bridge.
//
// Implements the postMessage JSON-RPC protocol described in the MCP Apps spec
// (modelcontextprotocol/ext-apps · specification/2026-01-26/apps.mdx) without
// pulling in the full @modelcontextprotocol/ext-apps SDK (~360 KB). Each app
// in apps/<name>/src/ imports this module and gets:
//
//   - the View-initiated `ui/initialize` ↔ `ui/notifications/initialized`
//     handshake,
//   - automatic `ui/notifications/size-changed` reporting so the host iframe
//     resizes to fit content,
//   - `onToolResult(cb)` to receive `ui/notifications/tool-result`,
//   - `callServerTool(name, args)` to issue `tools/call` over the bridge.
//
// Host → View requests we don't need to act on are acked with an empty result
// so the host's promise resolves cleanly.

const PROTOCOL_VERSION = "2025-11-21";

// ── JSON-RPC primitives ──────────────────────────────────────────────

let _reqId = 0;
const _pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
let _initialized = false;
let _toolResultHandler: ((params: unknown) => void) | null = null;

function send(msg: Record<string, unknown>) {
  window.parent.postMessage(msg, "*");
}

function sendNotification(method: string, params?: Record<string, unknown>) {
  send({ jsonrpc: "2.0", method, params });
}

function sendRequest<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
  const id = ++_reqId;
  return new Promise((resolve, reject) => {
    _pending.set(id, {
      resolve: resolve as (v: unknown) => void,
      reject: reject as (e: unknown) => void,
    });
    send({ jsonrpc: "2.0", id, method, params });
  });
}

window.addEventListener("message", (e) => {
  const msg = (e.data ?? null) as { jsonrpc?: string; id?: number; method?: string; params?: unknown; result?: unknown; error?: unknown } | null;
  if (!msg || msg.jsonrpc !== "2.0") return;

  // Response to a request the iframe sent (ui/initialize, tools/call, …).
  if (typeof msg.id === "number" && _pending.has(msg.id)) {
    const p = _pending.get(msg.id)!;
    _pending.delete(msg.id);
    if (msg.error) p.reject(msg.error);
    else p.resolve(msg.result);
    return;
  }

  // Request from host that needs a response. The 2026-01-26 spec doesn't
  // define any request that a read-only MCP App must act on; ack with {}.
  if (typeof msg.id === "number" && msg.method) {
    send({ jsonrpc: "2.0", id: msg.id, result: {} });
    return;
  }

  // Notification from host (no id).
  if (msg.method && msg.id === undefined) {
    if (msg.method === "ui/notifications/tool-result" && _toolResultHandler) {
      _toolResultHandler(msg.params);
    }
  }
});

// ── Size reporting ───────────────────────────────────────────────────

let _lastReportedHeight = -1;
let _lastReportedWidth = -1;

function reportSize() {
  const height = Math.max(
    document.documentElement.scrollHeight,
    document.body.scrollHeight,
  );
  const width = document.documentElement.clientWidth;
  if (height === _lastReportedHeight && width === _lastReportedWidth) return;
  _lastReportedHeight = height;
  _lastReportedWidth = width;
  sendNotification("ui/notifications/size-changed", { height, width });
}

function startSizeReporter() {
  reportSize();
  const ro = new ResizeObserver(() => reportSize());
  ro.observe(document.body);
  // ResizeObserver doesn't always fire on absolutely-positioned descendants
  // and async-loaded fonts can shift layout after observation starts. Re-poll
  // for the first second to catch the initial render cascade.
  let frames = 0;
  const tick = () => {
    reportSize();
    if (frames++ < 60) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.addEventListener("resize", reportSize);
}

// ── Public API ───────────────────────────────────────────────────────

export interface ConnectOptions {
  appInfo: { name: string; version: string };
  /** Optional capability advertisement; defaults to {}. */
  appCapabilities?: Record<string, unknown>;
}

/**
 * Run the MCP App handshake. Resolves once the host responds to
 * `ui/initialize`. Subscribers registered with {@link onToolResult} only fire
 * after this resolves (the host won't dispatch tool-result notifications
 * before the App is initialized).
 */
export async function connect(opts: ConnectOptions): Promise<void> {
  if (_initialized) return;
  try {
    await sendRequest("ui/initialize", {
      protocolVersion: PROTOCOL_VERSION,
      appInfo: opts.appInfo,
      appCapabilities: opts.appCapabilities ?? {},
    });
    _initialized = true;
    sendNotification("ui/notifications/initialized");
    startSizeReporter();
  } catch (err) {
    console.error("[mcp-app] ui/initialize failed:", err);
    throw err;
  }
}

/**
 * Register a handler that fires whenever the host pushes a tool result into
 * the iframe. `params` is the standard MCP `CallToolResult` (has `content`
 * and optionally `structuredContent`).
 */
export function onToolResult(cb: (params: unknown) => void): void {
  _toolResultHandler = cb;
}

/**
 * Call a server-side tool through the host bridge. Returns the host's
 * `tools/call` result (the same shape the LLM would see).
 */
export async function callServerTool<T = unknown>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  if (!_initialized) {
    console.warn(`[mcp-app] callServerTool('${name}') invoked before init`);
  }
  return sendRequest<T>("tools/call", { name, arguments: args });
}

/** Escape hatch for bridge users that need a one-off notification. */
export function sendUiNotification(method: string, params?: Record<string, unknown>): void {
  sendNotification(method, params);
}
