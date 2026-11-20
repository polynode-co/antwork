import { dueInstants, type RoutineCadence, type RoutineMode } from '@/lib/routines/cadence'
import type { PublicRoutine, PublicRoutineRun } from '@/lib/routines/routines'
import type { RoutineTriggerKind } from '@/lib/routines/trigger'
import { aiName, cadencePhrase, platformName, problemRun, routinePlatforms, weekdayName } from './routine-sentence'

/**
 * The numbers and short labels of the Autopilot v3 pages (Pencil bDy07 list,
 * mWGhu detail, D7o5JW form). Pure, so the pages and their tests share them.
 *
 * Every total comes from the runs the routines API already returns: a routine
 * keeps its last 20 runs (`MAX_RUNS_KEPT`), so the totals say "of the last N
 * runs" rather than "ever".
 */

type Translate = (key: string, values?: Record<string, string | number>) => string

export interface RunTotals {
  /** Runs kept on the routine (at most 20): the window every other number covers. */
  window: number
  /** Runs the AI started (or Antwork started and it picked up). */
  ran: number
  posts: number
  scheduled: number
  published: number
}

export function runTotals(runs: Pick<PublicRoutineRun, 'outcome' | 'posts' | 'scheduled' | 'published'>[]): RunTotals {
  return runs.reduce<RunTotals>(
    (acc, r) => ({
      window: acc.window + 1,
      ran: acc.ran + (r.outcome === 'ran' || r.outcome === 'fired' ? 1 : 0),
      posts: acc.posts + (r.posts ?? 0),
      scheduled: acc.scheduled + (r.scheduled ?? 0),
      published: acc.published + (r.published ?? 0),
    }),
    { window: 0, ran: 0, posts: 0, scheduled: 0, published: 0 },
  )
}

type NeedsYouFields = Pick<PublicRoutine, 'runs' | 'status' | 'statusReason'> & { warning?: PublicRoutine['warning'] }

/**
 * The "Needs you" tab: an active routine whose latest run didn't happen, one
 * Antwork paused for the plan, or one whose next run will not start (`warning`).
 */
export function needsYou(r: NeedsYouFields): boolean {
  return problemRun(r) !== null || r.statusReason === 'plan' || !!r.warning
}

export type RoutineTab = 'all' | 'on' | 'paused' | 'needsYou'
export const ROUTINE_TABS: readonly RoutineTab[] = ['all', 'on', 'paused', 'needsYou']

export function inTab(r: NeedsYouFields, tab: RoutineTab): boolean {
  if (tab === 'on') return r.status === 'active'
  if (tab === 'paused') return r.status !== 'active'
  if (tab === 'needsYou') return needsYou(r)
  return true
}

/** The AI a routine runs in, with its logo when Antwork knows it. */
export interface RoutineAi {
  name: string
  logo: string | null
  invert?: boolean
  /** Antwork starts each run (a Claude trigger, ChatGPT events, a webhook). */
  antwork: boolean
}

const AI_LOGOS: Record<string, { logo: string; invert?: boolean }> = {
  Claude: { logo: '/claude-logo.png' },
  'Claude Code': { logo: '/claude-code-bot-icon.png' },
  ChatGPT: { logo: '/mcp-clients/chatgpt-logo.png', invert: true },
  Codex: { logo: '/mcp-clients/codex-logo.png' },
  Grok: { logo: '/mcp-clients/grok-logo.png' },
  Cursor: { logo: '/cursor-logo.png' },
  Gemini: { logo: '/mcp-clients/gemini-logo.png' },
}

export function routineAi(r: Pick<PublicRoutine, 'trigger' | 'runs'>, t: Translate): RoutineAi {
  const kind: RoutineTriggerKind = r.trigger?.kind ?? 'own_scheduler'
  const name = aiName(r, t)
  const known = AI_LOGOS[name]
  return { name, logo: known?.logo ?? null, invert: known?.invert, antwork: kind !== 'own_scheduler' }
}

