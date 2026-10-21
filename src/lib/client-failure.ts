'use client'

import { EVENTS } from '@/lib/events'
import { reportHandledError } from '@/lib/error-reporting'
import { trackEvent } from '@/lib/analytics'

/**
 * Which client-side failures are worth an `$exception`, and which are outcomes.
 *
 * The shape follows `classifyAuthFailure` in `auth-error.ts` — `{ reason, report }`
 * against an explicit allowlist — because that decision has already been made
 * well once in this codebase and should not be made a second, different way.
 *
 * The rule this exists to enforce: **the browser does not re-report a failure our
 * own server already answered.**
 *
 * Nearly every data-mutating handler in the app is shaped like
 *
 *     const res = await fetch('/api/...')
 *     if (!res.ok) throw new Error(data.error || 'Something failed')
 *
 * and a `catch` that reports. That promotes into `$exception` a whole class of
 * things the server side deliberately refused to file: the 429 plan-limit
 * refusal (`api/posts/create/route.ts` carries an explicit
 * `error-reporting: log-only` for exactly that), every 400 from a validation
 * branch, and `Please reconnect: <account> (LinkedIn)` — an expired token, which
 * CLAUDE.md names as a product event by example. Where the server DID consider
 * it a defect it already filed one through `serverErrorResponse`, so reporting
 * again just splits the occurrence count across two issues.
 *
 * What the browser is uniquely placed to see, and so still reports: failures
 * where it never got a verdict — the request never completed, the response was
 * unparseable, or our own client code threw.
 */

/** An error built from a non-OK response from our own API. */
export class ApiResponseError extends Error {
  readonly status: number
  /** The `error` field the route returned, when it sent one. */
  readonly serverMessage?: string
  /**
   * The `code` field the route returned, when it sent one.
   *
   * The status alone is not a reason. `/api/socials/<platform>/select` answers
   * 403 for three unrelated things — the session belongs to someone else, the
   * plan limit was exceeded, or the limit check itself failed — and on
   * 2026-08-25 a real signup produced four such answers with no way to tell which
   * from the event data. The reason had to be inferred from `selectedCount`,
   * and the first inference was wrong.
   *
   * Never the server's prose. `serverMessage` is written for the user and is
   * translated and reworded freely; matching on it would break silently. This
   * is a stable identifier chosen for querying.
   */
  readonly code?: string

  constructor(message: string, status: number, serverMessage?: string, code?: string) {
    super(message)
    this.name = 'ApiResponseError'
    this.status = status
    this.serverMessage = serverMessage
    this.code = code
  }
}

/**
 * Build the error to throw from a non-OK response from our own API.
 *
 * Use instead of `throw new Error(data.error || '…')` so the catch can tell a
 * server verdict from a network failure. The message is unchanged, so existing
 * `toast.error(err.message)` calls keep working.
 */
export async function apiResponseError(
  response: Response,
  fallbackMessage: string
): Promise<ApiResponseError> {
  let serverMessage: string | undefined
  let code: string | undefined
  try {
    const body = (await response.json()) as { error?: unknown; code?: unknown }
    if (typeof body?.error === 'string') {
      serverMessage = body.error
    }
    if (typeof body?.code === 'string') {
      code = body.code
    }
  } catch {
    // error-reporting: log-only — a non-OK response whose body is not JSON is
    // ordinary; the fallback message below is what the user sees.
  }
  return new ApiResponseError(serverMessage || fallbackMessage, response.status, serverMessage, code)
}

/**
 * Firestore/Firebase codes that mean OUR rules, query or schema are wrong.
 *
 * `permission-denied` is the one that matters most: a sign-up failure can
 * look exactly like that from the client.
 */
const OUR_FAULT_FIREBASE_CODES = new Set([
  'permission-denied',
  'failed-precondition',
  'invalid-argument',
  'unimplemented',
  'data-loss',
  'unauthenticated',
])

/** Codes that mean the network or the backend was briefly unavailable. */
const ENVIRONMENT_FIREBASE_CODES = new Set([
  'unavailable',
  'deadline-exceeded',
  'cancelled',
  'aborted',
  'resource-exhausted',
  'internal',
])

function firebaseCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const code = (error as { code?: unknown }).code
  if (typeof code !== 'string') return undefined
  // Firebase codes arrive either bare (`permission-denied`) or namespaced
  // (`firestore/permission-denied`, `auth/network-request-failed`).
  return code.includes('/') ? code.slice(code.indexOf('/') + 1) : code
}

