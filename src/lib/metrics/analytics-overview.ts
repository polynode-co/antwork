import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'
import type { AccountSeries, SeriesField, SeriesPair, WorkspaceSeries } from './account-series'
import type { FollowerAccountSeries } from './follower-series'
import type { PerformanceAccount, PerformanceRow } from './performance'
import type { PostFormat } from './post-format'
import { capabilityFor, reachBasisFor } from './capabilities'
import { addSeries, percentChange, sparkBuckets, sumSeries } from './analytics-buckets'
import { isDerivedMetric, isRateMetric, keyMetricFor, metricScorer, MIN_RANKED, type KeyMetric } from './key-metric'
import type { ReachBasis } from './metric-model'
import type { Insight } from './analytics-insights'
import { rowsInSlot } from './analytics-summary'

/**
 * The analytics page's view model, computed from the two reads it makes: the
 * post rows (`/analytics/performance`) and the per-account daily series
 * (`/analytics/series`). Pure, so every sentence and badge the page shows can
 * be tested against the numbers it came from.
 *
 * Nothing here invents a number. A total over nothing measured is null and
 * renders as a dash; a comparison needs a floor of posts on both sides.
 */

/* -------------------------------------------------------------------------- */
/* Reach family                                                                */
/* -------------------------------------------------------------------------- */

/** What the platform's own daily figure counts, where it stands in for a field. */
const EXACT_BASIS: Record<string, ReachBasis> = {
  linkedin: 'impressions',
  pinterest: 'impressions',
  facebook: 'views',
  instagram: 'reach',
}

/**
 * The reach-family field an account's series is read from, and what it
 * counts. The platform's own daily figure first (it covers every post), then
 * the post-level headline (`impressions`, which is views on some networks),
 * then distinct reach.
 */
export function reachFieldFor(account: AccountSeries): { field: SeriesField; basis: ReachBasis } | null {
  const order: SeriesField[] = account.exact ? [account.exact.field, 'impressions', 'reach'] : ['impressions', 'reach']
  for (const field of order) {
    if (!account.metrics[field]) continue
    return { field, basis: fieldBasis(account.platform, field, account.exact) ?? 'impressions' }
  }
  return null
}

/**
 * What a reach-family field counts on this account. The platform's own daily
 * figure, where it stands in for the field, counts what that figure counts.
 */
export function fieldBasis(
  platform: string,
  field: CumulativeMetricField,
  exact: AccountSeries['exact'] | undefined,
): ReachBasis | undefined {
  if (field !== 'impressions' && field !== 'reach') return undefined
  if (exact?.field === field) return EXACT_BASIS[platform]
  // A platform whose posts cannot report impressions still has the field when
  // its own daily figure fills it: a Facebook Page's `page_media_view`. Then it
  // counts what that figure counts. Falling through to `reachBasisFor` called
  // it reach, and the account showed two "Reach" columns (2026-10-23).
  if (field === 'impressions' && EXACT_BASIS[platform] && !capabilityFor(platform, 'impressions')?.supported) {
    return EXACT_BASIS[platform]
  }
  return field === 'reach' ? 'reach' : reachBasisFor(platform)
}

/* -------------------------------------------------------------------------- */
/* Outcome tiles                                                               */
/* -------------------------------------------------------------------------- */

export type TileKey = 'followers' | 'visits' | 'reach' | 'engagement' | 'savesShares'

/**
 * The tiles the page draws, left to right: who stayed, what was seen, what
 * people did with it, what they kept. `visits` (link clicks, not site visits:
 * nothing here sees the site) is still computed for the page summary but not
 * drawn.
 */
export const SHOWN_TILES: readonly TileKey[] = ['followers', 'reach', 'engagement', 'savesShares']

