import type { RoutineCadence, RoutineMode } from '@/lib/routines/cadence'
import type { PublicRoutine, PublicRoutineRun, RoutineRunOutcome } from '@/lib/routines/routines'
import type { RoutineTriggerKind } from '@/lib/routines/trigger'

/**
 * The words of the Routines list (Pencil "Routines · Concept A2 · Compact
 * rows"): a routine read as one sentence, its last runs as dots, the reason a
 * run went wrong. Pure, so the page and its tests share them.
 */

type Translate = (key: string, values?: Record<string, string | number>) => string

/** ISO weekday (1 = Monday) to the locale's name. 2024-01-01 was a Monday. */
export function weekdayName(day: number, locale: string, style: 'long' | 'short' = 'long'): string {
  return new Intl.DateTimeFormat(locale, { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, day)))
}

function joinList(items: string[], locale: string): string {
  if (items.length <= 1) return items[0] ?? ''
  try {
    // `Intl.ListFormat` is in every supported browser but not in this TS lib target.
    const ListFormat = (Intl as unknown as { ListFormat: new (l: string, o: object) => { format: (x: string[]) => string } }).ListFormat
    return new ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items)
  } catch {
    // error-reporting: log-only — an old engine without ListFormat; a comma list reads fine.
    return items.join(', ')
  }
}

