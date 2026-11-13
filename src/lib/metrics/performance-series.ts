/**
 * `get_performance`'s default shape since 2026-11-13 (#2871): the per-day and
 * follower tables as columns, for a chart.
 *
 * The long tables (`format="rows"`) repeat every column name on every row and
 * carry a row for each platform on each day, measured or not: 155k characters
 * for 30 days in a 7-platform workspace, past what Claude Code takes as one tool
 * result. Here each table is one `dates` array and, per platform or account,
 * one array per metric aligned with it. A null is still a day not measured (draw
 * a gap), never a zero; a metric or platform with no measurement in the window
 * is left out instead of sent as a column of nulls.
 */

type Row = Record<string, unknown>
type Cell = number | null

/** The `daily` metric columns, in `ENGAGEMENT_HISTORY_FIELDS` order. */
const DAILY_METRICS = [
  'likes', 'comments', 'shares', 'impressions',
  'reach', 'saves', 'clicks', 'bookmarks', 'linkClicks', 'profileVisits', 'follows', 'watchTimeSeconds',
] as const

const DAY_MS = 86_400_000

/** Past this many days a series is weekly: 90 days of daily points ran past one tool result. */
export const DAILY_POINTS_MAX = 31
export type Interval = 'day' | 'week'
export const intervalFor = (days: number): Interval => (days > DAILY_POINTS_MAX ? 'week' : 'day')

/** The Monday (UTC) of a `YYYY-MM-DD` day's week. */
export function weekOf(date: string): string {
  const t = Date.parse(`${date}T00:00:00Z`)
  const weekday = (new Date(t).getUTCDay() + 6) % 7
  return new Date(t - weekday * DAY_MS).toISOString().slice(0, 10)
}

/** Day-aligned columns folded into weeks by `fold` (each week's measured values, oldest first). */
function toWeeks(dates: string[], columns: Cell[][], fold: (values: number[]) => number): { dates: string[]; columns: Cell[][] } {
  const weeks = [...new Set(dates.map(weekOf))]
  const at = new Map(weeks.map((w, i) => [w, i]))
  return {
    dates: weeks,
    columns: columns.map((values) => {
      const buckets: number[][] = weeks.map(() => [])
      values.forEach((v, i) => {
        if (v !== null) buckets[at.get(weekOf(dates[i]))!].push(v)
      })
      return buckets.map((b) => (b.length ? fold(b) : null))
    }),
  }
}
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const last = (values: number[]) => values[values.length - 1]
const num = (v: unknown): Cell => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const anyMeasured = (values: Cell[]) => values.some((v) => v !== null)

/** Every UTC day from `from` to `to`, inclusive (both `YYYY-MM-DD`). */
function dayKeys(from: string, to: string): string[] {
  const out: string[] = []
  const end = Date.parse(`${to}T00:00:00Z`)
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end && out.length < 400; t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10))
  }
  return out
}

export interface DailySeries {
  /** `day`, or `week` for a window past `DAILY_POINTS_MAX` days. */
  interval: Interval
  /**
   * UTC days, or for weekly series the Monday of each week (the first and last
   * weeks can be partial), oldest first; every array in `series` is aligned with it.
   */
  dates: string[]
  /**
   * Per platform, per metric: the day's (or week's) growth. No `all` series: a total is
   * the platforms added, except `impressions` across different `reachBasis`
   * and `reach`, which never add (the window's sums are `changeTotals`).
   */
  series: Record<string, Record<string, Cell[]>>
  /** What each platform's `impressions` counts; different bases never add. */
  reachBasis: Record<string, string>
  /** Per platform, per date: fields read degraded or still awaiting permission that day. */
  notes?: Record<string, Record<string, { degraded?: string; awaitingPermission?: string }>>
}