export interface OutcomeTile {
  key: TileKey
  value: number | null
  previous: number | null
  /** Relative change, 0-1 fraction. Null without a comparable baseline. */
  change: number | null
  bars: (number | null)[]
  /** The tile's daily totals, both windows: what the big chart draws when the tile is selected. */
  pair: SeriesPair
  /** Each account added into `pair`, for the by-account breakdown. Reach: only the accounts it counted. */
  parts: TilePart[]
  /** Networks whose numbers are in `value`, in display order, deduplicated. */
  networks: string[]
  /** Reach only: what the counted networks measure. */
  basis?: ReachBasis
  /** Reach only: networks that measure something else and are NOT added in. */
  excluded?: string[]
}

const unique = (list: string[]) => [...new Set(list)]

/** One account's share of a tile: its own daily series for the tile's measure. */
export interface TilePart {
  accountId: string
  platform: string
  pair: SeriesPair
}

function tileFrom(
  key: TileKey,
  parts: TilePart[],
  length: { current: number; previous: number },
  extra: Partial<OutcomeTile> = {},
): OutcomeTile {
  const current = addSeries(parts.map((p) => p.pair.current), length.current)
  const previous = addSeries(parts.map((p) => p.pair.previous), length.previous)
  const value = sumSeries(current)
  const prev = sumSeries(previous)
  return {
    key,
    value,
    previous: prev,
    change: percentChange(value, prev),
    bars: sparkBuckets(current),
    pair: { current, previous },
    parts,
    networks: unique(parts.filter((p) => p.pair.current.some((v) => v !== null)).map((p) => p.platform)),
    ...extra,
  }
}

/** Two series added day by day, or the one that exists. */
function combine(a: SeriesPair | undefined, b: SeriesPair | undefined): SeriesPair | undefined {
  if (!a) return b
  if (!b) return a
  return {
    current: addSeries([a.current, b.current], a.current.length),
    previous: addSeries([a.previous, b.previous], a.previous.length),
  }
}

/**
 * The `/analytics/series` answer with every list present. The page reads
 * `days`, `previousDays` and `accounts` as arrays everywhere; a body missing
 * one (a workspace with nothing measured yet, or an older response shape)
 * reads as empty instead of throwing on `.length`.
 */
export function seriesFromResponse(body: Partial<WorkspaceSeries> | null | undefined): WorkspaceSeries {
  return {
    days: Array.isArray(body?.days) ? body.days : [],
    previousDays: Array.isArray(body?.previousDays) ? body.previousDays : [],
    accounts: Array.isArray(body?.accounts) ? body.accounts : [],
    unavailable: Array.isArray(body?.unavailable) ? body.unavailable : [],
  }
}

/**
 * The outcome tiles for a set of accounts (drawn in `SHOWN_TILES` order).
 *
 * Followers, engagement, link clicks and saves + shares are acts that mean the same thing
 * on every network, so they add up. Reach does not: an impression, a view and
 * a person reached are different quantities. The reach tile therefore counts
 * only the networks that share the most common measure (the one with the
 * largest total), names them, and names the ones it left out, rather than
 * adding LinkedIn impressions to TikTok views.
 */
export function outcomeTiles(accounts: AccountSeries[], length: { current: number; previous: number }): OutcomeTile[] {
  const followers = tileFrom(
    'followers',
    accounts.map((a) => ({ accountId: a.accountId, platform: a.platform, pair: a.followerGains })),
    length,
  )

  const visits = tileFrom(
    'visits',
    accounts.flatMap((a) => (a.metrics.linkClicks ? [{ accountId: a.accountId, platform: a.platform, pair: a.metrics.linkClicks }] : [])),
    length,
  )

  // Likes, comments and shares: the same engagement the trends table and each
  // account's key metric use (`keyMetricSeries`), acts that add up across networks.
  const engagement = tileFrom(
    'engagement',
    accounts.flatMap((a) => {
      const pair = keyMetricSeries(a, 'engagement')
      return pair ? [{ accountId: a.accountId, platform: a.platform, pair }] : []
    }),
    length,
  )

  const savesShares = tileFrom(
    'savesShares',
    accounts.flatMap((a) => {
      const pair = combine(a.metrics.saves, a.metrics.shares)
      return pair ? [{ accountId: a.accountId, platform: a.platform, pair }] : []
    }),
    length,
  )

  const byBasis = new Map<ReachBasis, TilePart[]>()
  for (const account of accounts) {
    const reach = reachFieldFor(account)
    const pair = reach ? account.metrics[reach.field] : undefined
    if (!reach || !pair) continue
    const list = byBasis.get(reach.basis) ?? []
    list.push({ accountId: account.accountId, platform: account.platform, pair })
    byBasis.set(reach.basis, list)
  }
  const groups = [...byBasis.entries()].map(([basis, parts]) => ({
    basis,
    parts,
    total: sumSeries(parts.flatMap((p) => p.pair.current)) ?? -1,
  }))
  groups.sort((a, b) => b.total - a.total)
  const chosen = groups[0]
  const reach = chosen
    ? tileFrom('reach', chosen.parts, length, {
        basis: chosen.basis,
        excluded: unique(groups.slice(1).flatMap((g) => g.parts.map((p) => p.platform))).filter(
          (p) => !chosen.parts.some((c) => c.platform === p),
        ),
      })
    : tileFrom('reach', [], length)

  return [reach, engagement, followers, savesShares, visits]
}