/** "Every Monday at 9:00", "Every Tuesday and Thursday at 8:30", "Every weekday at 12:00", "Every day at 9:00", "Every 3 days at 9:00". */
export function cadencePhrase(c: RoutineCadence, locale: string, t: Translate): string {
  if (c.kind === 'interval') return t('sentence.everyDays', { count: c.everyDays, time: c.time })
  if (c.days.length === 7) return t('sentence.everyDay', { time: c.time })
  // Monday to Friday reads as one word, not five names (the Daily X post suggestion).
  const set = new Set(c.days)
  if (set.size === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return t('sentence.everyWeekday', { time: c.time })
  const days = joinList([...c.days].sort((a, b) => a - b).map((d) => weekdayName(d, locale)), locale)
  return t('sentence.everyWeekly', { days, time: c.time })
}

const CLIENT_NAMES: Record<string, string> = {
  claude: 'Claude',
  claude_web: 'Claude',
  claude_code: 'Claude Code',
  chatgpt: 'ChatGPT',
  openai: 'ChatGPT',
  codex: 'Codex',
  grok: 'Grok',
  grok_bot: 'Grok',
  cursor: 'Cursor',
  gemini: 'Gemini',
}

/** "grok_bot" → "Grok"; an unknown client keeps its own name. */
export function clientLabel(client: string): string {
  const key = Object.keys(CLIENT_NAMES).find((k) => client.toLowerCase().includes(k))
  return key ? CLIENT_NAMES[key] : client
}

/** The AI that runs it: the trigger says for Antwork-started ones, the last run's client for the rest. */
export function aiName(r: Pick<PublicRoutine, 'trigger' | 'runs'>, t: Translate): string {
  const kind = r.trigger?.kind ?? 'own_scheduler'
  if (kind === 'claude_routine') return 'Claude'
  if (kind === 'chatgpt_events') return 'ChatGPT'
  if (kind === 'webhook') return t('sentence.yourAutomation')
  const client = r.runs.find((run) => run.client)?.client?.toLowerCase() ?? ''
  const known = Object.keys(CLIENT_NAMES).find((k) => client.includes(k))
  return known ? CLIENT_NAMES[known] : t('sentence.yourAi')
}

const PLATFORM_NAMES: Record<string, string> = {
  x: 'X',
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
  facebook: 'Facebook',
  threads: 'Threads',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  google_business: 'Google Business Profile',
}

export function platformName(platform: string): string {
  return PLATFORM_NAMES[platform] ?? platform
}

/** The routine's platforms, in order, without repeats (two LinkedIn accounts are "LinkedIn"). */
export function routinePlatforms(accountIds: string[], platformOf: (id: string) => string | undefined): string[] {
  const out: string[] = []
  for (const id of accountIds) {
    const p = platformOf(id)
    if (p && !out.includes(p)) out.push(p)
  }
  return out
}

/** The whole sentence: "Every Monday at 9:00, Claude schedules up to 2 posts on Instagram and Facebook." */
export function routineSentence(
  r: Pick<PublicRoutine, 'cadence' | 'mode' | 'maxPostsPerRun' | 'trigger' | 'runs' | 'accountIds'>,
  opts: { locale: string; t: Translate; platformOf: (id: string) => string | undefined },
): string {
  const platforms = routinePlatforms(r.accountIds, opts.platformOf).map(platformName)
  return opts.t(`sentence.mode.${r.mode satisfies RoutineMode}`, {
    when: cadencePhrase(r.cadence, opts.locale, opts.t),
    ai: aiName(r, opts.t),
    count: r.maxPostsPerRun,
    // An account the page cannot see (one waiting on a reconnect) still counts.
    platforms:
      joinList(platforms, opts.locale) ||
      (r.accountIds.length > 0 ? opts.t('sentence.accountsCount', { count: r.accountIds.length }) : opts.t('sentence.noAccounts')),
  })
}

export type RunDot = 'ran' | 'missed' | 'pending' | 'none'

const DOT: Record<RoutineRunOutcome, RunDot> = {
  ran: 'ran',
  fired: 'ran',
  firing: 'pending',
  missed: 'missed',
  fire_failed: 'missed',
  no_callback: 'missed',
}

/** The last `n` runs, oldest left, padded with empty dots on the left. Runs arrive newest first. */
export function runDots(runs: Pick<PublicRoutineRun, 'outcome'>[], n = 8): RunDot[] {
  const last = runs.slice(0, n).map((r) => DOT[r.outcome]).reverse()
  return [...Array<RunDot>(Math.max(0, n - last.length)).fill('none'), ...last]
}

/** The latest run, when it is one the user should hear about. */
export function problemRun(r: Pick<PublicRoutine, 'runs' | 'status'>): PublicRoutineRun | null {
  if (r.status !== 'active') return null
  const latest = r.runs[0]
  return latest && DOT[latest.outcome] === 'missed' ? latest : null
}

const KNOWN_REASONS = new Set([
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

/** "Didn't run on Thursday: ChatGPT never started it." */
export function problemText(
  run: PublicRoutineRun,
  r: Pick<PublicRoutine, 'trigger' | 'runs' | 'cadence'>,
  opts: { locale: string; t: Translate },
): string {
  const at = run.dueAt ?? run.startedAt ?? run.firedAt
  const day = at
    ? new Intl.DateTimeFormat(opts.locale, { weekday: 'long', timeZone: r.cadence.timezone }).format(new Date(at))
    : ''
  const reason = problemReason(run, r, opts.t)
  return day ? opts.t('alert.didntRun', { day, reason }) : reason
}

/** Why a run didn't happen, as a sentence: "Claude refused the token: generate a new one…". */
export function problemReason(run: PublicRoutineRun, r: Pick<PublicRoutine, 'trigger' | 'runs'>, t: Translate): string {
  const ai = aiName(r, t)
  if (run.outcome === 'no_callback') return t('alert.noCallback', { ai })
  if (run.outcome === 'missed' && !run.fireError) return t('alert.neverStarted', { ai })
  return t(`runsExtra.reasons.${run.fireError && KNOWN_REASONS.has(run.fireError) ? run.fireError : 'other'}`)
}

/** The `/docs/troubleshooting/autopilot` section for a run that didn't happen (its anchors are the section ids). */
export function problemHelpPath(run: Pick<PublicRoutineRun, 'outcome' | 'fireError'>): string {
  const page = '/docs/troubleshooting/autopilot'
  if (run.outcome === 'no_callback') return `${page}#no-callback`
  if (run.outcome === 'missed' && !run.fireError) return `${page}#never-started`
  const byError: Record<string, string> = {
    token_invalid: 'token',
    routine_paused_or_bad_request: 'claude-paused',
    routine_not_found: 'claude-paused',
    no_access: 'claude-access',
    no_subscriptions: 'chatgpt',
    no_endpoints: 'webhook',
  }
  const section = run.fireError ? byError[run.fireError] : undefined
  return section ? `${page}#${section}` : page
}

/** "Started by Antwork" for a routine Antwork starts; "ChatGPT's own schedule" for the rest. */
export function runsInLabel(r: Pick<PublicRoutine, 'trigger' | 'runs'>, t: Translate): { label: string; antwork: boolean } {
  const kind: RoutineTriggerKind = r.trigger?.kind ?? 'own_scheduler'
  if (kind !== 'own_scheduler') return { label: t('runsIn.antwork'), antwork: true }
  return { label: t('runsIn.own', { ai: aiName(r, t) }), antwork: false }
}

function dayKey(d: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** "Mon, Nov 16 · 9:00", or "today at 17:00" / "tomorrow at 9:00" when `relative`. */
export function nextRunLabel(
  iso: string | null,
  zone: string,
  opts: { locale: string; t: Translate; relative?: boolean; now?: Date },
): string {
  if (!iso) return ''
  const at = new Date(iso)
  const time = new Intl.DateTimeFormat(opts.locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).format(at)
  if (opts.relative) {
    const now = opts.now ?? new Date()
    const today = dayKey(now, zone)
    const tomorrow = dayKey(new Date(now.getTime() + 86_400_000), zone)
    const key = dayKey(at, zone)
    if (key === today) return opts.t('next.today', { time })
    if (key === tomorrow) return opts.t('next.tomorrow', { time })
  }
  const date = new Intl.DateTimeFormat(opts.locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone: zone }).format(at)
  return `${date} · ${time}`
}
