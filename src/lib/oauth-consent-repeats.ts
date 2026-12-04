/**
 * Whether the app on this consent page keeps asking and never getting an answer.
 *
 * Some MCP clients open the consent page in the user's browser but can never
 * receive the approval: a CLI proxy on another machine, or a scheduled process
 * that exits before the loopback callback arrives. It starts a new
 * authorization on every run, so a consent tab appears by itself every few
 * minutes while the user's working calls come from another client
 *. The page cannot stop that program, so it explains
 * it once the pattern is clear.
 *
 * The server cannot count this: at `/oauth/authorize` nobody is signed in yet,
 * and the requests that expire never reach a user. The browser can. Each view
 * is remembered here, per `client_id` (one dynamic registration, so one install
 * of one app), with the signed-in user when known. A previous view that was
 * neither approved nor denied and whose deadline has passed is an expired
 * consent; two of those from the same client and user in the last hour show
 * the note. Nothing here throttles or blocks a request.
 */

export const CONSENT_HISTORY_KEY = 'antwork:oauth-consent-history'

/** How far back an expired consent still counts. */
export const REPEAT_WINDOW_MS = 60 * 60 * 1000

/** Expired consents from the same client and user before the note shows. */
export const REPEAT_THRESHOLD = 2

/** Enough for a client asking every few minutes for an hour, and no more. */
const MAX_ENTRIES = 50

export interface ConsentView {
  /** The consent request id (the name predates it): one per request, so a reload is not a new view. */
  code: string
  clientId: string
  /** The signed-in Firebase UID, or null while signed out. */
  uid: string | null
  viewedAt: number
  /** Epoch ms the request dies, or null when the link carried no deadline. */
  expiresAt: number | null
  decided: boolean
  /**
   * Set once the server accepted an Allow, with the name the page showed: a
   * revisit of this request then says the app is connected, not that the
   * request expired (the server has no request left to describe).
   */
  approvedClientName?: string
}

/**
 * Same user, as far as the browser can tell: one side unknown (the view was
 * signed out) still counts, two different UIDs do not.
 */
function sameUser(a: string | null, b: string | null): boolean {
  return a === null || b === null || a === b
}

/**
 * How many earlier requests from this client and user expired undecided in the
 * last hour. The current request (`code`) is never one of them.
 */
export function countExpiredRepeats(
  history: ConsentView[],
  current: { code: string; clientId: string; uid: string | null },
  nowMs: number
): number {
  return history.filter(
    (v) =>
      v.code !== current.code &&
      v.clientId === current.clientId &&
      sameUser(v.uid, current.uid) &&
      !v.decided &&
      v.expiresAt !== null &&
      v.expiresAt <= nowMs &&
      v.viewedAt >= nowMs - REPEAT_WINDOW_MS
  ).length
}

export function showsRepeatNote(expiredRepeats: number): boolean {
  return expiredRepeats >= REPEAT_THRESHOLD
}

/**
 * The history with this view added, or its user filled in once known. Entries
 * older than the window are dropped, so the store never outgrows one hour.
 */
export function recordView(history: ConsentView[], view: ConsentView, nowMs: number): ConsentView[] {
  const existing = history.find((v) => v.code === view.code)
  const rest = history.filter((v) => v.code !== view.code && v.viewedAt >= nowMs - REPEAT_WINDOW_MS)
  const merged: ConsentView = existing
    ? { ...existing, uid: existing.uid ?? view.uid, decided: existing.decided || view.decided }
    : view
  return [...rest, merged].slice(-MAX_ENTRIES)
}

/** The history with this request marked approved or denied. */
export function markDecided(history: ConsentView[], code: string): ConsentView[] {
  return history.map((v) => (v.code === code ? { ...v, decided: true } : v))
}

/** The history with this request marked approved, under the client name the page showed. */
export function markApproved(history: ConsentView[], code: string, clientName: string): ConsentView[] {
  return history.map((v) => (v.code === code ? { ...v, decided: true, approvedClientName: clientName } : v))
}

/** The client name an approval of this request was recorded under, or null when it was never approved here. */
export function approvedClientName(history: ConsentView[], code: string): string | null {
  const name = history.find((v) => v.code === code)?.approvedClientName
  return typeof name === 'string' ? name : null
}

function isConsentView(v: unknown): v is ConsentView {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    typeof o.code === 'string' &&
    typeof o.clientId === 'string' &&
    (o.uid === null || typeof o.uid === 'string') &&
    typeof o.viewedAt === 'number' &&
    (o.expiresAt === null || typeof o.expiresAt === 'number') &&
    typeof o.decided === 'boolean' &&
    (o.approvedClientName === undefined || typeof o.approvedClientName === 'string')
  )
}

export function readConsentHistory(storage: Pick<Storage, 'getItem'> | undefined): ConsentView[] {
  try {
    const raw = storage?.getItem(CONSENT_HISTORY_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(isConsentView) : []
  } catch {
    // error-reporting: log-only — storage blocked (private mode) or a value
    // somebody edited; no history only means the note does not show.
    return []
  }
}

export function writeConsentHistory(storage: Pick<Storage, 'setItem'> | undefined, history: ConsentView[]): void {
  try {
    storage?.setItem(CONSENT_HISTORY_KEY, JSON.stringify(history))
  } catch {
    // error-reporting: log-only — storage full or blocked; the note is a hint,
    // and losing the history only means it shows later or not at all.
  }
}