/* -------------------------------------------------------------------------- */
/* Formats                                                                     */
/* -------------------------------------------------------------------------- */

export interface FormatAverage {
  format: PostFormat
  average: number
  posts: number
}

/** Mean of a metric per format, over the posts where it was measured. Best first. */
export function formatAverages(rows: PerformanceRow[], metric: KeyMetric): FormatAverage[] {
  const groups = new Map<PostFormat, number[]>()
  const score = metricScorer(metric, rows)
  for (const row of rows) {
    if (!row.format) continue
    const value = score(row)
    if (value === null) continue
    const list = groups.get(row.format) ?? []
    list.push(value)
    groups.set(row.format, list)
  }
  return [...groups.entries()]
    .map(([format, values]) => ({
      format,
      average: values.reduce((s, v) => s + v, 0) / values.length,
      posts: values.length,
    }))
    .sort((a, b) => b.average - a.average)
}

export interface FormatFinding {
  accountId?: string
  platform: string
  format: PostFormat
  metric: KeyMetric
  /** The format's average over the average of every other post. */
  multiple: number
  average: number
  otherAverage: number
  posts: number
  /** The format's best post, the one a "draft one like it" link reuses. */
  bestPostId: string
}

/** A format has to clear this over the rest before it is called out. */
const MIN_FORMAT_MULTIPLE = 1.5

/**
 * Whether one format clearly beats the rest of an account's posts on the
 * metric it is judged by. Both sides need `MIN_RANKED` measured posts, or
 * "carousels do 3× better" is one carousel.
 */
export function formatFinding(rows: PerformanceRow[], platform: string, metric: KeyMetric): FormatFinding | null {
  const averages = formatAverages(rows, metric)
  const top = averages[0]
  if (!top || top.posts < MIN_RANKED || top.average <= 0) return null
  const score = metricScorer(metric, rows)
  const others = rows.filter((r) => r.format && r.format !== top.format && score(r) !== null)
  if (others.length < MIN_RANKED) return null
  const otherAverage = others.reduce((s, r) => s + (score(r) as number), 0) / others.length
  const multiple = otherAverage > 0 ? top.average / otherAverage : Infinity
  if (multiple < MIN_FORMAT_MULTIPLE) return null
  const best = rows
    .filter((r) => r.format === top.format && score(r) !== null)
    .sort((a, b) => (score(b) as number) - (score(a) as number))[0]
  return {
    accountId: best.accountId,
    platform,
    format: top.format,
    metric,
    multiple: Number.isFinite(multiple) ? multiple : top.average,
    average: top.average,
    otherAverage,
    posts: top.posts,
    bestPostId: best.postId,
  }
}

/**
 * The posts an account's Analytics → Posts view lists: those in its report
 * rows, which are only posts published in the window (`status: published`,
 * not deleted), with or without metrics read. Drafts, scheduled, held and
 * failed posts are never in them, so the view, its count and the CSV agree.
 */
export function reportedPostIds(rows: ReadonlyArray<Pick<PerformanceRow, 'postId'>>): Set<string> {
  return new Set(rows.map((r) => r.postId))
}

