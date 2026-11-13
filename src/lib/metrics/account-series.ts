import { getAdminDb } from '@/lib/firebase-admin'
import { CUMULATIVE_METRIC_FIELDS, type CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'
import type { SocialAccount } from '@/types/database'
import { ACCOUNT_SNAPSHOTS } from './follower-snapshots'
import { summariseFollowers, type FollowerAccountSeries, type FollowerSnapshotRow } from './follower-series'
import { loadPlatformDaily, type PlatformDailyResult } from './platform-daily'
import { addDays } from '@/lib/platforms/common/daily'

/**
 * What each connected account EARNED per UTC day, for the current window and
 * the equally long one before it, so every chart on the analytics page can
 * draw this period beside the last.
 *
 * Three sources, read once per (workspace, window) and cached:
 *
 *   post_metric_snapshots     one cumulative reading per (post, platform, day).
 *                             The rise between two readings is what the post
 *                             earned in between: likes, saves, link clicks,
 *                             every counter the platform reports.
 *   account_metric_snapshots  one follower count per account per day. The
 *                             rise between two counts is followers gained.
 *   platform-daily            the platform's own daily account figure where it
 *                             has one (LinkedIn, Facebook, Instagram reach,
 *                             Pinterest). Covers every post the account made,
 *                             Antwork or not, and reaches back before the
 *                             account was connected. It replaces the snapshot
 *                             estimate for that field from the first day it
 *                             answers for, so nothing is counted twice.
 *
 * The rules are the ones the old daily engagement chart established, and
 * they matter more here because every number is now per account:
 *
 *   - A day with no reading is null, not zero. Refresh tiers sample a week-old
 *     post every few days; drawing the gaps as zero invents measurements.
 *   - A multi-day gap is booked on the day it was observed, never amortised.
 *   - A post's publish-day reading (`ageDays === 0`) is diffed against zero:
 *     a post has earned nothing the instant it goes out. Any other first
 *     reading is only a baseline, because the post earned things before it.
 *   - A field the refresh marked degraded or rebased that day has no delta: a
 *     carried-forward value moves by 0 by construction, which is not a reading.
 *   - A field absent from the earlier reading (a counter first collected after
 *     the post was published) has no delta either: its first value is its
 *     lifetime, not one day.
 *   - Counters are cumulative, so a decrease is a failed read, clamped to 0.
 */

export type SeriesField = CumulativeMetricField

/** Index-aligned with `days` / `previousDays`. Null = nothing observed that day. */
export interface SeriesPair {
  current: (number | null)[]
  previous: (number | null)[]
}

export interface AccountSeries {
  accountId: string
  platform: string
  /** Follower summary over the CURRENT window. Null for an account with no follower history at all. */
  followers: FollowerAccountSeries | null
  /** Followers gained per day (net; can be negative). */
  followerGains: SeriesPair
  /** Only the fields with at least one observation in either window. */
  metrics: Partial<Record<SeriesField, SeriesPair>>
  /**
   * The field the platform's own daily figure stands in for, and the first
   * day it answered for. Null when the platform has no daily figure or the
   * read failed, in which case every day is the snapshot estimate.
   */
  exact: { field: SeriesField; fromKey: string } | null
}

export interface WorkspaceSeries {
  days: string[]
  previousDays: string[]
  accounts: AccountSeries[]
  /** Sources that failed to load; the page hides what depended on them. */
  unavailable: Array<'posts' | 'followers' | 'platform'>
}

export interface SnapshotReading {
  postId?: string
  accountId?: string | null
  platform?: string
  date?: string
  ageDays?: number
  isBoundPlatform?: boolean
  degradedFields?: string[] | null
  rebasedFields?: string[] | null
  [field: string]: unknown
}

/** Which field a platform's own daily figure measures. */
export const EXACT_FIELD: Record<string, SeriesField> = {
  linkedin: 'impressions',
  pinterest: 'impressions',
  facebook: 'impressions',
  // Instagram's daily account series is reach; its post-level headline is views.
  instagram: 'reach',
}

/** Widest sampling interval the refresh tiers use, plus room for a late tick. */
export const BASELINE_LOOKBACK_DAYS = 8

/** Every UTC day from `fromKey` to `toKey`, inclusive. Bounded. */
export function dayRange(fromKey: string, toKey: string): string[] {
  const out: string[] = []
  let cursor = fromKey
  while (cursor <= toKey && out.length < 800) {
    out.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return out
}

/** The equally long window that ends the day before `fromKey`. */
export function previousWindow(fromKey: string, toKey: string): { fromKey: string; toKey: string } {
  const length = dayRange(fromKey, toKey).length
  return { fromKey: addDays(fromKey, -length), toKey: addDays(fromKey, -1) }
}

type DayTotals = Map<string, number>

/**
 * Per account, per field, what was earned on each day on or after `fromKey`.
 * Pure: the rules in the module comment live here and are tested here.
 */
export function accumulateDeltas(
  readings: SnapshotReading[],
  fromKey: string,
): Map<string, Map<SeriesField, DayTotals>> {
  const bySeries = new Map<string, SnapshotReading[]>()
  for (const reading of readings) {
    if (!reading.postId || !reading.platform || !reading.date || !reading.accountId) continue
    // A row for a platform the post no longer publishes to is frozen history.
    if (reading.isBoundPlatform === false) continue
    const key = `${reading.postId}::${reading.platform}`
    const list = bySeries.get(key)
    if (list) list.push(reading)
    else bySeries.set(key, [reading])
  }

  const out = new Map<string, Map<SeriesField, DayTotals>>()
  const book = (accountId: string, field: SeriesField, date: string, value: number) => {
    const fields = out.get(accountId) ?? new Map<SeriesField, DayTotals>()
    const days = fields.get(field) ?? new Map<string, number>()
    days.set(date, (days.get(date) ?? 0) + value)
    fields.set(field, days)
    out.set(accountId, fields)
  }

  for (const list of bySeries.values()) {
    list.sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0))
    const startsAtPublish = list[0]?.ageDays === 0

    for (let i = startsAtPublish ? 0 : 1; i < list.length; i++) {
      const today = list[i]
      if (today.date! < fromKey) continue
      const zero = i === 0
      const before = zero ? null : list[i - 1]
      const skipped = new Set([...(today.degradedFields ?? []), ...(today.rebasedFields ?? [])])

      for (const field of CUMULATIVE_METRIC_FIELDS) {
        if (skipped.has(field)) continue
        const now = today[field]
        if (typeof now !== 'number') continue
        const then = zero ? 0 : before![field]
        if (typeof then !== 'number') continue
        book(today.accountId!, field, today.date!, Math.max(0, now - then))
      }
    }
  }
  return out
}

