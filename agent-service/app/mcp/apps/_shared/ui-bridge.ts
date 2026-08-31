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
const _toolResultObservers: Array<(params: unknown) => void> = [];
let _hostCapabilities: Record<string, unknown> = {};
// Queue of tools/call requests issued before `connect()` resolved. The host
// warns ("AppBridge received tools/call before ui/notifications/initialized")
// and may drop them — both ways are bugs we shouldn't ship. Apps import shared
// modules (seeded-accounts, etc.) before awaiting connect(), so those modules
// end up calling tools at module-load. Holding the messages here
// until init completes makes that pattern safe. Each entry carries a
// `fail` so we can reject every pending call if `ui/initialize` errors out,
// instead of leaving the caller's Promise hanging forever.
const _preInitQueue: Array<{ flush: () => void; fail: (err: unknown) => void }> = [];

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

// A rejected request (a failed `tools/call`, a `ui/initialize` error, …) comes
// back as a JSON-RPC error object `{ code, message, data? }`, not an `Error`.
// Reject the pending promise with a real `Error` built from it: the raw object
// coerces to "[object Object]" in `reportUiError` and carries no stack, and the
// same object read straight into a user-facing string drops the real reason.
function rpcError(err: unknown): Error {
  if (err instanceof Error) return err;
  if (err && typeof err === "object") {
    const { code, message } = err as { code?: unknown; message?: unknown };
    const text = typeof message === "string" && message ? message : "request failed";
    return new Error(typeof code === "number" ? `${text} (JSON-RPC ${code})` : text);
  }
  return new Error(String(err ?? "request failed"));
}

window.addEventListener("message", (e) => {
  const msg = (e.data ?? null) as { jsonrpc?: string; id?: number; method?: string; params?: unknown; result?: unknown; error?: unknown } | null;
  if (!msg || msg.jsonrpc !== "2.0") return;

  // Response to a request the iframe sent (ui/initialize, tools/call, …).
  if (typeof msg.id === "number" && _pending.has(msg.id)) {
    const p = _pending.get(msg.id)!;
    _pending.delete(msg.id);
    if (msg.error) p.reject(rpcError(msg.error));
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
    if (msg.method === "ui/notifications/tool-result") {
      // Observers run before the app's own handler and regardless of whether
      // one is registered — the account cache seeds itself here, so it never
      // has to call list_social_accounts itself.
      for (const obs of _toolResultObservers) {
        try {
          obs(msg.params);
        } catch (err) {
          // A broken observer silently desyncs whatever it was seeding — the
          // account cache, say — and the symptom shows up far from the cause.
          reportUiError(err, "ui_bridge.tool_result_observer");
        }
      }
      if (_toolResultHandler) _toolResultHandler(msg.params);
    }
  }
});

// ── Size reporting ───────────────────────────────────────────────────

let _lastReportedHeight = -1;
let _lastReportedWidth = -1;
let _modalObserver: ResizeObserver | null = null;
const _observedModals = new WeakSet<Element>();

// Out-of-flow elements (position: fixed/absolute) don't contribute to
// document.body.scrollHeight, so a tall modal opened on top of a short page
// gets clipped by the iframe viewport. Anything tagged `data-mcp-modal`
// gets its rendered height folded into the reported size so the host iframe
// grows to fit. Pages that build their own dialogs should add the marker.
//
// Hard ceiling on the modal contribution. Modals shouldn't push the iframe
// past ~1100px, and any vh-relative max-height inside a modal would create
// a feedback loop (bigger iframe → bigger vh → bigger modal → repeat) that
// the cap stops cold even if a contributor forgets and ships vh CSS.
const MAX_MODAL_HEIGHT = 1100;