/** One account's posts out of a workspace's list, and with `only`, just those. */
export function accountPosts<T extends { id: string; workspaceId: string; accountId?: string }>(
  posts: T[],
  workspaceId: string,
  accountId: string,
  only?: ReadonlySet<string> | null,
): T[] {
  return posts.filter((p) => p.workspaceId === workspaceId && p.accountId === accountId && (!only || only.has(p.id)))
}

/** Rows grouped by the account that published them. */
export function rowsByAccount(rows: PerformanceRow[]): Map<string, PerformanceRow[]> {
  const out = new Map<string, PerformanceRow[]>()
  for (const row of rows) {
    if (!row.accountId) continue
    const list = out.get(row.accountId) ?? []
    list.push(row)
    out.set(row.accountId, list)
  }
  return out
}

/** The strongest format finding across accounts, each judged by its own metric. */
export function bestFormatFinding(
  rows: PerformanceRow[],
  accounts: Array<{ id: string; platform: string }>,
): FormatFinding | null {
  const grouped = rowsByAccount(rows)
  let best: FormatFinding | null = null
  for (const account of accounts) {
    const accountRows = grouped.get(account.id) ?? []
    const metric = keyMetricFor(account.platform, accountRows)
    if (!metric) continue
    const finding = formatFinding(accountRows, account.platform, metric)
    if (finding && (!best || finding.multiple > best.multiple)) best = finding
  }
  return best
}

/* -------------------------------------------------------------------------- */
/* Summary sentence                                                            */
/* -------------------------------------------------------------------------- */

/**
 * The header sentence, as data. The component turns it into words; this
 * decides what may be said. Every part is optional and absent when its number
 * is: a sentence that says nothing falls back to `thin`.
 */
export interface Summary {
  followers: number | null
  visits: number | null
  /** The strongest thing that worked, if anything cleared its floor. */
  highlight:
    | { kind: 'format'; platform: string; format: PostFormat; metric: KeyMetric; multiple: number }
    | { kind: 'trend'; metric: KeyMetric; change: number }
    | null
  thin: boolean
}

/** A key metric moving less than this between windows is noise, not news. */
const MIN_TREND = 0.2

export function buildSummary(input: {
  followers: number | null
  visits: number | null
  format: FormatFinding | null
  /** The key metric now and in the previous window, for a single account. */
  trend?: { metric: KeyMetric; current: number | null; previous: number | null }
}): Summary {
  const followers = input.followers !== null && input.followers !== 0 ? input.followers : null
  const visits = input.visits !== null && input.visits > 0 ? input.visits : null

  let highlight: Summary['highlight'] = null
  if (input.format) {
    highlight = {
      kind: 'format',
      platform: input.format.platform,
      format: input.format.format,
      metric: input.format.metric,
      multiple: input.format.multiple,
    }
  } else if (input.trend) {
    const change = percentChange(input.trend.current, input.trend.previous)
    if (change !== null && Math.abs(change) >= MIN_TREND) {
      highlight = { kind: 'trend', metric: input.trend.metric, change }
    }
  }

  return { followers, visits, highlight, thin: followers === null && visits === null && highlight === null }
}

/* -------------------------------------------------------------------------- */
/* What worked best                                                            */
/* -------------------------------------------------------------------------- */

export type WhyTag =
  | { kind: 'multiple'; metric: KeyMetric; multiple: number }
  /** Not enough posts to state a multiple honestly; it led on the metric. */
  | { kind: 'most'; metric: KeyMetric }

export interface BestPost {
  row: PerformanceRow
  metric: KeyMetric
  value: number
  why: WhyTag
  /** value / account average, for ordering; 1 when no average exists. */
  ratio: number
}

/** Only a lead this large is stated as a multiple of the account's average. */
const MIN_WHY_MULTIPLE = 1.5

/**
 * Why a post stands out, measured against its OWN account's average on the
 * metric that account is judged by. A LinkedIn post is never compared with a
 * TikTok one: their numbers do not share a unit.
 */
