/**
 * On the worker, a request whose connection never opened is sent once more
 * right away (#3689).
 *
 * #3506 moved route loading to start-up, and Next awaits `register()` (so the
 * preload too) before it handles a request. A new instance still takes a
 * burst: every request Cloud Run queued during start-up runs as soon as the
 * preload ends, uploads included, on one vCPU. A connect in that burst can
 * still miss its 5 s per-address attempt (a publish can fail seconds after
 * the preload ends). undici
 * reports it as `UND_ERR_CONNECT_TIMEOUT … timeout: 10000ms` over an
 * `AggregateError` of `ETIMEDOUT`s, and Cloud Tasks published the post on its
 * next attempt, a minute or more later.
 *
 * Sending it again is safe. The connection never opened, so no byte of the
 * request left the process: the platform cannot have acted on it, and the
 * retry cannot post twice. One retry, in the same request: a second failure
 * is thrown as before, and Cloud Tasks' retry still follows.
 */

/** One link in a failure's chain: `cause`, and an `AggregateError`'s members. */
type ErrorLike = { code?: unknown; syscall?: unknown; cause?: unknown; errors?: unknown }

const MAX_DEPTH = 5

/**
 * Whether the failure happened before the connection opened: undici's own
 * connect timeout, or a socket error from the `connect` call itself
 * (`ETIMEDOUT`, `ECONNREFUSED`, `ENETUNREACH`, one per address tried). A
 * reset, a socket closed mid-answer or a read timeout can come after the
 * request was sent, so none of those count.
 */
export function isUnopenedConnection(error: unknown): boolean {
  let level: unknown[] = [error]
  for (let depth = 0; depth <= MAX_DEPTH && level.length > 0; depth++) {
    const next: unknown[] = []
    for (const item of level) {
      if (!item || typeof item !== 'object') continue
      const e = item as ErrorLike
      if (e.code === 'UND_ERR_CONNECT_TIMEOUT' || e.syscall === 'connect') return true
      if (e.cause !== undefined) next.push(e.cause)
      if (Array.isArray(e.errors)) next.push(...e.errors)
    }
    level = next
  }
  return false
}

/**
 * Whether the same arguments make the same request again. A stream body is
 * read once, so a request with one is left to Cloud Tasks' retry.
 */
function replayable(input: RequestInfo | URL, init: RequestInit | undefined): boolean {
  if (input instanceof Request && input.body !== null) return false
  const body = init?.body
  return (
    body == null ||
    typeof body === 'string' ||
    body instanceof URLSearchParams ||
    body instanceof Blob ||
    body instanceof FormData ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body)
  )
}

function aborted(input: RequestInfo | URL, init: RequestInit | undefined): boolean {
  return Boolean(init?.signal?.aborted || (input instanceof Request && input.signal.aborted))
}

function hostOf(input: RequestInfo | URL): string {
  try {
    return new URL(input instanceof Request ? input.url : String(input)).host
  } catch {
    // error-reporting: log-only — the host only names the retry in its log line
    return 'unknown host'
  }
}

/** `fetchImpl`, sending a request again once when its connection never opened. */
export function withConnectRetry(fetchImpl: typeof fetch): typeof fetch {
  return async function fetchWithConnectRetry(input: RequestInfo | URL, init?: RequestInit) {
    try {
      return await fetchImpl(input, init)
    } catch (error) {
      // error-reporting: log-only — the connect is retried here; a second failure throws to the caller, which reports it
      if (!isUnopenedConnection(error) || !replayable(input, init) || aborted(input, init)) throw error
      // `warn`, not `log`: production builds strip `console.log` (next.config.mjs `removeConsole`).
      console.warn(`[connect-retry] connection to ${hostOf(input)} never opened; sending the request again`)
      return fetchImpl(input, init)
    }
  } as typeof fetch
}

const INSTALLED = Symbol.for('antwork.connectRetry')

/**
 * Every `fetch` of the process, from `register()`: before the routes load, so
 * Next's own `patchFetch` wraps this one rather than the other way round.
 */
export function retryUnopenedConnections(): void {
  const scope = globalThis as typeof globalThis & { [INSTALLED]?: true }
  if (scope[INSTALLED]) return
  scope[INSTALLED] = true
  globalThis.fetch = withConnectRetry(globalThis.fetch)
}