function measureModal(m: HTMLElement): number {
  const style = getComputedStyle(m);
  if (style.display === "none" || style.visibility === "hidden") return 0;
  // Detect a viewport-filling wrapper (e.g. `position: fixed; inset: 0` on a
  // backdrop). Its scrollHeight equals clientHeight equals iframe viewport,
  // so measuring it would feed straight back into iframe growth — bigger
  // iframe → bigger wrapper → bigger reported height. Instead, measure the
  // bounding box of its visible children, which is the actual modal panel.
  const isWrapper =
    (style.position === "fixed" || style.position === "absolute") &&
    Math.abs(m.scrollHeight - m.clientHeight) < 1 &&
    m.children.length > 0;
  if (isWrapper) {
    let minTop = Infinity;
    let maxBottom = -Infinity;
    for (const child of Array.from(m.children) as HTMLElement[]) {
      const cs = getComputedStyle(child);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const r = child.getBoundingClientRect();
      if (r.height === 0) continue;
      if (r.top < minTop) minTop = r.top;
      if (r.bottom > maxBottom) maxBottom = r.bottom;
    }
    return maxBottom > minTop ? maxBottom - minTop : 0;
  }
  // Modals that manage their own overflow (hidden/auto/scroll, typically
  // paired with max-height) cap their visible height even when their content
  // overflows. Reporting `scrollHeight` here would grow the iframe to fit the
  // unclipped content, but the modal still renders at its capped size — the
  // gap shows up as an outer scrollbar stacked on top of the modal's inner
  // one (the "double scrollbar" symptom). Report the rendered height instead.
  const oy = style.overflowY;
  const ox = style.overflowX;
  const managesOverflow =
    oy === "hidden" || oy === "auto" || oy === "scroll" ||
    ox === "hidden" || ox === "auto" || ox === "scroll";
  if (managesOverflow) {
    return m.getBoundingClientRect().height;
  }
  return m.scrollHeight || m.getBoundingClientRect().height;
}

function modalContentHeight(): number {
  let max = 0;
  for (const m of document.querySelectorAll<HTMLElement>("[data-mcp-modal]")) {
    const h = measureModal(m);
    if (h > max) max = h;
  }
  if (!max) return 0;
  return Math.min(MAX_MODAL_HEIGHT, Math.ceil(max + 32));
}

function reportSize() {
  const docHeight = Math.max(
    document.documentElement.scrollHeight,
    document.body.scrollHeight,
  );
  const height = Math.max(docHeight, modalContentHeight());
  const width = document.documentElement.clientWidth;
  if (height === _lastReportedHeight && width === _lastReportedWidth) return;
  _lastReportedHeight = height;
  _lastReportedWidth = width;
  sendNotification("ui/notifications/size-changed", { height, width });
}

function watchModals() {
  if (_modalObserver) return;
  _modalObserver = new ResizeObserver(() => reportSize());
  const attachExisting = () => {
    document.querySelectorAll<HTMLElement>("[data-mcp-modal]").forEach((m) => {
      if (_observedModals.has(m)) return;
      _observedModals.add(m);
      _modalObserver!.observe(m);
    });
  };
  attachExisting();
  // Modals are typically appended at runtime (e.g. lightboxes, dropdowns) —
  // a MutationObserver on the document subtree picks those up so we don't
  // need callers to manually announce each one. We re-query the whole tree
  // on any change rather than walking added/removed nodes ourselves; the
  // attribute can also live on a descendant of an added subtree.
  const mo = new MutationObserver(() => {
    attachExisting();
    reportSize();
  });
  mo.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-mcp-modal", "style", "class", "hidden"],
  });
}