export function whyVsOwnAverage(row: PerformanceRow, accountRows: PerformanceRow[], metric: KeyMetric): WhyTag | null {
  const score = metricScorer(metric, accountRows)
  const value = score(row)
  if (value === null) return null
  const measured = accountRows.map(score).filter((v): v is number => v !== null)
  if (measured.length >= MIN_RANKED) {
    const average = measured.reduce((s, v) => s + v, 0) / measured.length
    if (average > 0 && value / average >= MIN_WHY_MULTIPLE) {
      return { kind: 'multiple', metric, multiple: value / average }
    }
  }
  return { kind: 'most', metric }
}

/**
 * Up to `count` standout posts: each account's best first, ordered by how far
 * above its own average it is, then second-bests to fill.
 */
export function bestPosts(
  rows: PerformanceRow[],
  accounts: Array<{ id: string; platform: string }>,
  count = 4,
): BestPost[] {
  const grouped = rowsByAccount(rows)
  const perAccount: BestPost[][] = []
  for (const account of accounts) {
    const accountRows = grouped.get(account.id) ?? []
    const metric = keyMetricFor(account.platform, accountRows)
    if (!metric) continue
    const score = metricScorer(metric, accountRows)
    const measured = accountRows.filter((r) => score(r) !== null)
    const average = measured.reduce((s, r) => s + (score(r) as number), 0) / (measured.length || 1)
    const ranked = measured
      .map((row) => {
        const value = score(row) as number
        return {
          row,
          metric,
          value,
          why: whyVsOwnAverage(row, accountRows, metric) as WhyTag,
          ratio: average > 0 ? value / average : 1,
        }
      })
      .filter((p) => p.value > 0)
      .sort((a, b) => b.value - a.value)
    if (ranked.length) perAccount.push(ranked)
  }
  const byRatio = (a: BestPost, b: BestPost) => b.ratio - a.ratio
  const firsts = perAccount.map((list) => list[0]).sort(byRatio)
  const rest = perAccount.flatMap((list) => list.slice(1)).sort(byRatio)
  return [...firsts, ...rest].slice(0, count)
}

/* -------------------------------------------------------------------------- */
/* Account status                                                              */
/* -------------------------------------------------------------------------- */

export type AccountStatus =
  | 'disconnected'
  | 'reconnect'
  /** The platform has not released some fields to Antwork yet. */
  | 'review'
  /** The token lacks a scope the platform keeps behind its own review. */
  | 'scope'
  /** Everything else is live; the platform does not share follower counts. */
  | 'followersUnsupported'
  /** Connected, nothing read yet. */
  | 'collecting'
  | 'live'

/**
 * Whether Antwork has read this post's numbers at least once. Before the first
 * read every field the platform does not hand out by default reads as its
 * capability (`requires_elevated_scope` for YouTube watch time), which is not a
 * verdict on the token: a channel connected an hour ago is collecting, not
 * waiting on access.
 */
const wasRead = (row: PerformanceRow) => !Object.values(row.metrics).some((cell) => cell.state === 'never_fetched')

const hasCellState = (rows: PerformanceRow[], test: (field: CumulativeMetricField, state: string, reason?: string) => boolean) =>
  rows.some((row) =>
    (Object.entries(row.metrics) as Array<[CumulativeMetricField, PerformanceRow['metrics'][CumulativeMetricField]]>).some(
      ([field, cell]) => test(field, cell.state, cell.reason),
    ),
  )

/**
 * One chip per account, from what its metric cells and token actually say.
 * The most actionable state wins: a reconnect before a review the reader can
 * only wait out.
 */
export function accountStatus(
  account: Pick<PerformanceAccount, 'isActive' | 'needsReconnect' | 'platform'>,
  rows: PerformanceRow[],
  followers: FollowerAccountSeries | null,
): AccountStatus {
  if (!account.isActive) return 'disconnected'
  if (account.needsReconnect || followers?.reason === 'token_expired') return 'reconnect'
  if (hasCellState(rows, (_f, state) => state === 'awaiting_permission') || followers?.reason === 'awaiting_review') {
    return 'review'
  }
  if (hasCellState(rows.filter(wasRead), (_f, state, reason) => state === 'unsupported' && reason === 'requires_elevated_scope') &&
    (account.platform === 'tiktok' || account.platform === 'youtube')) {
    return 'scope'
  }
  if (followers?.state !== 'measured' && followers?.reason === 'requires_scope') return 'followersUnsupported'
  if (!rows.some(wasRead) && (!followers || followers.state === 'not_collected')) return 'collecting'
  return 'live'
}