/**
 * Followers gained per day, from one account's daily counts (any order).
 * The difference between two measured counts is booked on the later day; a
 * gap of several days is booked whole on the day it was observed.
 */
export function followerGains(rows: FollowerSnapshotRow[], fromKey: string): DayTotals {
  const points = rows
    .filter((r) => r.state === 'measured' && typeof r.followers === 'number')
    .sort((a, b) => a.date.localeCompare(b.date))
  const out: DayTotals = new Map()
  for (let i = 1; i < points.length; i++) {
    if (points[i].date < fromKey) continue
    out.set(points[i].date, (points[i].followers as number) - (points[i - 1].followers as number))
  }
  return out
}

/** A day map as an array aligned with `days`; null where nothing was observed. */
function align(days: string[], values: DayTotals | undefined): (number | null)[] {
  return days.map((d) => (values && values.has(d) ? (values.get(d) as number) : null))
}

const anyValue = (values: (number | null)[]) => values.some((v) => v !== null)

/**
 * Assemble every account's series. Pure; the loader below only reads.
 */
export function assembleSeries(input: {
  window: { fromKey: string; toKey: string }
  accounts: Array<Pick<SocialAccount, 'id' | 'platform' | 'accountName' | 'accountHandle' | 'accountType'> & { isActive?: boolean }>
  deltas: Map<string, Map<SeriesField, DayTotals>>
  followerRows: Map<string, FollowerSnapshotRow[]>
  platformDaily: PlatformDailyResult['series']
  exactFrom: Map<string, string>
}): Omit<WorkspaceSeries, 'unavailable'> {
  const days = dayRange(input.window.fromKey, input.window.toKey)
  const prev = previousWindow(input.window.fromKey, input.window.toKey)
  const previousDays = dayRange(prev.fromKey, prev.toKey)

  const accounts: AccountSeries[] = []
  for (const account of input.accounts) {
    const fields = input.deltas.get(account.id)
    const followerRows = input.followerRows.get(account.id) ?? []
    // Accounts with nothing to say and no longer connected are not drawn.
    if (!fields && followerRows.length === 0 && account.isActive === false) continue

    const metrics: AccountSeries['metrics'] = {}
    for (const field of CUMULATIVE_METRIC_FIELDS) {
      const values = fields?.get(field)
      const pair = { current: align(days, values), previous: align(previousDays, values) }
      if (anyValue(pair.current) || anyValue(pair.previous)) metrics[field] = pair
    }

    // The platform's own figure replaces the estimate from the first day it
    // answers for. Before that day the estimate stands.
    let exact: AccountSeries['exact'] = null
    const daily = input.platformDaily.find((d) => d.accountId === account.id)
    const exactField = EXACT_FIELD[account.platform]
    const exactFromKey = input.exactFrom.get(account.id)
    if (daily && exactField && exactFromKey) {
      exact = { field: exactField, fromKey: exactFromKey }
      const estimate = metrics[exactField] ?? {
        current: days.map(() => null),
        previous: previousDays.map(() => null),
      }
      const pick = (list: string[], est: (number | null)[]) =>
        list.map((d, i) => (d >= exactFromKey ? (daily.series.get(d) ?? null) : est[i]))
      const merged = { current: pick(days, estimate.current), previous: pick(previousDays, estimate.previous) }
      if (anyValue(merged.current) || anyValue(merged.previous)) metrics[exactField] = merged
    }

    const gains = followerGains(followerRows, prev.fromKey)
    accounts.push({
      accountId: account.id,
      platform: account.platform,
      followers:
        account.isActive === false
          ? null
          : summariseFollowers(account, followerRows, { fromKey: input.window.fromKey, toKey: input.window.toKey }),
      followerGains: { current: align(days, gains), previous: align(previousDays, gains) },
      metrics,
      exact,
    })
  }

  return { days, previousDays, accounts }
}

