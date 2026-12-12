import { getAdminDb } from '@/lib/firebase-admin'
import { UNMEASURED_RETRY_PLATFORMS } from '@/lib/metrics/refresh-cadence'

/**
 * Engagement per day, as the `{schema, rows, rowCount}` tables MCP
 * `get_performance` returns as `daily` and `followers` (and per post with
 * `post_id`; `get_engagement_history` until 2026-10-30). One engine for both doors:
 * `GET /api/v1/analytics/daily` and,,
 * the agent's tool through `/api/internal/workspace/[workspaceId]/engagement-history`.
 *
 * A port of the agent's Python (`get_workspace_daily_metrics` and
 * `get_workspace_follower_history` in `app/firestore/`, `get_post_metrics_history`
 * in `app/firestore/posts.py`, and the row assembly in `server.py`), line for
 * line, so flipping the switch changes no tool result:
 * `test/fixtures/engagement-history-contract.json` holds what the Python
 * answers, and both test suites hold their side to it.
 *
 * Three sources:
 *   workspaces/{id}/daily_metrics   the daily-rollup cron's per-day sums;
 *   account_metric_snapshots        one follower count per account per day;
 *   post_metric_snapshots           one cumulative reading per (post, platform, day).
 *
 * The rule everywhere: a null is a day not measured or a field the platform
 * does not report (draw a gap), a 0 is a measured zero.
 *
 * Not the analytics page's `loadWorkspaceSeries`, which answers a different
 * question (per account, this window beside the last, platform figures
 * merged in) for a chart, not a table.
 */

type Doc = Record<string, unknown>
type Metrics = Record<string, number>
type Cell = number | null
type Row = Record<string, unknown>

/** BigQuery-style column types, as the MCP tools have always declared them. */
export type ColumnType = 'STRING' | 'INTEGER' | 'FLOAT' | 'TIMESTAMP' | 'DATE' | 'BOOL'

const CORE_FIELDS = ['likes', 'comments', 'shares', 'impressions'] as const
/** Python's `_OPTIONAL_METRIC_FIELDS` (`app/firestore/posts.py`). */
const OPTIONAL_FIELDS = ['saves', 'clicks', 'reach', 'bookmarks', 'linkClicks', 'profileVisits', 'follows', 'watchTimeSeconds'] as const
const METRIC_KEYS: readonly string[] = [...CORE_FIELDS, ...OPTIONAL_FIELDS]
/** Python's `_EXTRA_METRIC_COLUMNS` (`server.py`): the columns after the core four. */
const EXTRA_COLUMNS = ['reach', 'saves', 'clicks', 'bookmarks', 'linkClicks', 'profileVisits', 'follows', 'watchTimeSeconds'] as const
/** Reach never adds across platforms; the rest do. */
const ADDITIVE_EXTRA_COLUMNS = EXTRA_COLUMNS.filter((f) => f !== 'reach')

const cap = (f: string) => `${f[0].toUpperCase()}${f.slice(1)}`

export const ENGAGEMENT_HISTORY_FIELDS: ReadonlyArray<[string, ColumnType]> = [
  ['date', 'DATE'],
  ['platform', 'STRING'],
  ['likes', 'INTEGER'],
  ['comments', 'INTEGER'],
  ['shares', 'INTEGER'],
  ['impressions', 'INTEGER'],
  ['reachBasis', 'STRING'],
  ...EXTRA_COLUMNS.map((f): [string, ColumnType] => [f, 'INTEGER']),
  ['degraded', 'STRING'],
  ['awaitingPermission', 'STRING'],
]

export const FOLLOWER_HISTORY_FIELDS: ReadonlyArray<[string, ColumnType]> = [
  ['date', 'DATE'],
  ['accountId', 'STRING'],
  ['accountName', 'STRING'],
  ['platform', 'STRING'],
  ['followers', 'INTEGER'],
  ['dailyChange', 'INTEGER'],
  ['approximate', 'BOOL'],
  ['unavailableReason', 'STRING'],
]