/* -------------------------------------------------------------------------- */
/* Not measured yet                                                            */
/* -------------------------------------------------------------------------- */

export type GapKind =
  | 'metaReview'
  | 'tiktokScope'
  | 'youtubeScope'
  | 'facebookInsights'
  | 'followersUnsupported'
  | 'followersReview'
  | 'reconnect'

/**
 * When the Facebook connect started asking everyone for `read_insights`. A Page
 * connected before this has no post stats
 * until it is reconnected; insights come back empty, not refused.
 */
export const FACEBOOK_READ_INSIGHTS_SINCE = '2026-10-21T16:45:00Z'

export interface Gap {
  kind: GapKind
  accountId: string
  platform: string
  /** The fields concerned, where the gap is about specific ones. */
  fields: CumulativeMetricField[]
}

/**
 * Everything the page cannot show yet, and why, from the same states the
 * cells carry. Each gap is something the reader either waits out or fixes.
 */
export function notMeasured(
  accounts: Array<Pick<PerformanceAccount, 'id' | 'platform' | 'isActive' | 'needsReconnect' | 'connectedAt'>>,
  rows: PerformanceRow[],
  followers: Map<string, FollowerAccountSeries | null>,
): Gap[] {
  const grouped = rowsByAccount(rows)
  const gaps: Gap[] = []
  for (const account of accounts) {
    if (!account.isActive) continue
    const accountRows = grouped.get(account.id) ?? []
    const follower = followers.get(account.id) ?? null
    const base = { accountId: account.id, platform: account.platform }

    if (account.needsReconnect || follower?.reason === 'token_expired') {
      gaps.push({ ...base, kind: 'reconnect', fields: [] })
      continue
    }

    const fields = (test: (state: string, reason?: string) => boolean): CumulativeMetricField[] => {
      const out = new Set<CumulativeMetricField>()
      for (const row of accountRows.filter(wasRead)) {
        for (const [field, cell] of Object.entries(row.metrics) as Array<[CumulativeMetricField, PerformanceRow['metrics'][CumulativeMetricField]]>) {
          if (test(cell.state, cell.reason)) out.add(field)
        }
      }
      return [...out]
    }

    if (account.platform === 'facebook' && account.connectedAt && account.connectedAt < FACEBOOK_READ_INSIGHTS_SINCE) {
      gaps.push({ ...base, kind: 'facebookInsights', fields: [] })
    }

    const awaiting = fields((state) => state === 'awaiting_permission')
    if (awaiting.length) gaps.push({ ...base, kind: 'metaReview', fields: awaiting })

    const scoped = fields((state, reason) => state === 'unsupported' && reason === 'requires_elevated_scope')
    if (scoped.length && account.platform === 'tiktok') gaps.push({ ...base, kind: 'tiktokScope', fields: scoped })
    if (scoped.length && account.platform === 'youtube') gaps.push({ ...base, kind: 'youtubeScope', fields: scoped })

    if (follower && follower.state !== 'measured') {
      if (follower.reason === 'requires_scope') gaps.push({ ...base, kind: 'followersUnsupported', fields: [] })
      else if (follower.reason === 'awaiting_review') gaps.push({ ...base, kind: 'followersReview', fields: [] })
    }
  }
  return gaps
}

/* -------------------------------------------------------------------------- */
/* Per-account totals                                                          */
/* -------------------------------------------------------------------------- */

/**
 * A key metric as a daily series: engagement is likes + comments + shares. A
 * per-post score (a rate, a weighted conversation) has no daily series:
 * undefined, not a sum of rates.
 */