/**
 * Firebase codes that are the network itself failing, not a verdict.
 *
 * `auth/network-request-failed` is what `getIdToken()` throws when the cached
 * ID token has expired and the refresh cannot reach Google — a sleeping laptop
 * an hour after the lid closed. Falling through to `report: true` filed one
 * `$exception` a minute from an idle tab. Same class as a failed fetch.
 */
const NETWORK_FIREBASE_CODES = new Set(['network-request-failed', 'timeout'])

/** True for the browser's "the request never happened" shapes. */
function isNetworkFailure(error: unknown): boolean {
  // The engines word a dropped connection differently: "Failed to fetch"
  // (Chromium), "NetworkError when attempting to fetch resource." (Firefox),
  // "Load failed" (WebKit, so every Safari and iOS browser). Missing the last
  // files an `$exception` whenever a Safari connection blips mid-upload.
  if (error instanceof TypeError && /fetch|network|^load failed/i.test(error.message)) return true
  const name = (error as { name?: unknown } | null)?.name
  return name === 'AbortError' || name === 'NetworkError' || name === 'TimeoutError'
}

/**
 * Why a fetch could not have worked, when the browser already knows.
 *
 * A network failure is not one outcome. A request that dies while the user is
 * staring at the page is a broken page; the same rejection from a tab that has
 * been backgrounded for an hour, or from a laptop with its lid shut, is the
 * environment doing exactly what it does, and no human saw an error.
 *
 * Both arrive as `TypeError: Failed to fetch`, so a single `network` reason
 * counts them together and the total means nothing. `subscription_context.load`
 * is the case that forced this: it polls on an interval, so a sleeping machine
 * files a "failed to load subscription data" for a user who was not there —
 * two such reports for one user on 2026-08-25, twelve minutes apart, on a page
 * they had already stopped looking at.
 *
 * Returns null when the browser gives no such excuse, which is the case that
 * genuinely deserves attention.
 */
function unattendedReason(): string | null {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline'
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return 'network_hidden'
  }
  return null
}

export type ClientFailure = { reason: string; report: boolean }

export function classifyClientFailure(error: unknown): ClientFailure {
  if (error instanceof ApiResponseError) {
    // Our own server answered. Whatever it thought of this, it has already
    // decided — either it filed an `$exception` through `serverErrorResponse`,
    // or it deliberately did not. Reporting here can only duplicate or override
    // that decision, and the status tells us which it was for the funnel.
    return { reason: `api_${error.status}`, report: false }
  }

  if (isNetworkFailure(error)) {
    // Still `report: false` either way — none of these is a line of ours to
    // change. The split is so the count can be read: `network` alone now means
    // "the request failed while someone was watching".
    return { reason: unattendedReason() ?? 'network', report: false }
  }

  const code = firebaseCode(error)
  if (code) {
    if (NETWORK_FIREBASE_CODES.has(code)) {
      return { reason: unattendedReason() ?? 'network', report: false }
    }
    if (ENVIRONMENT_FIREBASE_CODES.has(code)) {
      return { reason: code, report: false }
    }
    if (OUR_FAULT_FIREBASE_CODES.has(code)) {
      return { reason: code, report: true }
    }
    return { reason: code, report: true }
  }

  // An exception from our own client code with no verdict attached.
  return { reason: 'unknown', report: true }
}

/**
 * Report a failed user action, but only when it is ours.
 *
 * Everything else still emits `client_flow_failed`, so the volume stays
 * countable on a dashboard — the outcome is not lost, it just stops filing
 * issues an agent would close as "working as intended".
 */
export function reportClientFailure(
  error: unknown,
  scope: string,
  properties?: Record<string, unknown>
): ClientFailure {
  const failure = classifyClientFailure(error)

  // The route's own machine code, when it sent one. `reason` only ever narrows
  // to `api_<status>` here — deliberately, since the server already decided
  // whether this was a defect — but a status is not a reason, and several
  // routes answer one status for several unrelated refusals. Lifting the code
  // out here rather than at each call site means every existing caller gains it
  // the moment its route starts sending one.
  const refusalCode = error instanceof ApiResponseError ? error.code : undefined

  if (failure.report) {
    reportHandledError(error, scope, {
      ...properties,
      reason: failure.reason,
      ...(refusalCode ? { refusalCode } : {}),
    })
  } else {
    trackEvent(EVENTS.CLIENT_FLOW_FAILED, {
      flow: scope,
      reason: failure.reason,
      ...(refusalCode ? { refusalCode } : {}),
      ...properties,
    })
  }

  return failure
}