/** The long `daily` rows (one per date × platform, plus `all`) as columns. */
export function dailySeries(rows: Row[], interval: Interval = 'day'): DailySeries {
  const dates = [...new Set(rows.map((r) => r.date).filter((d): d is string => typeof d === 'string'))].sort()
  const index = new Map(dates.map((d, i) => [d, i]))
  const byPlatform = new Map<string, Row[]>()
  for (const row of rows) {
    if (typeof row.platform !== 'string' || row.platform === 'all' || !index.has(row.date as string)) continue
    const list = byPlatform.get(row.platform) ?? []
    list.push(row)
    byPlatform.set(row.platform, list)
  }

  const series: DailySeries['series'] = {}
  const reachBasis: Record<string, string> = {}
  const notes: NonNullable<DailySeries['notes']> = {}
  for (const [platform, list] of byPlatform) {
    const columns: Record<string, Cell[]> = {}
    for (const metric of DAILY_METRICS) {
      const values: Cell[] = dates.map(() => null)
      for (const row of list) values[index.get(row.date as string)!] = num(row[metric])
      if (anyMeasured(values)) columns[metric] = values
    }
    if (Object.keys(columns).length) series[platform] = columns
    const basis = list.find((r) => typeof r.reachBasis === 'string' && r.reachBasis)?.reachBasis
    if (typeof basis === 'string') reachBasis[platform] = basis
    for (const row of list) {
      const note: { degraded?: string; awaitingPermission?: string } = {}
      if (typeof row.degraded === 'string' && row.degraded) note.degraded = row.degraded
      if (typeof row.awaitingPermission === 'string' && row.awaitingPermission) note.awaitingPermission = row.awaitingPermission
      if (Object.keys(note).length) (notes[platform] ??= {})[row.date as string] = note
    }
  }
  const extra = { reachBasis, ...(Object.keys(notes).length ? { notes } : {}) }
  if (interval === 'day') return { interval, dates, series, ...extra }
  const weekly: DailySeries['series'] = {}
  let weekDates: string[] = [...new Set(dates.map(weekOf))]
  for (const [platform, columns] of Object.entries(series)) {
    const names = Object.keys(columns)
    const folded = toWeeks(dates, names.map((n) => columns[n]), sum)
    weekDates = folded.dates
    weekly[platform] = Object.fromEntries(names.map((n, i) => [n, folded.columns[i]]))
  }
  return { interval, dates: weekDates, series: weekly, ...extra }
}

export interface FollowerSeries {
  /** As `DailySeries.interval`. */
  interval: Interval
  /** Every UTC day of the window (or the Monday of every week), oldest first, read or not. */
  dates: string[]
  accounts: Array<{
    accountId: string
    account: string
    platform: string
    /** Follower count per day (weekly: the week's last count); null with no reading. */
    followers: Cell[]
    /** Days whose count is an estimate. */
    approximate?: string[]
    /** Why the latest unread day had no count, when the window ends without one. */
    unavailableReason?: string
  }>
}

/** The long follower rows (one per date × account, days without a reading absent) as columns. */
export function followerSeries(rows: Row[], window: { from: string; to: string }, interval: Interval = 'day'): FollowerSeries {
  const dates = dayKeys(window.from, window.to)
  const index = new Map(dates.map((d, i) => [d, i]))
  const accounts = new Map<string, FollowerSeries['accounts'][number] & { lastReason?: string; lastDate?: string }>()
  for (const row of rows) {
    const id = row.accountId
    const i = index.get(row.date as string)
    if (typeof id !== 'string' || i === undefined) continue
    let entry = accounts.get(id)
    if (!entry) {
      entry = {
        accountId: id,
        account: String(row.accountName ?? ''),
        platform: String(row.platform ?? ''),
        followers: dates.map(() => null),
      }
      accounts.set(id, entry)
    }
    const count = num(row.followers)
    entry.followers[i] = count
    if (row.approximate === true) (entry.approximate ??= []).push(row.date as string)
    if (!entry.lastDate || (row.date as string) >= entry.lastDate) {
      entry.lastDate = row.date as string
      entry.lastReason = count === null && typeof row.unavailableReason === 'string' ? row.unavailableReason : undefined
    }
  }
  const list = [...accounts.values()].map(({ lastReason, ...a }) => {
    delete a.lastDate
    return {
      ...a,
      ...(a.approximate ? { approximate: [...a.approximate].sort() } : {}),
      ...(lastReason ? { unavailableReason: lastReason } : {}),
    }
  })
  if (interval === 'day') return { interval, dates, accounts: list }
  const folded = toWeeks(dates, list.map((a) => a.followers), last)
  return { interval, dates: folded.dates, accounts: list.map((a, i) => ({ ...a, followers: folded.columns[i] })) }
}

/** How much of a post's text a series row keeps; get_post has the rest. */
export const SERIES_TEXT_CHARS = 100

/**
 * Post rows without their unmeasured cells (a field missing from a row was not
 * measured, or is empty), and the text cut to `SERIES_TEXT_CHARS` with
 * `textTruncated: true`: thirty 3,000-character LinkedIn posts would fill a
 * tool result by themselves.
 */
export function slimRows(rows: Row[]): Row[] {
  return rows.map((row) => {
    const out = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null && v !== undefined && v !== ''))
    if (typeof out.text === 'string' && out.text.length > SERIES_TEXT_CHARS) {
      out.text = `${out.text.slice(0, SERIES_TEXT_CHARS - 1).trimEnd()}…`
      out.textTruncated = true
    }
    return out
  })
}

/**
 * What the series answer is held under (test/unit/internal-performance-table.test.ts).
 * Claude Code refuses one MCP tool result past 25,000 tokens
 * (`MAX_MCP_OUTPUT_TOKENS`). Measured 2026-11-13: a list of numbers passed at
 * 39,600 characters and was refused at 60,000 (about 2.2 characters a token,
 * the densest JSON gets); the old 155k-character answer was refused. At that
 * worst-case rate 50,000 characters is under 23,000 tokens.
 */
export const TOOL_RESULT_CHAR_BUDGET = 50_000
