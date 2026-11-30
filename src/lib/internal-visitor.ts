/**
 * Is this browser ours, when nobody is signed in?
 *
 * `internal-accounts.ts` answers "is this person internal" from an EMAIL, which
 * the app only knows after sign-in. That covers the app; it cannot cover the
 * marketing site, where the founder is signed out and PostHog counts him as a
 * first-time visitor like anyone else.
 *
 * The email rule can only mark an identified (`person_mode: full`) event, so
 * an anonymous event lands in the `is_internal = 0` bucket alongside the real
 * people. `analytics.ts` states the hole in its own comment: "anything captured
 * before sign-in this session is already sent and cannot be recalled". For a
 * logged-out visit that is not a gap at the start of a session, it is the whole
 * session.
 *
 * It matters because our own visits should never move a chart — and every
 * browser and device counts as a separate
 * person, so checking the landing page on a phone and a laptop invents two.
 *
 * TAGGED, NEVER DROPPED, for the third time in this codebase — see
 * `automation-detection.ts` and the note in `server-analytics.ts`. Dropping
 * would make the pollution vanish AND make "how much of that traffic was me"
 * permanently unanswerable, which is the trap the identify-time
 * `opt_out_capturing()` already fell into: with the events gone, "no events"
 * and "nothing happened" look identical.
 *
 * The property name is `is_internal` deliberately — the same one
 * `server-analytics.ts` and `agent-service/app/analytics/__init__.py` write.
 * The `human_events` view reads that column straight off the event property,
 * with no person-property derivation (verified on prd: property absent → 0,
 * property `false` → 0, property `true` → 1), so browser events land in the
 * existing column and every insight built on it keeps working unchanged.
 *
 * No `'use client'`, one exported predicate, the rule in one place — the same
 * shape as `internal-accounts.ts` and `automation-detection.ts`.
 */

/**
 * Where the flag lives between visits.
 *
 * `localStorage`, not a cookie: this never needs to reach the server, and a
 * cookie would ride on every request to no purpose. Not `sessionStorage` —
 * the point is that it survives, so the flag is set once per device and then
 * forgotten about.
 */
export const INTERNAL_VISITOR_STORAGE_KEY = 'antwork_internal_visitor'

/** `?internal=1` arms it, `?internal=0` disarms it. */
export const INTERNAL_VISITOR_PARAM = 'internal'

export type InternalVisitorInputs = {
  /** `window.location.search`, including the leading `?`. */
  search: string
  /** Whatever `localStorage` already holds for the key, or null. */
  stored: string | null
}

export type InternalVisitorSignal = {
  isInternal: boolean
  /**
   * What the caller should do to storage. Separated from the verdict so the
   * decision stays a pure function and the IO stays in one place — the same
   * split `automation-detection.ts` makes between `classifyAutomation` and
   * `detectAutomation`, and the reason its rules are testable under
   * `jest-environment-node` where there is no `window` at all.
   */
  persist: 'set' | 'clear' | 'keep'
}

const HUMAN: InternalVisitorSignal = { isInternal: false, persist: 'keep' }

/**
 * The rule, as a pure function.
 *
 * An explicit `?internal=0` must beat stored state, or the flag would be a
 * one-way door: armed on a device, unarmable without opening devtools. That
 * matters more than it sounds, because the device most likely to be wrongly
 * armed is a phone.
 */
export function classifyInternalVisitor(inputs: InternalVisitorInputs): InternalVisitorSignal {
  const param = new URLSearchParams(inputs.search).get(INTERNAL_VISITOR_PARAM)

  if (param === '1') {
    return { isInternal: true, persist: 'set' }
  }
  if (param === '0') {
    return { isInternal: false, persist: 'clear' }
  }

  return inputs.stored === '1' ? { isInternal: true, persist: 'keep' } : HUMAN
}

let cached: boolean | undefined

/**
 * Resolve once per page load, then reuse.
 *
 * Cached for the same reason `detectAutomation` is: `before_send` runs on every
 * single event, including the ones posthog-js sends itself before any effect of
 * ours has fired, and neither a `URLSearchParams` parse nor a `localStorage`
 * read belongs on that path more than once.
 *
 * The consequence is that toggling the param during a client-side navigation
 * does not take effect until the next full load. Acceptable: changing a query
 * param in the address bar IS a full load, which is the only way anyone will
 * ever use this.
 */
export function detectInternalVisitor(): boolean {
  if (cached !== undefined) {
    return cached
  }
  if (typeof window === 'undefined') {
    return false
  }

  let stored: string | null = null
  try {
    stored = window.localStorage.getItem(INTERNAL_VISITOR_STORAGE_KEY)
  } catch {
    // error-reporting: log-only — a blocked storage read is the browser working
    // as configured, not a defect; there is no line of ours anyone would change.
    //
    // Safari in private mode, and any browser set to block site data, throws on
    // access rather than returning null. A visitor we cannot read is not
    // internal — the founder's own devices are exactly the ones where this
    // works, so failing to "not internal" costs nothing and never mislabels a
    // real visitor as ours.
  }

  const signal = classifyInternalVisitor({ search: window.location.search, stored })

  try {
    if (signal.persist === 'set') {
      window.localStorage.setItem(INTERNAL_VISITOR_STORAGE_KEY, '1')
    } else if (signal.persist === 'clear') {
      window.localStorage.removeItem(INTERNAL_VISITOR_STORAGE_KEY)
    }
  } catch {
    // error-reporting: log-only — same as the read above, and a quota or
    // blocked-origin write failure recovers on its own.
    //
    // The verdict still holds for this page load; it just will not survive to
    // the next one.
  }

  cached = signal.isInternal
  return cached
}

/** Test seam. Nothing in the app should need this. */
export function resetInternalVisitorCache(): void {
  cached = undefined
}