export function keyMetricSeries(account: AccountSeries, metric: KeyMetric): SeriesPair | undefined {
  if (isDerivedMetric(metric)) return undefined
  if (metric !== 'engagement') return account.metrics[metric]
  const parts = (['likes', 'comments', 'shares'] as const).map((f) => account.metrics[f]).filter(Boolean) as SeriesPair[]
  if (parts.length === 0) return undefined
  return parts.reduce((a, b) => combine(a, b) as SeriesPair)
}

/** Sum of a counted metric over an account's rows, and how many posts measured it. A rate has no total. */
export function rowsTotal(rows: PerformanceRow[], metric: KeyMetric): { total: number | null; posts: number } {
  if (isRateMetric(metric)) return { total: null, posts: 0 }
  const values = rows.map(metricScorer(metric, rows)).filter((v): v is number => v !== null)
  return { total: values.length ? values.reduce((s, v) => s + v, 0) : null, posts: values.length }
}

/* -------------------------------------------------------------------------- */
/* Which metrics an account has                                                */
/* -------------------------------------------------------------------------- */

/** Display order for an account's metric strip and post table. */
export const FIELD_ORDER: readonly CumulativeMetricField[] = [
  'impressions',
  'reach',
  'likes',
  'comments',
  'shares',
  'quotes',
  'saves',
  'linkClicks',
  'clicks',
  'profileVisits',
  'follows',
  'bookmarks',
  'watchTimeSeconds',
]

/**
 * Every counter this account's platform reports, in display order.
 *
 * From the account's own cells when it has posts (they already carry the
 * variant: a LinkedIn page, an X token without the elevated scope), from the
 * capability table when it has none, plus anything its series measured (a
 * Facebook page's daily views, which no post cell carries).
 */
export function supportedFields(
  platform: string,
  rows: PerformanceRow[],
  series: AccountSeries | undefined,
  accountType?: string,
): CumulativeMetricField[] {
  return FIELD_ORDER.filter((field) => {
    if (series?.metrics[field]) return true
    if (rows.length) return rows.some((r) => r.metrics[field] && r.metrics[field].state !== 'unsupported')
    const variant = platform === 'linkedin' ? (accountType === 'organization' ? 'linkedin:organization' : 'linkedin:personal') : undefined
    return capabilityFor(platform, field, variant)?.supported === true
  })
}

/* -------------------------------------------------------------------------- */
/* Do more of this                                                             */
/* -------------------------------------------------------------------------- */

export type Finding =
  | { kind: 'format'; finding: FormatFinding }
  /** `postId` is the post a "draft one like it" link reuses, when there is one. */
  | { kind: 'insight'; insight: Insight; postId?: string }

const MAX_FINDINGS = 3

/**
 * Up to three things worth repeating, each with a post to start from.
 *
 * A format that clearly wins comes first: it is the most specific advice
 * ("draft a carousel"). Then the comparisons `deriveInsights` already makes
 * about the same rows, which carry their own floors.
 */
export function doMoreFindings(format: FormatFinding | null, insights: Insight[], rows: PerformanceRow[]): Finding[] {
  const rated = rows.filter((r) => r.rate !== null)
  const topBy = (list: PerformanceRow[]) =>
    list.length ? list.reduce((a, b) => ((b.rate as number) > (a.rate as number) ? b : a)).postId : undefined

  const out: Finding[] = []
  if (format) out.push({ kind: 'format', finding: format })
  for (const insight of insights) {
    if (insight.kind === 'topPost') out.push({ kind: 'insight', insight, postId: topBy(rated) })
    else if (insight.kind === 'bestNetwork') {
      out.push({ kind: 'insight', insight, postId: topBy(rated.filter((r) => r.platform === insight.platform)) })
    } else if (insight.kind === 'bestSlot') {
      // The slot's best post, so "Draft one like it" starts from what worked there.
      out.push({ kind: 'insight', insight, postId: topBy(rowsInSlot(rated, insight)) })
    } else out.push({ kind: 'insight', insight })
  }
  return out.slice(0, MAX_FINDINGS)
}