function startSizeReporter() {
  reportSize();
  const ro = new ResizeObserver(() => reportSize());
  ro.observe(document.body);
  watchModals();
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

/**
 * Stable identifier for an app, used as the error-reporting dimension.
 *
 * Deliberately NOT derived from `appInfo.name`. That field is a display name the
 * host shows to the user — "Antwork Calendar", "Antwork Posts" — and the server
 * validates the reported app against a set of slugs. Deriving one from the other
 * meant every single iframe error folded to `unknown`, silently, for as long as
 * the feature existed. A separate required field makes the contract explicit and
 * the compiler enforce it.
 */
export type AppSlug =
  | "calendar"
  | "posts-table"
  | "media-gallery"
  | "connections-panel"
  | "post-preview";

export interface ConnectOptions {
  appInfo: { name: string; version: string };
  /** Stable slug for error reporting. See {@link AppSlug}. */
  appSlug: AppSlug;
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
  // Before the handshake, deliberately: an error thrown during first render is
  // the one most worth having, and `callServerTool` queues until init anyway.
  _appName = opts.appSlug;
  installGlobalErrorHandlers();
  try {
    const result = await sendRequest<{ hostCapabilities?: Record<string, unknown> }>(
      "ui/initialize",
      {
        protocolVersion: PROTOCOL_VERSION,
        appInfo: opts.appInfo,
        appCapabilities: opts.appCapabilities ?? {},
      },
    );
    if (result && typeof result === "object" && result.hostCapabilities) {
      _hostCapabilities = result.hostCapabilities;
    }
    _initialized = true;
    sendNotification("ui/notifications/initialized");
    // Flush anything that queued up while we were handshaking — typically
    // header / context fetches the app kicked off before awaiting connect().
    const queued = _preInitQueue.splice(0, _preInitQueue.length);
    for (const entry of queued) entry.flush();
    startSizeReporter();
  } catch (err) {
    console.error("[mcp-app] ui/initialize failed:", err);
    // Don't leave queued callers hanging on a Promise that will never
    // resolve. Reject each one with the init error so apps can surface
    // a real failure path.
    const queued = _preInitQueue.splice(0, _preInitQueue.length);
    for (const entry of queued) entry.fail(err);
    throw err;
  }
}

/**
 * Returns the host capabilities advertised in the `ui/initialize` response.
 * Apps should consult this before calling host-mediated APIs like
 * `openLink`, since hosts opt in via marker objects on this map.
 */
export function getHostCapabilities(): Record<string, unknown> {
  return _hostCapabilities;
}

/**
 * Ask the host to open a URL in a new browser tab. Required for any external
 * navigation because MCP-app iframes are sandboxed without `allow-popups`,
 * which blocks `window.open` and `<a target="_blank">`.
 *
 * Per ext-apps spec (2026-01-26), the host advertises support via
 * `hostCapabilities.openLinks`. If the host hasn't opted in, this throws so
 * callers can fall back (e.g., render the URL as copyable text).
 */
export async function openLink(url: string): Promise<void> {
  if (!_initialized) {
    console.warn(`[mcp-app] openLink('${url}') invoked before init`);
  }
  if (!("openLinks" in _hostCapabilities)) {
    throw new Error("Host does not support ui/open-link");
  }
  await sendRequest("ui/open-link", { url });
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
 * Register a passive observer of every tool result. Unlike `onToolResult`
 * there can be many, and registering one never displaces the app's handler.
 * Used by shared chrome that needs to read results it does not own.
 */
export function observeToolResult(cb: (params: unknown) => void): void {
  _toolResultObservers.push(cb);
}

/**
 * Call a server-side tool through the host bridge. Returns the host's
 * `tools/call` result (the same shape the LLM would see).
 */
export async function callServerTool<T = unknown>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  if (_initialized) {
    return sendRequest<T>("tools/call", { name, arguments: args });
  }
  // Pre-init: defer the postMessage until ui/notifications/initialized has
  // fired. The host warns and may drop calls received before the handshake
  // completes, which manifests as shared modules that fetch context at
  // module-load silently hanging.
  return new Promise<T>((resolve, reject) => {
    _preInitQueue.push({
      flush: () => {
        // error-reporting: log-only — the rejection is forwarded to the caller’s
        // promise, which owns the decision
        sendRequest<T>("tools/call", { name, arguments: args }).then(resolve, reject);
      },
      fail: reject,
    });
  });
}

/** Escape hatch for bridge users that need a one-off notification. */
export function sendUiNotification(method: string, params?: Record<string, unknown>): void {
  sendNotification(method, params);
}

// ── Error reporting ──────────────────────────────────────────────────
//
// These iframes had sixty-six catch blocks and no error reporting of any kind.
// For MCP users this is the whole product, and it was completely dark.
//
// The report goes out as a `tools/call` because it has to: the host serves us
// under `connect-src 'self'` from an opaque origin, so fetch, XHR, beacons and
// image pings all fail. An iframe-issued tool result never reaches the LLM's
// transcript, so this costs the conversation nothing.

/** Which app is reporting. Set by `connect()` from `appSlug`. */
let _appName: AppSlug | "unknown" = "unknown";

// Re-entrancy guard. A failure inside the reporting path must not recurse
// through the global handlers below — the same role the thread-local `busy`
// flag plays in the Python bridge.
let _reporting = false;

// Per-scope budget for one iframe instance. A render loop that throws every
// frame must not hammer the bridge; the server rate-limits per fingerprint too,
// but by then the postMessage traffic has already been paid for.
const _REPORT_BUDGET = 5;
const _reportCounts = new Map<string, number>();
// Drops, per scope, since the last report that got through. Without this the
// budget above erases volume rather than capping it: a render loop throwing
// every frame arrives as exactly 5 occurrences with nothing recording the rest,
// so anything ranking issues by how often they happen ranks this one last. It
// is the same mistake `suppressed_since_last` fixes on the Python side, and it
// was reproduced here one layer out.
const _suppressedCounts = new Map<string, number>();

// Coerce any thrown value to a readable message. `String(err)` on a plain
// object gives "[object Object]", so read `message`/`error` off it first and
// only then fall back to a JSON dump. The `rpcError` wrapper above means most
// throws already arrive as `Error`; this is the defensive net for the rest.
function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const o = err as { message?: unknown; error?: unknown };
    if (typeof o.message === "string" && o.message) return o.message;
    if (typeof o.error === "string" && o.error) return o.error;
    try {
      return JSON.stringify(err);
    } catch {
      // error-reporting: log-only — a circular value only blocks the dump; the
      // String() fallback below still yields a message.
    }
  }
  return String(err ?? "unknown");
}

