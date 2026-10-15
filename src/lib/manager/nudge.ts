import { MANAGER_BUDGETS, MANAGER_DAYS, type ManagerDay } from '@/lib/manager/manager-prompt'
import type { McpClientId } from '@/lib/mcp-install'

/**
 * The manager's reminder mode, for every AI that cannot run it on a schedule
 * (ChatGPT, Codex, Cursor, VS Code…). Antwork keeps the schedule instead: on
 * the chosen days, at the chosen local time, it emails a link that opens the
 * user's AI with the run prompt already in the chat (`/api/manager/open`).
 * Not unattended, but one click, in any client, and still no model on our
 * side.
 *
 * Stored on the user doc as `managerNudge`; the hourly manager-digest cron
 * reads it.
 */
export interface ManagerNudge {
  days: ManagerDay[]
  /** 24h "HH:MM" in `timeZone`. */
  time: string
  /** IANA zone from the browser that saved it. */
  timeZone: string
  /** Drafts per week, split over the runs. */
  budget: number
  clientId: McpClientId | 'other'
  workspaceId: string
  locale: 'en' | 'es'
  /** The local date (YYYY-MM-DD) of the last reminder, so one day gets one. */
  lastSentOn?: string
}

const CLIENT_IDS: ReadonlyArray<McpClientId | 'other'> = [
  'claude-code', 'claude-desktop', 'cursor', 'chatgpt', 'vscode', 'windsurf', 'codex', 'gemini-cli', 'openclaw', 'other',
]
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const ID = /^[A-Za-z0-9_-]{1,64}$/

function validZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || tz.length > 64) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    // error-reporting: log-only — an unknown zone is a refused input, not a fault.
    return false
  }
}

/** The settings from a request body, or null when anything is off. */
export function parseManagerNudge(body: unknown): Omit<ManagerNudge, 'lastSentOn'> | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const days = Array.isArray(b.days) ? [...new Set(b.days)] : []
  if (days.length === 0 || !days.every((d) => (MANAGER_DAYS as readonly unknown[]).includes(d))) return null
  if (typeof b.time !== 'string' || !TIME.test(b.time)) return null
  if (!validZone(b.timeZone)) return null
  if (!(MANAGER_BUDGETS as readonly unknown[]).includes(b.budget)) return null
  if (!CLIENT_IDS.includes(b.clientId as McpClientId)) return null
  if (typeof b.workspaceId !== 'string' || !ID.test(b.workspaceId)) return null
  const locale = b.locale === 'es' ? 'es' : 'en'
  return {
    days: MANAGER_DAYS.filter((d) => days.includes(d)),
    time: b.time,
    timeZone: b.timeZone,
    budget: b.budget as number,
    clientId: b.clientId as McpClientId | 'other',
    workspaceId: b.workspaceId,
    locale,
  }
}

/** The wall clock in `timeZone`: local date, weekday and minutes past midnight. */
export function localNow(now: number, timeZone: string): { date: string; day: ManagerDay; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'long',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(now))
      .map((p) => [p.type, p.value]),
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    day: String(parts.weekday).toLowerCase() as ManagerDay,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  }
}

/**
 * Due on a chosen day once the local time has passed, and once per day. "Has
 * passed" rather than "this hour", so a missed cron run sends late instead of
 * never.
 */
export function isNudgeDue(nudge: Pick<ManagerNudge, 'days' | 'time' | 'timeZone' | 'lastSentOn'>, now: number): boolean {
  const local = localNow(now, nudge.timeZone)
  if (!nudge.days.includes(local.day) || nudge.lastSentOn === local.date) return false
  const [h, m] = nudge.time.split(':').map(Number)
  return local.minutes >= h * 60 + m
}

/** Days from `today` until the next chosen day, 1-7: what one run covers. */
export function runWindowDays(days: readonly ManagerDay[], today: ManagerDay): number {
  const i = MANAGER_DAYS.indexOf(today)
  for (let step = 1; step <= 7; step++) {
    if (days.includes(MANAGER_DAYS[(i + step) % 7])) return step
  }
  return 7
}

/** How many of the next `window` local days (today included) have no post. */
export function emptyDayCount(postTimes: readonly number[], now: number, window: number, timeZone: string): number {
  const taken = new Set(postTimes.map((t) => localNow(t, timeZone).date))
  let empty = 0
  for (let i = 0; i < window; i++) {
    if (!taken.has(localNow(now + i * 86_400_000, timeZone).date)) empty++
  }
  return empty
}

/**
 * The link a reminder carries. It holds no user data (the run prompt is
 * generic), so it needs no sign-in; the route only turns it into the client's
 * prefilled chat.
 */
export function managerOpenUrl(n: Pick<ManagerNudge, 'clientId' | 'days' | 'budget' | 'locale' | 'workspaceId'>): string {
  const q = new URLSearchParams({ c: n.clientId, d: n.days.join(','), b: String(n.budget), l: n.locale, w: n.workspaceId })
  return `https://antwork.io/api/manager/open?${q.toString()}`
}

/** `/api/manager/open`'s query, validated; null when anything is off. */
export function parseOpenParams(q: URLSearchParams): Pick<ManagerNudge, 'clientId' | 'days' | 'budget' | 'locale' | 'workspaceId'> | null {
  const parsed = parseManagerNudge({
    days: (q.get('d') ?? '').split(',').filter(Boolean),
    time: '00:00',
    timeZone: 'UTC',
    budget: Number(q.get('b')),
    clientId: q.get('c'),
    workspaceId: q.get('w'),
    locale: q.get('l'),
  })
  if (!parsed) return null
  const { clientId, days, budget, locale, workspaceId } = parsed
  return { clientId, days, budget, locale, workspaceId }
}
