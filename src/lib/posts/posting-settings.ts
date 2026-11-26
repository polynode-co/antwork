/**
 * An account's own posting rules, set by its owner: a daily maximum below the
 * platform's, a minimum gap between posts, and weekly posting slots.
 *
 * Why: without them an agent enforces limits Antwork does not know about,
 * counted by reading every recent post, and picks times by hand. Stored on the `social_accounts` doc as
 * `posting`, written only server-side (the browser cannot read that
 * collection), and enforced by the same commit check as the platform caps
 * (`assertDailyCapRoom`).
 *
 * Pure: parsing, validation and time-zone arithmetic only.
 */

export interface PostingSlot {
  /** ISO weekday: 1 = Monday … 7 = Sunday. */
  day: number
  /** Local wall-clock time, `HH:MM` (24h). */
  time: string
}

export interface PostingSettings {
  maxPostsPerDay?: number
  minGapMinutes?: number
  slots?: PostingSlot[]
  /** IANA zone the slots are in; falls back to the workspace's, then UTC. */
  timezone?: string
}

export const MAX_SLOTS = 50
export const MAX_GAP_MINUTES = 24 * 60
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    // error-reporting: log-only — an unknown zone name is the answer here.
    return false
  }
}

/** The stored `posting` map, read leniently: anything malformed is dropped, never thrown. */
export function parsePostingSettings(raw: unknown): PostingSettings | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const out: PostingSettings = {}
  if (Number.isInteger(r.maxPostsPerDay) && (r.maxPostsPerDay as number) > 0) out.maxPostsPerDay = r.maxPostsPerDay as number
  if (Number.isInteger(r.minGapMinutes) && (r.minGapMinutes as number) > 0) out.minGapMinutes = r.minGapMinutes as number
  if (typeof r.timezone === 'string' && isValidTimeZone(r.timezone)) out.timezone = r.timezone
  if (Array.isArray(r.slots)) {
    const slots = r.slots
      .filter((s): s is PostingSlot => {
        const o = s as Record<string, unknown>
        return !!o && Number.isInteger(o.day) && (o.day as number) >= 1 && (o.day as number) <= 7 && typeof o.time === 'string' && TIME.test(o.time)
      })
      .map((s) => ({ day: s.day, time: s.time }))
    if (slots.length) out.slots = sortSlots(slots)
  }
  return Object.keys(out).length ? out : null
}