/** "Mon, Thu at 10:00", "Weekdays at 12:00", "Every day at 9:00", "Every 3 days at 18:00". */
export function shortCadence(c: RoutineCadence, locale: string, t: Translate): string {
  if (c.kind === 'interval') return t('list.cadence.everyDays', { count: c.everyDays, time: c.time })
  if (c.days.length === 7) return t('list.cadence.everyDay', { time: c.time })
  const set = new Set(c.days)
  if (set.size === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return t('list.cadence.weekdays', { time: c.time })
  const days = [...c.days].sort((a, b) => a - b).map((d) => weekdayName(d, locale, 'short'))
  return t('list.cadence.days', { days: days.join(', '), time: c.time })
}

/** "Drafts for my approval · up to 3 posts". */
export function modeLine(r: { mode: RoutineMode; maxPostsPerRun: number }, t: Translate): string {
  return `${t(`list.modeLabel.${r.mode}`)} · ${t('list.postsCount', { count: r.maxPostsPerRun })}`
}

const SHORT_REASONS = new Set([
  'token_invalid',
  'routine_paused_or_bad_request',
  'no_access',
  'routine_not_found',
  'no_subscriptions',
  'no_endpoints',
  'delivery_failed',
  'expired',
  'gave_up',
  'not_sent',
])

export type RunTone = 'ok' | 'bad' | 'pending'

const TONE: Record<PublicRoutineRun['outcome'], RunTone> = {
  ran: 'ok',
  fired: 'pending',
  firing: 'pending',
  missed: 'bad',
  fire_failed: 'bad',
  no_callback: 'bad',
}

export function runTone(run: Pick<PublicRoutineRun, 'outcome'>): RunTone {
  return TONE[run.outcome]
}

/** The outcome word of a run: "Ran", "Couldn't start", "No answer", "Missed", "Starting", "Started". */
export function outcomeLabel(run: Pick<PublicRoutineRun, 'outcome' | 'dueAt'>, t: Translate): string {
  if (run.outcome === 'ran') return run.dueAt ? t('runs.ran') : t('runs.offSchedule')
  if (run.outcome === 'missed') return t('runs.missed')
  return t(`runsExtra.${run.outcome}`)
}

/** Why a run didn't happen, in two or three words ("token refused"). */
export function shortReason(run: Pick<PublicRoutineRun, 'outcome' | 'fireError'>, t: Translate): string {
  if (run.outcome === 'no_callback') return t('list.shortReasons.no_callback')
  if (run.outcome === 'missed' && !run.fireError) return t('list.shortReasons.missed')
  return t(`list.shortReasons.${run.fireError && SHORT_REASONS.has(run.fireError) ? run.fireError : 'other'}`)
}

/** What a run made, the way the list's "Last run" column says it: "3 drafts", "1 scheduled", "3 published". */
export function madeLabel(run: Pick<PublicRoutineRun, 'posts' | 'scheduled' | 'published'>, t: Translate): string {
  if (run.published > 0) return t('list.made.published', { count: run.published })
  if (run.scheduled > 0) return t('list.made.scheduled', { count: run.scheduled })
  if (run.posts > 0) return t('list.made.drafts', { count: run.posts })
  return t('list.made.none')
}

/** "Mon 9 · 10:02": a run's day and time in the routine's zone. */
export function runStamp(iso: string | null, zone: string, locale: string): string {
  if (!iso) return ''
  const at = new Date(iso)
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', timeZone: zone }).format(at)
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).format(at)
  return `${day} · ${time}`
}

/** "Thu 12 Nov · 10:00": a due time, with its month, in the routine's zone. */
export function dueStamp(iso: string | number | null, zone: string, locale: string): string {
  if (iso === null) return ''
  const at = new Date(iso)
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone }).format(at)
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).format(at)
  return `${day} · ${time}`
}

/** "10:02": a time of day in the routine's zone. */
export function timeOfDay(iso: string | null, zone: string, locale: string): string {
  if (!iso) return ''
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).format(new Date(iso))
}

/** The next `n` due times from `now`, for the form's "Next runs" (a new routine anchors on now). */
export function upcomingRuns(cadence: RoutineCadence, anchorMs: number, now: number, n = 3): number[] {
  const reach = cadence.kind === 'weekly' ? (7 * n + 1) * 86_400_000 : (cadence.everyDays * n + 2) * 86_400_000
  return dueInstants(cadence, anchorMs, now, now + reach).slice(0, n)
}

function lowerFirst(s: string, locale: string): string {
  return s ? s.charAt(0).toLocaleLowerCase(locale) + s.slice(1) : s
}

/**
 * What to say to an AI in a chat to save the same routine through
 * `manage_routine`: "Set up an Antwork routine called "Weekly specials":
 * every Monday at 10:00, draft up to 3 posts for Instagram and X, for my
 * approval. Brief: …".
 */
export function chatPrompt(
  d: { name: string; brief: string; mode: RoutineMode; maxPostsPerRun: number; cadence: RoutineCadence; accountIds: string[] },
  opts: { locale: string; t: Translate; platformOf: (id: string) => string | undefined },
): string {
  const platforms = routinePlatforms(d.accountIds, opts.platformOf).map(platformName)
  let list = platforms.join(', ')
  try {
    const ListFormat = (Intl as unknown as { ListFormat: new (l: string, o: object) => { format: (x: string[]) => string } }).ListFormat
    list = new ListFormat(opts.locale, { style: 'long', type: 'conjunction' }).format(platforms)
  } catch {
    // error-reporting: log-only — an old engine without ListFormat; a comma list reads fine.
  }
  return opts.t(`editor.chatPrompt.${d.mode}`, {
    name: d.name.trim() || opts.t('editor.chatPromptUnnamed'),
    when: lowerFirst(cadencePhrase(d.cadence, opts.locale, opts.t), opts.locale),
    count: d.maxPostsPerRun,
    platforms: list || opts.t('editor.chatPromptAccounts'),
    brief: d.brief.trim() || opts.t('editor.chatPromptNoBrief'),
  })
}