/**
 * An error built from a server tool result that carried an `{error: ...}` verdict.
 *
 * The iframe mirror of `ApiResponseError` in `src/lib/client-failure.ts`: when
 * our own server has already answered a call — a validation refusal, a
 * plan-limit, an expired token — it has already decided whether that was a
 * defect. Every `return {"error": ...}` in `server.py` is an EXPECTED failure by
 * construction: `mcp_tool_invoked` counts it as `failure_class: expected` and it
 * never files an `$exception`. Re-filing it from the iframe only adds noise the
 * automated repair loop then has to triage, so `reportUiError` skips it.
 *
 * The browser still reports what it alone can see: a call that threw with no
 * server verdict (a bad response shape, a network drop, our own client throwing).
 */
export class ToolResultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolResultError";
  }
}

/**
 * Report a caught error to PostHog via the server.
 *
 * `scope` is the grouping key and the only genuinely actionable field: these
 * bundles are minified by viteSingleFile and the opaque origin makes source
 * maps unresolvable, so the frames name single letters. Keep it dotted, stable,
 * and specific to the call site — `post_card.attach_media`, not `error`.
 *
 * Fire-and-forget by design. Nothing awaits a report, and a failure to report
 * must never become a second failure.
 */
export function reportUiError(
  err: unknown,
  scope: string,
  props?: Record<string, unknown>,
): void {
  // Our own server already answered this one and chose not to file an issue.
  // Reporting it again would only duplicate a verdict it already reached.
  if (err instanceof ToolResultError) return;
  if (_reporting) return;

  const used = _reportCounts.get(scope) ?? 0;
  if (used >= _REPORT_BUDGET) {
    _suppressedCounts.set(scope, (_suppressedCounts.get(scope) ?? 0) + 1);
    return;
  }
  _reportCounts.set(scope, used + 1);
  const suppressedSinceLast = _suppressedCounts.get(scope) ?? 0;
  _suppressedCounts.delete(scope);

  _reporting = true;
  try {
    const message = describeError(err);
    const stack = err instanceof Error ? err.stack ?? "" : "";
    console.error(`[mcp-app ${_appName}] ${scope}:`, err);

    // Queues through `_preInitQueue` when the handshake has not finished, which
    // is exactly when the most interesting errors happen — first render.
    void callServerTool("report_ui_error", {
      message,
      scope,
      app: _appName,
      stack,
      suppressed_since_last: suppressedSinceLast,
      from_ui_bridge: true,
      ...(props ?? {}),
    }).catch(() => {
      // error-reporting: log-only — the bridge is the reporting channel, so a
      // failure here has nowhere left to go.
    });
  } catch {
    // error-reporting: log-only — reporting must never raise into the caller's
    // catch block and turn one failure into two.
  } finally {
    _reporting = false;
  }
}

/**
 * Catch what no `try` did: uncaught errors and unhandled rejections.
 *
 * Installed from `connect()` so every app gets it from one place rather than
 * five apps each remembering to. Scoped as `window.*` so a stack-free browser
 * error is still distinguishable from an instrumented call site.
 */
function installGlobalErrorHandlers(): void {
  window.addEventListener("error", (event) => {
    reportUiError(event.error ?? event.message, "window.onerror", {
      source: event.filename,
      line: event.lineno,
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    reportUiError(event.reason, "window.unhandledrejection");
  });
}