function sortSlots(slots: PostingSlot[]): PostingSlot[] {
  const seen = new Set<string>()
  return slots
    .filter((s) => {
      const k = `${s.day}-${s.time}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .sort((a, b) => a.day - b.day || a.time.localeCompare(b.time))
}

export type PostingSettingsPatch = {
  maxPostsPerDay?: number | null
  minGapMinutes?: number | null
  slots?: PostingSlot[] | null
  timezone?: string | null
}

/**
 * Validate a change from any surface (web, MCP `update_workspace`, API
 * `PATCH /api/v1/accounts/{id}`). `null` clears a field, and `null` in place
 * of the object clears them all: `update_workspace(account_posting={id: null})`
 * is how an AI asks to remove an account's rules (#3144). `platformCap` is the
 * account's platform maximum on its owner's plan: a user limit above it would
 * never bind, so it is refused rather than silently meaningless.
 */
export function validatePostingPatch(
  input: unknown,
  platformCap: number | null,
): { ok: true; patch: PostingSettingsPatch } | { ok: false; message: string } {
  if (input === null) return { ok: true, patch: { maxPostsPerDay: null, minGapMinutes: null, slots: null, timezone: null } }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, message: 'Posting settings are an object: maxPostsPerDay, minGapMinutes, slots, timezone. null removes them all.' }
  }
  const r = input as Record<string, unknown>
  const known = new Set(['maxPostsPerDay', 'minGapMinutes', 'slots', 'timezone'])
  const unknown = Object.keys(r).filter((k) => !known.has(k))
  if (unknown.length) return { ok: false, message: `Unknown posting setting(s): ${unknown.join(', ')}. Valid: ${[...known].join(', ')}.` }
  const patch: PostingSettingsPatch = {}

  if ('maxPostsPerDay' in r) {
    const v = r.maxPostsPerDay
    if (v === null) patch.maxPostsPerDay = null
    else if (!Number.isInteger(v) || (v as number) < 1) return { ok: false, message: 'maxPostsPerDay is a whole number of at least 1, or null to remove it.' }
    else if (platformCap && (v as number) > platformCap) {
      return { ok: false, message: `maxPostsPerDay can be at most ${platformCap}, this account's platform maximum on its plan.` }
    } else patch.maxPostsPerDay = v as number
  }
  if ('minGapMinutes' in r) {
    const v = r.minGapMinutes
    if (v === null) patch.minGapMinutes = null
    else if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > MAX_GAP_MINUTES) {
      return { ok: false, message: `minGapMinutes is a whole number from 1 to ${MAX_GAP_MINUTES}, or null to remove it.` }
    } else patch.minGapMinutes = v as number
  }
  if ('timezone' in r) {
    const v = r.timezone
    if (v === null) patch.timezone = null
    else if (typeof v !== 'string' || !isValidTimeZone(v)) return { ok: false, message: 'timezone is an IANA time zone such as "Europe/Madrid".' }
    else patch.timezone = v
  }
  if ('slots' in r) {
    const v = r.slots
    if (v === null || (Array.isArray(v) && v.length === 0)) patch.slots = null
    else if (!Array.isArray(v)) return { ok: false, message: 'slots is a list of {day, time}: day 1 (Monday) to 7 (Sunday), time "HH:MM".' }
    else {
      if (v.length > MAX_SLOTS) return { ok: false, message: `At most ${MAX_SLOTS} slots a week.` }
      const slots: PostingSlot[] = []
      for (const s of v) {
        const o = (s ?? {}) as Record<string, unknown>
        if (!Number.isInteger(o.day) || (o.day as number) < 1 || (o.day as number) > 7 || typeof o.time !== 'string' || !TIME.test(o.time)) {
          return { ok: false, message: 'Each slot is {day, time}: day 1 (Monday) to 7 (Sunday), time "HH:MM" (24h).' }
        }
        slots.push({ day: o.day as number, time: o.time })
      }
      patch.slots = sortSlots(slots)
    }
  }
  return { ok: true, patch }
}

/** Apply a validated patch to the stored settings. */
export function applyPostingPatch(current: PostingSettings | null, patch: PostingSettingsPatch): PostingSettings | null {
  const next: Record<string, unknown> = { ...(current ?? {}) }
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k]
    else if (v !== undefined) next[k] = v
  }
  return parsePostingSettings(next)
}

// ---------------------------------------------------------------------------
// Time zones, with Intl only
// ---------------------------------------------------------------------------

interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  /** ISO weekday, 1 = Monday. */
  weekday: number
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }

export function zonedParts(at: number, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  }).formatToParts(new Date(at))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    weekday: WEEKDAYS[get('weekday')] ?? 1,
  }
}

/** Offset of `timeZone` from UTC at `at`, in ms (Madrid in summer: +2h). */
function offsetAt(at: number, timeZone: string): number {
  const p = zonedParts(at, timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
  return asUtc - Math.floor(at / 60_000) * 60_000
}

/**
 * The instant a local wall-clock time names in `timeZone`. A time skipped by
 * a spring-forward gap moves to the same clock reading after the jump (02:30
 * becomes 03:30); a repeated autumn hour takes its first occurrence.
 */
export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): number {
  const naive = Date.UTC(year, month - 1, day, hour, minute)
  // The zone's offset half a day either side covers any transition that day.
  const before = offsetAt(naive - 12 * 3600_000, timeZone)
  const after = offsetAt(naive + 12 * 3600_000, timeZone)
  const reads = (t: number) => {
    const p = zonedParts(t, timeZone)
    return p.year === year && p.month === month && p.day === day && p.hour === hour && p.minute === minute
  }
  const valid = [naive - before, naive - after].filter(reads)
  // A repeated hour reads back both ways: the first occurrence. A skipped one
  // reads back neither way: the same clock reading after the jump.
  return valid.length ? Math.min(...valid) : naive - before
}