/**
 * Cached per (workspace, window) for an hour in this instance's memory. A
 * snapshot is written at most a few times a day, and an uncached load reads
 * every snapshot in two windows plus a week, so a reload or a tab switch must
 * not pay for it again.
 */
const CACHE_TTL_MS = 60 * 60 * 1000
const CACHE_MAX = 200
const cache = new Map<string, { at: number; value: WorkspaceSeries }>()

export async function loadWorkspaceSeries(
  workspaceId: string,
  window: { fromKey: string; toKey: string },
): Promise<WorkspaceSeries> {
  const key = `${workspaceId}:${window.fromKey}:${window.toKey}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value

  const db = getAdminDb()
  const prev = previousWindow(window.fromKey, window.toKey)
  const unavailable: WorkspaceSeries['unavailable'] = []

  const accountsSnap = await db.collection('social_accounts').where('workspaceId', '==', workspaceId).get()
  const accounts = accountsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as SocialAccount)

  // The same (workspaceId, date) query shape the old engagement chart used,
  // so it is served by the index that already exists.
  let deltas = new Map<string, Map<SeriesField, DayTotals>>()
  try {
    const snap = await db
      .collection('post_metric_snapshots')
      .where('workspaceId', '==', workspaceId)
      .where('date', '>=', addDays(prev.fromKey, -BASELINE_LOOKBACK_DAYS))
      .where('date', '<=', window.toKey)
      .orderBy('date', 'asc')
      .get()
    deltas = accumulateDeltas(
      snap.docs.map((d) => d.data() as SnapshotReading),
      prev.fromKey,
    )
  } catch (error) {
    // error-reporting: log-only — the post-metric charts hide; the follower
    // and post-table sections still render from their own reads
    console.warn('[analytics] post metric series unavailable:', error)
    unavailable.push('posts')
  }

  const followerRows = new Map<string, FollowerSnapshotRow[]>()
  try {
    const snap = await db
      .collection(ACCOUNT_SNAPSHOTS)
      .where('workspaceId', '==', workspaceId)
      .where('date', '>=', addDays(prev.fromKey, -BASELINE_LOOKBACK_DAYS))
      .where('date', '<=', window.toKey)
      .get()
    for (const doc of snap.docs) {
      const row = doc.data() as FollowerSnapshotRow
      if (!row.accountId) continue
      const list = followerRows.get(row.accountId) ?? []
      list.push(row)
      followerRows.set(row.accountId, list)
    }
  } catch (error) {
    // error-reporting: log-only — the audience panels hide; the rest renders
    console.warn('[analytics] follower series unavailable:', error)
    unavailable.push('followers')
  }

  let platformDaily: PlatformDailyResult = { series: [], exactFrom: new Map(), exactEngagementFrom: new Map() }
  try {
    platformDaily = await loadPlatformDaily(workspaceId, { fromKey: prev.fromKey, toKey: window.toKey })
  } catch (error) {
    // error-reporting: log-only — every account falls back to the snapshot
    // estimate, which is what it showed before this source existed
    console.warn('[analytics] platform daily figures unavailable:', error)
    unavailable.push('platform')
  }

  const value: WorkspaceSeries = {
    ...assembleSeries({
      window,
      accounts,
      deltas,
      followerRows,
      platformDaily: platformDaily.series,
      exactFrom: platformDaily.exactFrom,
    }),
    unavailable,
  }

  // A failed source is not cached: the next load should try it again.
  if (unavailable.length === 0) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string)
    cache.set(key, { at: Date.now(), value })
  }
  return value
}
