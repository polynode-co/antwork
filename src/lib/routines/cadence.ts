import { isValidTimeZone, slotInstants, zonedParts, zonedTimeToUtc } from '@/lib/posts/posting-settings'

/**
 * When a routine is due, and what a valid routine looks like. Pure: no
 * Firestore, no clock of its own, so the web form, the engine and the cron
 * agree on every instant.
 *
 * Two cadences:
 * - `weekly`: on some ISO weekdays (1 = Monday … 7 = Sunday) at one local time;
 * - `interval`: every N days at one local time, counted from the local date
 *   the routine was created (its anchor).
 * Times are wall-clock in the routine's own IANA zone, so 09:00 stays 09:00
 * across a daylight-saving change.
 */

export type RoutineMode = 'draft' | 'schedule' | 'publish'
export const ROUTINE_MODES: readonly RoutineMode[] = ['draft', 'schedule', 'publish']

export type RoutineCadence =
  | { kind: 'weekly'; days: number[]; time: string; timezone: string }
  | { kind: 'interval'; everyDays: number; time: string; timezone: string }

export const MAX_ROUTINE_NAME = 80
export const MAX_ROUTINE_BRIEF = 2000
export const MAX_ROUTINE_ACCOUNTS = 10
export const MAX_POSTS_PER_RUN = 20
export const MAX_INTERVAL_DAYS = 90

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/
const DAY_MS = 86_400_000

export interface RoutineFields {
  name: string
  brief: string
  accountIds: string[]
  cadence: RoutineCadence
  mode: RoutineMode
  maxPostsPerRun: number
}

export type RoutineFieldError = { ok: false; code: 'invalid_routine'; param: string; message: string }

const bad = (param: string, message: string): RoutineFieldError => ({ ok: false, code: 'invalid_routine', param, message })

export function validateCadence(raw: unknown): { ok: true; cadence: RoutineCadence } | RoutineFieldError {
  if (!raw || typeof raw !== 'object') return bad('cadence', '`cadence` is required.')
  const c = raw as Record<string, unknown>
  if (typeof c.time !== 'string' || !TIME.test(c.time)) return bad('cadence.time', '`cadence.time` must be HH:MM, 24-hour.')
  if (typeof c.timezone !== 'string' || !isValidTimeZone(c.timezone)) {
    return bad('cadence.timezone', '`cadence.timezone` must be an IANA zone, e.g. Europe/Madrid.')
  }
  if (c.kind === 'weekly') {
    const days = Array.isArray(c.days) ? [...new Set(c.days)] : []
    if (!days.length || !days.every((d) => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 7)) {
      return bad('cadence.days', '`cadence.days` must list ISO weekdays, 1 (Monday) to 7 (Sunday).')
    }
    return { ok: true, cadence: { kind: 'weekly', days: (days as number[]).sort((a, b) => a - b), time: c.time, timezone: c.timezone } }
  }
  if (c.kind === 'interval') {
    const n = c.everyDays
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_INTERVAL_DAYS) {
      return bad('cadence.everyDays', `\`cadence.everyDays\` must be a whole number from 1 to ${MAX_INTERVAL_DAYS}.`)
    }
    return { ok: true, cadence: { kind: 'interval', everyDays: n, time: c.time, timezone: c.timezone } }
  }
  return bad('cadence.kind', '`cadence.kind` must be `weekly` or `interval`.')
}

/**
 * Check a whole routine (`partial`: only the fields present, for an edit).
 * Account ownership is the engine's to check; this is shape only.
 */