/**
 * Slot instants from `from` (exclusive) up to `until` (inclusive), in order.
 * Pure: walks local calendar days in `timeZone`.
 */
export function slotInstants(slots: PostingSlot[], timeZone: string, from: number, until: number): Array<{ at: number; slot: PostingSlot }> {
  if (!slots.length || until <= from) return []
  const out: Array<{ at: number; slot: PostingSlot }> = []
  const start = zonedParts(from, timeZone)
  // Noon UTC on the local start date: safe to step by 24h without crossing dates twice.
  let cursor = Date.UTC(start.year, start.month - 1, start.day, 12)
  const days = Math.ceil((until - from) / 86_400_000) + 2
  for (let i = 0; i < days; i++, cursor += 86_400_000) {
    const d = new Date(cursor)
    const y = d.getUTCFullYear()
    const m = d.getUTCMonth() + 1
    const dd = d.getUTCDate()
    const weekday = ((d.getUTCDay() + 6) % 7) + 1
    for (const slot of slots) {
      if (slot.day !== weekday) continue
      const [hh, mm] = slot.time.split(':').map(Number)
      const at = zonedTimeToUtc(y, m, dd, hh, mm, timeZone)
      if (at > from && at <= until) out.push({ at, slot })
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

/**
 * Where a posting cadence the user asked for is set, so the agent finds the
 * setting when the user asks for one in their own words. Agent-facing only: Compose and the
 * REST API word these refusals with `dailyCapMessage`, which has no tool names.
 *
 * A cadence is slots, not a limit (#3464): saved as `maxPostsPerDay`, it would
 * refuse the user's own publish-now and any extra post they ask for.
 */
export const CADENCE_HINT =
  'If the user asked for a cadence (e.g. 3 posts a day, or at 12:00 and 19:00), set it once as this account\'s posting slots with ' +
  'update_workspace(account_posting={<accountId>: {slots: [{day, time}], timezone}}) and schedule with scheduled_for="next_slot". ' +
  'maxPostsPerDay and minGapMinutes are only for a maximum or a minimum gap the user states: they count any rolling 24 hours ' +
  'and refuse every send over them, publish-now included.'

/**
 * For an owner's own limit (`account_limit_reached`): the next step. An assistant may
 * have written these limits for a cadence, so the refusal says how to lift them.
 *
 * `reasons` names every limit this send breaks. Naming only one left the
 * assistant to lift it, send again and be refused by the other (#3482), so with both the call lifts both and the user is asked once.
 */
export function ownLimitHint(reasons: 'per_day' | 'min_gap' | null | readonly ('per_day' | 'min_gap')[]): string {
  const list = typeof reasons === 'string' || reasons === null ? [reasons] : reasons
  if (list.includes('per_day') && list.includes('min_gap')) {
    return (
      'Both are limits the user set for this account: the daily one counts any rolling 24 hours, not a calendar day, and both hold every send, ' +
      'publish-now included. This post breaks both, so ask the user once about both, then ' +
      'update_workspace(account_posting={<accountId>: {"maxPostsPerDay": null, "minGapMinutes": null}}) removes them, or a higher ' +
      'maxPostsPerDay and a lower minGapMinutes loosen them; lifting only one leaves this send refused by the other. A cadence belongs in `slots`, not in these limits.'
    )
  }
  const reason = list[0] ?? null
  const field = reason === 'min_gap' ? 'minGapMinutes' : 'maxPostsPerDay'
  const rule =
    reason === 'min_gap'
      ? 'This is the minimum gap the user set for this account, held on every send, publish-now included.'
      : 'This is the limit the user set for this account: it counts any rolling 24 hours, not a calendar day, and holds every send, publish-now included.'
  return (
    `${rule} If the user wants this post out now, ask them, then update_workspace(account_posting={<accountId>: {"${field}": null}}) ` +
    'removes it, or a higher number raises it. A cadence belongs in `slots`, not in this limit.'
  )
}