export const POST_HISTORY_FIELDS: ReadonlyArray<[string, ColumnType]> = [
  ['date', 'DATE'],
  ['platform', 'STRING'],
  ...CORE_FIELDS.map((f): [string, ColumnType] => [`cumulative${cap(f)}`, 'INTEGER']),
  ...CORE_FIELDS.map((f): [string, ColumnType] => [`daily${cap(f)}`, 'INTEGER']),
  ...EXTRA_COLUMNS.map((f): [string, ColumnType] => [`cumulative${cap(f)}`, 'INTEGER']),
  ...EXTRA_COLUMNS.map((f): [string, ColumnType] => [`daily${cap(f)}`, 'INTEGER']),
  ['spanDays', 'INTEGER'],
  ['unreadableFields', 'STRING'],
  ['awaitingPermission', 'STRING'],
]

export interface Table {
  schema: { fields: Array<{ name: string; type: ColumnType; mode: 'NULLABLE' }> }
  rows: Row[]
  rowCount: number
}

/** Python's `_to_tabular`: every column NULLABLE, every row carries every column. */
export function toTabular(fields: ReadonlyArray<[string, ColumnType]>, rows: Row[]): Table {
  return {
    schema: { fields: fields.map(([name, type]) => ({ name, type, mode: 'NULLABLE' })) },
    rows: rows.map((row) => Object.fromEntries(fields.map(([name]) => [name, row[name] ?? null]))),
    rowCount: rows.length,
  }
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A measured value, or null. Never a substituted zero (Python's `_metric_or_none`). */
function metricOrNone(src: Doc | null | undefined, field: string): Cell {
  if (!src || Object.keys(src).length === 0) return null
  const value = src[field]
  return isNumber(value) ? value : null
}

const DAY_MS = 86_400_000
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const utcMidnight = (ms: number) => Math.floor(ms / DAY_MS) * DAY_MS
/** Python sorts by code point; so does `<` on these ASCII keys. */
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** `days` the way the Python reads it: `max(1, min(int(days or 30), 365))`. */
export function clampHistoryDays(days: number | null | undefined): number {
  return Math.max(1, Math.min(Math.trunc(days || 30), 365))
}

// ── Workspace daily rollups ────────────────────────────────────────────────

interface DaySeries {
  date: string
  platforms: Record<string, Doc | null>
  totals: Doc | null
  mixedBases: boolean
  degraded: Record<string, unknown>
  rebased: Record<string, unknown>
}

interface WorkspaceDaily {
  days: number
  startDate: string
  endDate: string
  platforms: string[]
  series: DaySeries[]
  platformTotals: Record<string, Metrics>
  rangeTotals: Record<string, number | null>
  basisByPlatform: Record<string, string>
}

function addInto(target: Metrics, src: Doc | null | undefined): void {
  if (!src || Object.keys(src).length === 0) return
  for (const f of CORE_FIELDS) target[f] = (target[f] ?? 0) + ((src[f] as number) || 0)
  for (const f of OPTIONAL_FIELDS) {
    if (src[f] !== undefined && src[f] !== null) target[f] = (target[f] ?? 0) + ((src[f] as number) || 0)
  }
}

const emptyMetrics = (): Metrics => ({ likes: 0, comments: 0, shares: 0, impressions: 0 })

/** `get_workspace_daily_metrics` (`app/firestore/workspace.py`). */
async function loadWorkspaceDaily(workspaceId: string, days: number, now: number): Promise<WorkspaceDaily> {
  const today = utcMidnight(now)
  const start = today - (days - 1) * DAY_MS
  const startKey = dayKey(start)
  const endKey = dayKey(today)

  const snap = await getAdminDb()
    .collection('workspaces')
    .doc(workspaceId)
    .collection('daily_metrics')
    .where('date', '>=', startKey)
    .where('date', '<=', endKey)
    .get()

  const byDate = new Map<string, Doc>()
  for (const doc of snap.docs) {
    const data = (doc.data() ?? {}) as Doc
    // Synthetic rollups from scripts/seed_daily_metrics.py: not measurements.
    if (data.seededAt !== undefined && data.seededAt !== null) continue
    byDate.set((data.date as string) || doc.id, data)
  }

  // The rollup computes yesterday; the series stops where the data stops
  // rather than drawing a zero for today.
  const lastComplete = [...byDate.keys()].sort(byCodePoint).at(-1) ?? null
  const platforms = [...new Set([...byDate.values()].flatMap((d) => Object.keys((d.platforms as Doc) || {})))].sort(byCodePoint)

  const series: DaySeries[] = []
  const platformTotals: Record<string, Metrics> = {}
  const rangeTotals = emptyMetrics()
  const basisByPlatform: Record<string, string> = {}
  let anyMixed = false

  const endCursor = lastComplete ? Date.parse(`${lastComplete}T00:00:00Z`) : today
  for (let cursor = start; cursor <= endCursor; cursor += DAY_MS) {
    const key = dayKey(cursor)
    const day = byDate.get(key) ?? {}
    const dayPlatforms = (day.platforms as Record<string, Doc>) || {}
    const bucket: Record<string, Doc | null> = {}
    for (const p of platforms) {
      const m = dayPlatforms[p] ?? null
      bucket[p] = m
      platformTotals[p] ??= emptyMetrics()
      addInto(platformTotals[p], m)
    }
    for (const [p, b] of Object.entries((day.basis as Doc) || {})) {
      if (typeof b === 'string' && b) basisByPlatform[p] = b
    }
    const totals = (day.totals as Doc | undefined) ?? null
    if (day.mixedBases) anyMixed = true
    addInto(rangeTotals, totals)
    series.push({
      date: key,
      platforms: bucket,
      totals,
      mixedBases: Boolean(day.mixedBases),
      degraded: (day.degraded as Record<string, unknown>) || {},
      rebased: (day.rebased as Record<string, unknown>) || {},
    })
  }

  return {
    days,
    startDate: startKey,
    endDate: endKey,
    platforms,
    series,
    platformTotals,
    // One mixed-basis day leaves no meaningful impressions total for the range.
    rangeTotals: anyMixed ? { ...rangeTotals, impressions: null } : rangeTotals,
    basisByPlatform,
  }
}

// ── Followers ──────────────────────────────────────────────────────────────

const measured = (doc: Doc) => doc.state === 'measured' && Number.isInteger(doc.followers)

/** `follower_history_rows` (`app/firestore/account_metrics.py`). */
function followerHistoryRows(docs: Doc[], accounts: Map<string, Doc>): Row[] {
  const rows: Row[] = []
  const previous = new Map<string, number>()
  const sorted = [...docs].sort(
    (a, b) =>
      byCodePoint(String(a.date || ''), String(b.date || '')) || byCodePoint(String(a.accountId || ''), String(b.accountId || '')),
  )
  for (const doc of sorted) {
    const accountId = doc.accountId as string | undefined
    const account = accounts.get(accountId || '')
    if (!account || !accountId) continue
    const count = measured(doc) ? (doc.followers as number) : null
    const prior = count !== null ? previous.get(accountId) : undefined
    rows.push({
      date: doc.date ?? null,
      accountId,
      accountName: account.accountName || account.accountHandle || '',
      platform: doc.platform || account.platform || '',
      followers: count,
      dailyChange: count !== null && prior !== undefined ? count - prior : null,
      approximate: doc.approximate ? true : null,
      unavailableReason: count !== null ? null : (doc.reason || doc.state || null),
    })
    if (count !== null) previous.set(accountId, count)
  }
  return rows
}

/** Daily follower rows for the workspace's active accounts; an empty table when unreadable. */
async function followerHistoryTable(workspaceId: string, days: number, now: number): Promise<Table> {
  let rows: Row[] = []
  try {
    const db = getAdminDb()
    const accountsSnap = await db.collection('social_accounts').where('workspaceId', '==', workspaceId).where('isActive', '==', true).get()
    const accounts = new Map(accountsSnap.docs.map((d) => [d.id, (d.data() ?? {}) as Doc]))
    const today = utcMidnight(now)
    const snap = await db
      .collection('account_metric_snapshots')
      .where('workspaceId', '==', workspaceId)
      .where('date', '>=', dayKey(today - (days - 1) * DAY_MS))
      .where('date', '<=', dayKey(today))
      .get()
    rows = followerHistoryRows(snap.docs.map((d) => (d.data() ?? {}) as Doc), accounts)
  } catch (error) {
    // error-reporting: log-only — a second table beside the engagement rows;
    // an empty one is returned and the engagement answer stands
    console.warn('[engagement-history] follower history unavailable:', error)
  }
  return toTabular(FOLLOWER_HISTORY_FIELDS, rows)
}

/**
 * The follower table alone, as `workspaceEngagementHistory` returns it under
 * `followers`: for a caller that needs no per-day engagement rows
 * (`get_performance(format="table")`).
 */
export async function workspaceFollowerHistory(
  workspaceId: string,
  options: { days?: number | null; now?: number } = {},
): Promise<Table> {
  return followerHistoryTable(workspaceId, clampHistoryDays(options.days ?? 30), options.now ?? Date.now())
}

// ── The workspace table ────────────────────────────────────────────────────

export interface WorkspaceHistory extends Table {
  workspaceId: string
  days: number
  startDate: string
  endDate: string
  platforms: string[]
  platformTotals: Record<string, Metrics>
  rangeTotals: Record<string, number | null>
  followers: Table
  message?: string
}

export const NO_DAILY_DATA_MESSAGE =
  'No daily engagement data available yet for this workspace. ' +
  'The daily rollup runs once per day — historical data accumulates from when ' +
  'your posts started being tracked. Use get_performance for lifetime totals.'

/**
 * One row per (date, platform), plus an `all` row per date; and a `followers`
 * table, one row per (date, account).
 */
export async function workspaceEngagementHistory(
  workspaceId: string,
  options: { days?: number | null; now?: number } = {},
): Promise<WorkspaceHistory> {
  const now = options.now ?? Date.now()
  const days = clampHistoryDays(options.days ?? 30)
  // Independent reads: together, not one after the other.
  const [data, followers] = await Promise.all([
    loadWorkspaceDaily(workspaceId, days, now),
    followerHistoryTable(workspaceId, days, now),
  ])
  const head = {
    workspaceId,
    days: data.days,
    startDate: data.startDate,
    endDate: data.endDate,
    platforms: data.platforms,
    platformTotals: data.platformTotals,
    rangeTotals: data.rangeTotals,
  }

  if (data.series.length === 0 || data.platforms.length === 0) {
    return { ...toTabular(ENGAGEMENT_HISTORY_FIELDS, []), ...head, message: NO_DAILY_DATA_MESSAGE, followers }
  }

  const bases = [...new Set(Object.values(data.basisByPlatform))]
  const rows: Row[] = []
  for (const day of data.series) {
    const platformRows: Row[] = []
    const degradedMap = day.degraded
    const rebasedMap = day.rebased
    for (const platform of data.platforms) {
      const m = day.platforms[platform]
      const degraded = strings(degradedMap[platform])
      // A degraded 0 on a platform whose gap is a pending permission is shown
      // as null with the reason, not as a day nobody saw.
      const withheld = UNMEASURED_RETRY_PLATFORMS.includes(platform)
        ? degraded
            .filter((f) => (CORE_FIELDS as readonly string[]).includes(f) || (EXTRA_COLUMNS as readonly string[]).includes(f))
            .filter((f) => (metricOrNone(m, f) ?? 0) === 0)
            .sort(byCodePoint)
        : []
      const artefacts = [...new Set([...degraded, ...strings(rebasedMap[platform])])]
        .sort(byCodePoint)
        .filter((f) => !withheld.includes(f))
      const cell = (f: string) => (withheld.includes(f) ? null : metricOrNone(m, f))
      platformRows.push({
        date: day.date,
        platform,
        likes: cell('likes'),
        comments: cell('comments'),
        shares: cell('shares'),
        impressions: cell('impressions'),
        reachBasis: data.basisByPlatform[platform] ?? null,
        ...Object.fromEntries(EXTRA_COLUMNS.map((f) => [f, cell(f)])),
        degraded: artefacts.length ? artefacts.join(', ') : null,
        awaitingPermission: withheld.length ? withheld.join(', ') : null,
      })
    }
    rows.push(...platformRows)
    // The extra counters are not in the rollup's `totals`: the day's figure is
    // the sum of the platform rows, for the fields that add.
    const extraTotals: Record<string, Cell> = {}
    for (const f of ADDITIVE_EXTRA_COLUMNS) {
      const values = platformRows.map((r) => r[f]).filter(isNumber)
      extraTotals[f] = values.length ? values.reduce((a, b) => a + b, 0) : null
    }
    rows.push({
      date: day.date,
      platform: 'all',
      ...extraTotals,
      reach: null,
      likes: metricOrNone(day.totals, 'likes'),
      comments: metricOrNone(day.totals, 'comments'),
      shares: metricOrNone(day.totals, 'shares'),
      // Null on a day spanning more than one reach basis: they do not add.
      impressions: metricOrNone(day.totals, 'impressions'),
      reachBasis: day.mixedBases ? null : bases.length === 1 ? bases[0] : null,
      degraded: null,
      awaitingPermission: null,
    })
  }

  return { ...toTabular(ENGAGEMENT_HISTORY_FIELDS, rows), ...head, followers }
}

// ── One post ───────────────────────────────────────────────────────────────

interface PostHistoryDay {
  date: string
  cumulative: Record<string, Record<string, Cell>>
  deltas: Record<string, Record<string, Cell>>
  spanDays?: Record<string, number>
  unreadableFields?: Record<string, string[]>
  awaitingPermissionFields?: Record<string, string[]>
}

/** `never_measured_fields` (`app/firestore/posts.py`): fields the platform has never released. */
function neverMeasuredFields(platform: string, metrics: Doc, degradedFields: string[]): string[] {
  if (!UNMEASURED_RETRY_PLATFORMS.includes(platform)) return []
  return degradedFields.filter((f) => {
    const value = metrics[f]
    return value === undefined || value === null || (isNumber(value) && value === 0)
  })
}

/** `get_post_metrics_history` (`app/firestore/posts.py`), from the post's whole history. */
async function loadPostHistory(postId: string, days: number | null, now: number): Promise<PostHistoryDay[]> {
  const snap = await getAdminDb().collection('post_metric_snapshots').where('postId', '==', postId).orderBy('date').get()
  // The whole history, not the window: the row before the window is what its
  // first day diffs against.
  const cutoff = days === null ? null : dayKey(utcMidnight(now) - (Math.max(1, Math.trunc(days)) - 1) * DAY_MS)

  type Meta = { ageDays: unknown; rebased: string[]; degraded: string[] }
  const byDate = new Map<string, { date: string; platforms: Map<string, Metrics>; meta: Map<string, Meta> }>()
  for (const doc of snap.docs) {
    const d = (doc.data() ?? {}) as Doc
    const date = d.date as string | undefined
    const platform = d.platform as string | undefined
    if (!date || !platform) continue
    // Backfilled readings for a platform the post no longer publishes to.
    if (d.isBoundPlatform === false) continue
    const entry = byDate.get(date) ?? { date, platforms: new Map(), meta: new Map() }
    byDate.set(date, entry)
    entry.platforms.set(platform, Object.fromEntries(METRIC_KEYS.filter((k) => isNumber(d[k])).map((k) => [k, d[k] as number])))
    entry.meta.set(platform, { ageDays: d.ageDays, rebased: strings(d.rebasedFields), degraded: strings(d.degradedFields) })
  }

  const diff = (today: Metrics, yesterday: Metrics | null, meta: Meta): Record<string, Cell> => {
    const out: Record<string, Cell> = {}
    for (const k of METRIC_KEYS) {
      const t = today[k]
      if (t === undefined) continue
      if (meta.rebased.includes(k)) out[k] = null
      // A first reading counts only for a post under 2 days old; an older
      // post's first reading is its lifetime, not a day.
      else if (yesterday === null) out[k] = isNumber(meta.ageDays) && meta.ageDays < 2 ? t : null
      else if ((OPTIONAL_FIELDS as readonly string[]).includes(k) && (yesterday[k] === undefined || yesterday[k] === null)) out[k] = null
      else out[k] = Math.max(0, t - (yesterday[k] || 0))
    }
    return out
  }

  const rows: PostHistoryDay[] = []
  const prevByPlatform = new Map<string, [string, Metrics]>()
  for (const key of [...byDate.keys()].sort(byCodePoint)) {
    const row = byDate.get(key)!
    const deltas: Record<string, Record<string, Cell>> = {}
    const span: Record<string, number> = {}
    const unreadable: Record<string, string[]> = {}
    const shown: Record<string, Record<string, Cell>> = {}
    const withheldBy: Record<string, string[]> = {}
    for (const [platform, today] of row.platforms) {
      const meta = row.meta.get(platform) ?? { ageDays: undefined, rebased: [], degraded: [] }
      const prev = prevByPlatform.get(platform)
      deltas[platform] = diff(today, prev ? prev[1] : null, meta)
      if (prev) {
        const gap = Math.round((Date.parse(`${row.date}T00:00:00Z`) - Date.parse(`${prev[0]}T00:00:00Z`)) / DAY_MS)
        if (Number.isFinite(gap) && gap > 1) span[platform] = gap
      }
      const withheld = neverMeasuredFields(platform, today, meta.degraded)
      const carried = meta.degraded.filter((f) => !withheld.includes(f))
      if (carried.length) unreadable[platform] = carried
      shown[platform] = { ...today }
      if (withheld.length) {
        withheldBy[platform] = withheld
        for (const f of withheld) {
          shown[platform][f] = null
          deltas[platform][f] = null
        }
      }
      prevByPlatform.set(platform, [row.date, today])
    }
    if (cutoff !== null && row.date < cutoff) continue
    rows.push({
      date: row.date,
      cumulative: shown,
      deltas,
      ...(Object.keys(span).length ? { spanDays: span } : {}),
      ...(Object.keys(unreadable).length ? { unreadableFields: unreadable } : {}),
      ...(Object.keys(withheldBy).length ? { awaitingPermissionFields: withheldBy } : {}),
    })
  }
  return rows
}

export interface PostHistory extends Table {
  postId: string
  workspaceId: string
  days: number | null
  message?: string
}

export const NO_POST_HISTORY_MESSAGE =
  'No daily metrics history available yet for this post. ' +
  'Snapshots accumulate from when the cron starts tracking the post — ' +
  'use get_post for the latest lifetime metrics in the meantime.'

/**
 * One post's per-day metrics: cumulative* and daily* columns per platform,
 * `spanDays` (a daily value can cover several days) and `unreadableFields`.
 * Without `days`, its whole history. Null when the post is not in this
 * workspace (or deleted).
 */
export async function postEngagementHistory(
  workspaceId: string,
  postId: string,
  options: { days?: number | null; now?: number } = {},
): Promise<PostHistory | null> {
  const now = options.now ?? Date.now()
  const days = options.days ?? null
  const post = await getAdminDb().collection('posts').doc(postId).get()
  const data = post.exists ? ((post.data() ?? {}) as Doc) : null
  if (!data || data.deletedAt || data.workspaceId !== workspaceId) return null

  const history = await loadPostHistory(postId, days, now)
  if (history.length === 0) {
    return { ...toTabular(POST_HISTORY_FIELDS, []), postId, workspaceId, days, message: NO_POST_HISTORY_MESSAGE }
  }

  const rows: Row[] = []
  for (const day of history) {
    const names = [...new Set([...Object.keys(day.cumulative), ...Object.keys(day.deltas)])].sort(byCodePoint)
    for (const platform of names) {
      const c = day.cumulative[platform] ?? {}
      const d = day.deltas[platform] ?? {}
      rows.push({
        date: day.date,
        platform,
        ...Object.fromEntries(CORE_FIELDS.map((f) => [`cumulative${cap(f)}`, metricOrNone(c, f)])),
        ...Object.fromEntries(CORE_FIELDS.map((f) => [`daily${cap(f)}`, metricOrNone(d, f)])),
        ...Object.fromEntries(EXTRA_COLUMNS.map((f) => [`cumulative${cap(f)}`, metricOrNone(c, f)])),
        ...Object.fromEntries(EXTRA_COLUMNS.map((f) => [`daily${cap(f)}`, metricOrNone(d, f)])),
        spanDays: day.spanDays?.[platform] ?? 1,
        unreadableFields: (day.unreadableFields?.[platform] ?? []).join(',') || null,
        awaitingPermission: (day.awaitingPermissionFields?.[platform] ?? []).join(',') || null,
      })
    }
  }
  return { ...toTabular(POST_HISTORY_FIELDS, rows), postId, workspaceId, days }
}
