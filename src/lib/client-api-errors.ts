'use client'

/**
 * `client_api_error` (#2910): every 4xx or 5xx the browser gets from our own
 * `/api/*`, whatever code made the request.
 *
 * About 120 places in the app call `fetch('/api/...')` and only some of them
 * report a failure; the rest show a toast, a disabled button or nothing. The
 * Connect button that was silently disabled for trial users (#2903) came from
 * one of those: a route answering in a way the page misread, with nothing in
 * PostHog until people rage-clicked. Watching `fetch` once, here, covers them
 * all without touching any of them.
 *
 * Only same-origin `/api/` requests. The route is collapsed (`/api/posts/:id`)
 * so one broken route is one row, the body's `code` is read when the answer
 * is JSON (a stable identifier, never the message), and each route + status
 * is sent at most once a minute per tab so a polling loop cannot flood it.
 * The response the caller gets is untouched: the body is read from a clone.
 */

const THROTTLE_MS = 60_000
const sentAt = new Map<string, number>()

/** `/api/posts/abc123DEF456ghi789/publish` → `/api/posts/:id/publish`. */
export function collapseApiRoute(pathname: string): string {
  return pathname
    .split('/')
    .map((part) => (part.length >= 15 || /^\d+$/.test(part) || /^[0-9a-f-]{20,}$/i.test(part) ? ':id' : part))
    .join('/')
}

function apiPath(input: RequestInfo | URL): string | null {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const url = new URL(raw, window.location.origin)
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return null
    return url.pathname
  } catch {
    // error-reporting: log-only — an unparseable URL is not ours to count.
    return null
  }
}

/**
 * Workspace routes whose only `404` is their membership check. They answer it
 * without a `code` (and say no more than "not found", on purpose), so the
 * event names it here: a link opened signed in to another account, which
 * `WorkspaceNotFound` explains on screen, is then counted apart from failures.
 * Other workspace routes answer 404 for a missing workspace, post or account,
 * so they are not listed.
 */
const MEMBERS_ONLY_404 = /^\/api\/workspace\/[^/]+\/(?:social-accounts|recurrences)$/

type Capture =(properties: Record<string, unknown>) => void

let installed = false

/** Wrap `window.fetch` once. `capture` sends the event (PostHog, when ready). */
export function installClientApiErrorTracking(capture: Capture, now: () => number = Date.now): void {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') return
  installed = true
  const original = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await original(input, init)
    if (response.status >= 400) {
      const path = apiPath(input)
      if (path) void report(path, response, init?.method ?? (input instanceof Request ? input.method : 'GET'), capture, now)
    }
    return response
  }
}

async function report(path: string, response: Response, method: string, capture: Capture, now: () => number) {
  const route = collapseApiRoute(path)
  const key = `${method} ${route} ${response.status}`
  const at = now()
  if ((sentAt.get(key) ?? -Infinity) > at - THROTTLE_MS) return
  sentAt.set(key, at)
  let code: string | undefined
  try {
    if ((response.headers.get('content-type') ?? '').includes('application/json')) {
      const body = (await response.clone().json()) as { code?: unknown; error?: unknown } | null
      if (typeof body?.code === 'string') code = body.code
      else if (response.status === 404 && MEMBERS_ONLY_404.test(path)) code = 'not_workspace_member'
    }
  } catch {
    // error-reporting: log-only — a body we cannot read still counts, without its code.
  }
  capture({ route, method: method.toUpperCase(), status: response.status, ...(code ? { code } : {}) })
}

/** For tests: forget the wrapper and the throttle. */
export function resetClientApiErrorTracking(): void {
  installed = false
  sentAt.clear()
}