/* -------------------------------------------------------------------------- */
/* By account                                                                  */
/* -------------------------------------------------------------------------- */

export interface AccountTableRow {
  accountId: string
  platform: string
  status: AccountStatus
  /** Latest follower count in the window. */
  followers: number | null
  /** Followers gained (net) over the window. */
  net: number | null
  /** The account's own reach-family total, and whether the reach tile added it in. */
  reach: { value: number; basis: ReachBasis; counted: boolean } | null
  /** Likes, comments and shares earned in the window, as the engagement tile counts them. */
  engagement: number | null
  posts: number
  /** Its post with the most engagement, null when none was measured. */
  bestPostId: string | null
}

export interface AccountTableTotal {
  /** Accounts with anything measured, out of `accounts`. */
  measured: number
  accounts: number
  followers: number | null
  net: number | null
  /** The reach tile's total: one basis only, never added across bases. */
  reach: number | null
  basis?: ReachBasis
  engagement: number | null
  posts: number
  /** What the reach total leaves out, one entry per network and basis. */
  excluded: Array<{ platform: string; basis: ReachBasis }>
}

/**
 * The "By account" table and its total row. The total takes the tiles' own
 * figures, so the row under the table and the numbers above it never
 * disagree, and reach keeps to the tile's single basis: an account that
 * counts something else shows its own number, marked, and is named in the
 * total as left out.
 */
export function accountTable(
  accounts: Array<Pick<PerformanceAccount, 'id' | 'platform' | 'isActive' | 'needsReconnect'>>,
  rows: PerformanceRow[],
  seriesById: Map<string, AccountSeries>,
  tiles: OutcomeTile[],
): { rows: AccountTableRow[]; total: AccountTableTotal } {
  const grouped = rowsByAccount(rows)
  const reachTile = tiles.find((t) => t.key === 'reach')
  const engagementTile = tiles.find((t) => t.key === 'engagement')
  const followersTile = tiles.find((t) => t.key === 'followers')

  const out = accounts.map((account): AccountTableRow => {
    const series = seriesById.get(account.id)
    const accountRows = grouped.get(account.id) ?? []
    const reachField = series ? reachFieldFor(series) : null
    const reachValue = reachField && series ? sumSeries(series.metrics[reachField.field]?.current ?? []) : null
    const engagementPart = engagementTile?.parts.find((p) => p.accountId === account.id)
    const best = accountRows
      .filter((r) => r.engagement !== null)
      .reduce<PerformanceRow | null>((a, b) => (!a || (b.engagement as number) > (a.engagement as number) ? b : a), null)
    return {
      accountId: account.id,
      platform: account.platform,
      status: accountStatus(account, accountRows, series?.followers ?? null),
      followers: series?.followers?.current ?? null,
      net: series ? sumSeries(series.followerGains.current) : null,
      reach:
        reachField && reachValue !== null
          ? {
              value: reachValue,
              basis: reachField.basis,
              counted: !!reachTile?.parts.some((p) => p.accountId === account.id),
            }
          : null,
      engagement: engagementPart ? sumSeries(engagementPart.pair.current) : null,
      posts: accountRows.length,
      bestPostId: best?.postId ?? null,
    }
  })

  const followers = out.map((r) => r.followers).filter((v): v is number => v !== null)
  const excluded = new Map<string, { platform: string; basis: ReachBasis }>()
  for (const r of out) {
    if (r.reach && !r.reach.counted) excluded.set(`${r.platform}:${r.reach.basis}`, { platform: r.platform, basis: r.reach.basis })
  }
  return {
    rows: out,
    total: {
      measured: out.filter((r) => r.followers !== null || r.net !== null || r.reach !== null || r.engagement !== null).length,
      accounts: out.length,
      followers: followers.length ? followers.reduce((s, v) => s + v, 0) : null,
      net: followersTile?.value ?? null,
      reach: reachTile?.value ?? null,
      basis: reachTile?.basis,
      engagement: engagementTile?.value ?? null,
      posts: out.reduce((s, r) => s + r.posts, 0),
      excluded: [...excluded.values()],
    },
  }
}