export function validateRoutineFields(
  input: Record<string, unknown>,
  partial = false,
): { ok: true; fields: Partial<RoutineFields> } | RoutineFieldError {
  const out: Partial<RoutineFields> = {}
  const has = (k: string) => input[k] !== undefined
  if (!partial || has('name')) {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (!name || name.length > MAX_ROUTINE_NAME) {
      return bad('name', `\`name\` must be 1-${MAX_ROUTINE_NAME} characters (this one is ${name.length}).`)
    }
    out.name = name
  }
  if (!partial || has('brief')) {
    const brief = typeof input.brief === 'string' ? input.brief.trim() : ''
    if (!brief || brief.length > MAX_ROUTINE_BRIEF) {
      // The length sent, so the AI shortens it by the right amount (#3313).
      return bad(
        'brief',
        `\`brief\` must be 1-${MAX_ROUTINE_BRIEF} characters (this one is ${brief.length}): what to post, how many, in what tone.`,
      )
    }
    out.brief = brief
  }
  if (!partial || has('accountIds')) {
    const ids = Array.isArray(input.accountIds) ? [...new Set(input.accountIds)] : []
    if (!ids.length || ids.length > MAX_ROUTINE_ACCOUNTS || !ids.every((id) => typeof id === 'string' && id)) {
      return bad('accountIds', `\`accountIds\` must list 1-${MAX_ROUTINE_ACCOUNTS} connected accounts.`)
    }
    out.accountIds = ids as string[]
  }
  if (!partial || has('cadence')) {
    const cadence = validateCadence(input.cadence)
    if (!cadence.ok) return cadence
    out.cadence = cadence.cadence
  }
  // A new routine without a mode leaves drafts for approval (decided 2026-11-10, #2639).
  if (!partial && !has('mode')) {
    out.mode = 'draft'
  } else if (has('mode')) {
    if (!ROUTINE_MODES.includes(input.mode as RoutineMode)) {
      return bad('mode', '`mode` must be `draft` (drafts for approval), `schedule` or `publish`.')
    }
    out.mode = input.mode as RoutineMode
  }
  if (!partial || has('maxPostsPerRun')) {
    const n = input.maxPostsPerRun
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_POSTS_PER_RUN) {
      return bad('maxPostsPerRun', `\`maxPostsPerRun\` must be a whole number from 1 to ${MAX_POSTS_PER_RUN}.`)
    }
    out.maxPostsPerRun = n
  }
  return { ok: true, fields: out }
}

function hhmm(time: string): [number, number] {
  const [h, m] = time.split(':').map(Number)
  return [h, m]
}

/** The interval cadence's due instant `k` steps after the anchor's local date. */
function intervalAt(cadence: Extract<RoutineCadence, { kind: 'interval' }>, anchorMs: number, k: number): number {
  const a = zonedParts(anchorMs, cadence.timezone)
  const d = new Date(Date.UTC(a.year, a.month - 1, a.day, 12) + k * cadence.everyDays * DAY_MS)
  const [h, m] = hhmm(cadence.time)
  return zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), h, m, cadence.timezone)
}

/** Due instants in `(from, until]`, in order. `anchorMs` is when the routine was created. */
export function dueInstants(cadence: RoutineCadence, anchorMs: number, from: number, until: number): number[] {
  if (until <= from) return []
  if (cadence.kind === 'weekly') {
    return slotInstants(
      cadence.days.map((day) => ({ day, time: cadence.time })),
      cadence.timezone,
      from,
      until,
    ).map((s) => s.at)
  }
  const span = cadence.everyDays * DAY_MS
  let k = Math.max(0, Math.floor((from - anchorMs) / span) - 1)
  const out: number[] = []
  for (let guard = 0; guard < 1000; guard++, k++) {
    const at = intervalAt(cadence, anchorMs, k)
    if (at > until) break
    if (at > from && at >= anchorMs) out.push(at)
  }
  return out
}

/** The next due instant after `now`, or null when none falls in the next 100 days. */
export function nextDueAfter(cadence: RoutineCadence, anchorMs: number, now: number): number | null {
  const reach = cadence.kind === 'weekly' ? 8 * DAY_MS : (cadence.everyDays + 2) * DAY_MS
  return dueInstants(cadence, anchorMs, now, now + reach)[0] ?? null
}

/** The latest due instant at or before `now` (and after the anchor), or null. */
export function lastDueAtOrBefore(cadence: RoutineCadence, anchorMs: number, now: number): number | null {
  const reach = cadence.kind === 'weekly' ? 8 * DAY_MS : (cadence.everyDays + 2) * DAY_MS
  const list = dueInstants(cadence, anchorMs, Math.max(anchorMs - 1, now - reach), now)
  return list.length ? list[list.length - 1] : null
}
