import type { AccountSeries, SeriesField, SeriesPair } from './account-series'
import { addSeries, sumSeries, percentChange } from './analytics-buckets'
import { keyMetricSeries } from './analytics-overview'
import {
  isDerivedMetric,
  KEY_METRIC_RANKING,
  keyMetricFor,
  keyMetricFromTotals,
  keyMetricTotal,
  MIN_RANKED,
  metricScorer,
  preferredKeyMetric,
  type KeyMetric,
} from './key-metric'
import type { PlatformSummary, PerformanceRow } from './performance-core'
import type { PostFormat } from './post-format'

/**
 * The one-account analytics view, per network (antwork.pen, 2026-11-12:
 * s7PGY Instagram, kwFSp Facebook, nSfqS Threads, jF1Et TikTok, h46fC
 * YouTube, h2im2 X, BRyFD / KsNid LinkedIn, Hz0NN Pinterest, poVnX Bluesky,
 * fhg8U Mastodon, BQVDf Telegram, ciijM Business Profile, X47K9 Discord).
 *
 * One shared set of sections, configured per network here: which number the
 * network is judged by, which tiles it gets, what it reports per day, how its
 * posts are grouped, the top-posts columns and what the network does not
 * report at all. The copy lives in `analytics.v3.platform.<copy>`.
 *
 * Every value comes from the two reads the page already makes: the posts'
 * lifetime totals (`/analytics/performance`) and the per-day series
 * (`/analytics/series`). Nothing here reads a platform, and a number that is
 * not measured is null, which the page draws as a dash, never a zero.
 */

/**
 *   hero        a big key-metric block beside eight tiles (Instagram, Facebook,
 *               Threads, TikTok): the networks that report the most.
 *   bar         an identity bar, then the key metric leading a row of tiles
 *               (YouTube, X, LinkedIn, Pinterest).
 *   engagement  a banner saying the network counts no views, then likes,
 *               replies and reposts (Bluesky, Mastodon).
 *   delivery    the network reports nothing back: whether each post arrived
 *               (Telegram, Discord, Business Profile, Slack).
 */
export type PlatformLayout = 'hero' | 'bar' | 'engagement' | 'delivery'

export type TileSource =
  /** The account's follower count, its change and the count on day one. */
  | { kind: 'followers' }
  /** A lifetime total over this window's posts. */
  | { kind: 'sum'; metric: KeyMetric }
  /** The per-day series summed: the network's own daily account figure. */
  | { kind: 'series'; field: SeriesField }
  /** Two totals side by side, "410 · 41". */
  | { kind: 'pair'; metrics: readonly [KeyMetric, KeyMetric] }
  /** Engagement over the views or impressions of the same posts. */
  | { kind: 'rate' }
  /** Watch time over views. */
  | { kind: 'avgWatch' }
  /** Posts published through Antwork. */
  | { kind: 'posts' }
  /** Posts that reached the channel. */
  | { kind: 'delivered' }
  /** The newest post's date. */
  | { kind: 'lastSent' }
  /** Not reported: a dash, or a short phrase where the design says so. */
  | { kind: 'absent'; phrase?: boolean }

export interface TileSpec {
  /** Message key under `platform.<copy>.tiles`. */
  id: string
  source: TileSource
  /** Add "{before} ..." to the caption (the key metric, a post count). */
  withBefore?: boolean
}

export type ChartSpec =
  /** One value per day, this window against the one before. */
  | { kind: 'daily'; field: SeriesField | 'engagement' | 'followerGains'; minutes?: boolean }
  /** No daily account figure: one bar per post, stacked by `segments`. */
  | { kind: 'perPost'; segments: readonly KeyMetric[]; orientation: 'columns' | 'rows'; extra?: KeyMetric }

/** A column of the top-posts table. `bar` draws the value as a rank bar too. */
export interface ColumnSpec {
  metric: KeyMetric | 'rate' | 'avgWatch'
  bar?: boolean
  strong?: boolean
}

export interface PlatformConfig {
  platform: string
  /** Namespace of this network's copy under `analytics.v3.platform`. */
  copy: string
  layout: PlatformLayout
  /**
   * What the network is judged by before any data: the first of its
   * `KEY_METRIC_RANKING`, never named here. Null on a delivery network. An
   * account is judged by `accountKeyMetric`, the first its posts measured.
   */
  keyMetric: KeyMetric | null
  /** Tiles after the key metric, in design order. */
  tiles: TileSpec[]
  chart: ChartSpec | null
  /** How "By format" groups posts: by format, by caption length (TikTok), or not at all. */
  grouping: 'format' | 'caption' | null
  /** Formats the table lists, in order, even when none was posted this period. */
  formats: readonly PostFormat[]
  /** The table's metric columns; the first is the key metric, drawn as a bar. */
  formatColumns: readonly (KeyMetric | 'rate')[]
  /** Bar layout: the two numbers under each format's bar. */
  formatCaption: readonly KeyMetric[]
  topColumns: readonly ColumnSpec[]
  /** The top-posts table names each post's format. */
  topFormat: boolean
  /** The top-posts table shows the published date. */
  topPublished: boolean
  heatmap: boolean
  /** Message ids under `platform.<copy>.notReported`. */
  notReported: readonly string[]
  /** Engagement and delivery layouts: what Antwork reads, and what it cannot. */
  readBy: readonly string[]
  notRead: readonly string[]
  /** Metrics the network names its own way ("Reactions", "Favourites"): `platform.<copy>.words.<metric>`. */
  words: readonly KeyMetric[]
  /** Bar layout: the third identity stat, `platform.<copy>.identity.<id>`. */
  identityStat?: string
  /** A link out to the network's own numbers. */
  link?: 'profile' | 'channel' | 'performance'
}

const ENGAGEMENT_SEGMENTS = ['likes', 'shares', 'comments'] as const

const base = {
  tiles: [],
  chart: null,
  grouping: null,
  formats: [],
  formatColumns: [],
  formatCaption: [],
  topColumns: [],
  topFormat: false,
  topPublished: true,
  heatmap: false,
  notReported: [],
  readBy: [],
  notRead: [],
  words: [],
} satisfies Partial<PlatformConfig>

const CONFIGS: Record<string, PlatformConfig> = {
  instagram: {
    ...base,
    platform: 'instagram',
    copy: 'instagram',
    layout: 'hero',
    keyMetric: preferredKeyMetric('instagram'),
    tiles: [
      { id: 'followers', source: { kind: 'followers' } },
      { id: 'reach', source: { kind: 'sum', metric: 'reach' } },
      { id: 'views', source: { kind: 'sum', metric: 'impressions' } },
      { id: 'shares', source: { kind: 'sum', metric: 'shares' } },
      { id: 'follows', source: { kind: 'sum', metric: 'follows' } },
      { id: 'profileVisits', source: { kind: 'sum', metric: 'profileVisits' } },
      { id: 'watch', source: { kind: 'sum', metric: 'watchTimeSeconds' } },
      { id: 'likesComments', source: { kind: 'pair', metrics: ['likes', 'comments'] } },
    ],
    chart: { kind: 'daily', field: 'reach' },
    grouping: 'format',
    formats: ['carousel', 'video', 'image'],
    formatColumns: ['sharesPerReach', 'reach', 'saves'],
    topColumns: [{ metric: 'reach' }, { metric: 'sharesPerReach', bar: true }, { metric: 'shares' }, { metric: 'saves' }],
    topFormat: true,
    topPublished: false,
    heatmap: true,
    notReported: ['linkClicks', 'reelFollows', 'watchOutsideReels', 'stories', 'storyReplies', 'dailyViews'],
  },

  facebook: {
    ...base,
    platform: 'facebook',
    copy: 'facebook',
    layout: 'hero',
    keyMetric: preferredKeyMetric('facebook'),
    tiles: [
      { id: 'followers', source: { kind: 'followers' } },
      { id: 'reach', source: { kind: 'sum', metric: 'reach' } },
      { id: 'views', source: { kind: 'sum', metric: 'impressions' } },
      { id: 'reactions', source: { kind: 'sum', metric: 'likes' } },
      { id: 'shares', source: { kind: 'sum', metric: 'shares' } },
      { id: 'clicks', source: { kind: 'sum', metric: 'clicks' } },
      { id: 'linkClicks', source: { kind: 'sum', metric: 'linkClicks' } },
      // Read with views and shares where Meta lets the Page token; a dash otherwise.
      { id: 'comments', source: { kind: 'sum', metric: 'comments' } },
    ],
    chart: { kind: 'daily', field: 'impressions' },
    grouping: 'format',
    formats: ['image', 'carousel', 'video', 'text'],
    formatColumns: ['conversationPerReach', 'reach', 'linkClicks'],
    topColumns: [{ metric: 'reach' }, { metric: 'conversationPerReach', bar: true }, { metric: 'engagement' }, { metric: 'linkClicks' }],
    topFormat: true,
    topPublished: false,
    heatmap: true,
    notReported: ['comments', 'saves', 'followsVisits', 'watchTime', 'reachPlain', 'sharesViews'],
    words: ['likes'],
  },

  threads: {
    ...base,
    platform: 'threads',
    copy: 'threads',
    layout: 'hero',
    keyMetric: preferredKeyMetric('threads'),
    tiles: [
      { id: 'followers', source: { kind: 'followers' } },
      { id: 'views', source: { kind: 'sum', metric: 'impressions' } },
      { id: 'likes', source: { kind: 'sum', metric: 'likes' } },
      { id: 'replies', source: { kind: 'sum', metric: 'comments' } },
      { id: 'reposts', source: { kind: 'sum', metric: 'shares' } },
      { id: 'rate', source: { kind: 'rate' } },
      { id: 'posts', source: { kind: 'posts' } },
      { id: 'reach', source: { kind: 'absent' } },
    ],
    chart: { kind: 'perPost', segments: ['likes', 'comments', 'shares'], orientation: 'rows', extra: 'impressions' },
    grouping: 'format',
    formats: ['text', 'image', 'carousel', 'video'],
    formatColumns: ['conversationPerView', 'impressions', 'comments'],
    topColumns: [{ metric: 'impressions' }, { metric: 'conversationPerView', bar: true }, { metric: 'comments' }, { metric: 'shares' }],
    topFormat: true,
    topPublished: false,
    heatmap: true,
    notReported: ['reach', 'saves', 'linkClicks', 'followsVisits', 'watchTime', 'dailyViews'],
    words: ['comments', 'shares'],
  },

  tiktok: {
    ...base,
    platform: 'tiktok',
    copy: 'tiktok',
    layout: 'hero',
    keyMetric: preferredKeyMetric('tiktok'),
    tiles: [
      { id: 'followers', source: { kind: 'followers' } },
      { id: 'shares', source: { kind: 'sum', metric: 'shares' } },
      { id: 'likes', source: { kind: 'sum', metric: 'likes' } },
      { id: 'comments', source: { kind: 'sum', metric: 'comments' } },
      { id: 'engagement', source: { kind: 'sum', metric: 'engagement' } },
      { id: 'rate', source: { kind: 'rate' } },
      { id: 'posts', source: { kind: 'posts' } },
      { id: 'watch', source: { kind: 'absent' } },
    ],
    chart: { kind: 'perPost', segments: ['impressions'], orientation: 'columns' },
    grouping: 'caption',
    formatColumns: ['impressions', 'shares', 'rate'],
    topColumns: [{ metric: 'impressions', bar: true }, { metric: 'likes' }, { metric: 'comments' }, { metric: 'shares' }],
    heatmap: true,
    notReported: ['watchTime', 'completion', 'reach', 'saves', 'followsVisits', 'dailyViews'],
  },

  youtube: {
    ...base,
    platform: 'youtube',
    copy: 'youtube',
    layout: 'bar',
    keyMetric: preferredKeyMetric('youtube'),
    tiles: [
      { id: 'views', source: { kind: 'sum', metric: 'impressions' } },
      { id: 'avgView', source: { kind: 'avgWatch' } },
      { id: 'subsGained', source: { kind: 'sum', metric: 'follows' } },
      { id: 'engagement', source: { kind: 'sum', metric: 'engagement' } },
      { id: 'subscribers', source: { kind: 'followers' } },
    ],
    chart: { kind: 'daily', field: 'watchTimeSeconds', minutes: true },
    grouping: 'format',
    formats: ['video'],
    formatColumns: ['watchTimeSeconds'],
    formatCaption: ['impressions', 'follows'],
    topColumns: [
      { metric: 'impressions' },
      { metric: 'watchTimeSeconds', strong: true },
      { metric: 'avgWatch' },
      { metric: 'follows' },
      { metric: 'engagement' },
    ],
    heatmap: true,
    notReported: ['thumbnails', 'linkClicksSaves', 'dailyTotals', 'exactSubscribers'],
    words: ['follows'],
    identityStat: 'analytics',
  },

  x: {
    ...base,
    platform: 'x',
    copy: 'x',
    layout: 'bar',
    keyMetric: preferredKeyMetric('x'),
    tiles: [
      { id: 'impressions', source: { kind: 'sum', metric: 'impressions' } },
      { id: 'linkClicks', source: { kind: 'sum', metric: 'linkClicks' } },
      { id: 'profileVisits', source: { kind: 'sum', metric: 'profileVisits' } },
      { id: 'bookmarks', source: { kind: 'sum', metric: 'bookmarks' } },
      { id: 'followers', source: { kind: 'followers' } },
    ],
    chart: { kind: 'perPost', segments: ENGAGEMENT_SEGMENTS, orientation: 'columns' },
    grouping: 'format',
    formats: ['image', 'text', 'video', 'carousel'],
    formatColumns: ['conversationPerImpression'],
    formatCaption: ['engagement', 'linkClicks'],
    topColumns: [
      { metric: 'impressions' },
      { metric: 'conversationPerImpression', strong: true },
      { metric: 'engagement' },
      { metric: 'linkClicks' },
      { metric: 'bookmarks' },
      { metric: 'rate' },
    ],
    heatmap: true,
    notReported: ['reach', 'videoViews', 'after30', 'live'],
    words: ['shares', 'comments'],
    identityStat: 'read',
  },

  linkedin: {
    ...base,
    platform: 'linkedin',
    copy: 'linkedin',
    layout: 'bar',
    keyMetric: preferredKeyMetric('linkedin'),
    tiles: [
      { id: 'impressions', source: { kind: 'sum', metric: 'impressions' } },
      { id: 'unique', source: { kind: 'sum', metric: 'reach' } },
      { id: 'clicks', source: { kind: 'sum', metric: 'clicks' } },
      { id: 'followers', source: { kind: 'followers' } },
    ],
    chart: { kind: 'daily', field: 'engagement' },
    grouping: 'format',
    formats: ['text', 'carousel', 'image', 'video'],
    formatColumns: ['engagementPerImpression'],
    formatCaption: ['impressions', 'clicks'],
    topColumns: [
      { metric: 'impressions' },
      { metric: 'reach' },
      { metric: 'clicks' },
      { metric: 'engagement' },
      { metric: 'engagementPerImpression', strong: true },
    ],
    heatmap: true,
    notReported: ['saves', 'linkClicks', 'profileVisitsFollows', 'videoWatch'],
    words: ['likes', 'shares', 'reach'],
    identityStat: 'daily',
  },

  pinterest: {
    ...base,
    platform: 'pinterest',
    copy: 'pinterest',
    layout: 'bar',
    keyMetric: preferredKeyMetric('pinterest'),
    tiles: [
      { id: 'linkClicks', source: { kind: 'sum', metric: 'linkClicks' } },
      { id: 'pinClicks', source: { kind: 'sum', metric: 'clicks' } },
      { id: 'impressions', source: { kind: 'series', field: 'impressions' } },
      { id: 'profileVisits', source: { kind: 'sum', metric: 'profileVisits' } },
      { id: 'followers', source: { kind: 'followers' } },
    ],
    chart: { kind: 'daily', field: 'saves' },
    grouping: 'format',
    formats: ['image', 'video', 'carousel'],
    formatColumns: ['saves'],
    formatCaption: ['linkClicks', 'profileVisits'],
    topColumns: [
      { metric: 'impressions' },
      { metric: 'saves', strong: true },
      { metric: 'clicks' },
      { metric: 'linkClicks' },
      { metric: 'profileVisits' },
    ],
    heatmap: true,
    notReported: ['likesCommentsShares', 'lifetimeImpressions', 'videoWatch', 'videoProfile'],
    words: ['linkClicks', 'clicks', 'impressions'],
    identityStat: 'daily',
  },

  bluesky: {
    ...base,
    platform: 'bluesky',
    copy: 'bluesky',
    layout: 'engagement',
    keyMetric: preferredKeyMetric('bluesky'),
    tiles: [
      { id: 'likes', source: { kind: 'sum', metric: 'likes' }, withBefore: true },
      { id: 'replies', source: { kind: 'sum', metric: 'comments' }, withBefore: true },
      { id: 'reposts', source: { kind: 'sum', metric: 'shares' }, withBefore: true },
      { id: 'followers', source: { kind: 'followers' } },
    ],
    chart: { kind: 'daily', field: 'engagement' },
    topColumns: [{ metric: 'likes' }, { metric: 'comments' }, { metric: 'shares' }, { metric: 'conversation', bar: true }],
    readBy: ['likes', 'replies', 'reposts', 'followers'],
    notRead: ['views', 'rate', 'clicksVisits'],
    words: ['comments', 'shares'],
    link: 'profile',
  },

  mastodon: {
    ...base,
    platform: 'mastodon',
    copy: 'mastodon',
    layout: 'engagement',
    keyMetric: preferredKeyMetric('mastodon'),
    tiles: [
      { id: 'favourites', source: { kind: 'sum', metric: 'likes' }, withBefore: true },
      { id: 'boosts', source: { kind: 'sum', metric: 'shares' }, withBefore: true },
      { id: 'replies', source: { kind: 'sum', metric: 'comments' }, withBefore: true },
      { id: 'followers', source: { kind: 'followers' } },
    ],
    chart: { kind: 'daily', field: 'engagement' },
    topColumns: [{ metric: 'likes' }, { metric: 'comments' }, { metric: 'engagement' }, { metric: 'shares', bar: true }],
    readBy: ['favourites', 'boosts', 'replies', 'followers'],
    notRead: ['views', 'rate', 'unseen'],
    words: ['likes', 'shares', 'comments'],
    link: 'profile',
  },

  telegram: {
    ...base,
    platform: 'telegram',
    copy: 'telegram',
    layout: 'delivery',
    keyMetric: preferredKeyMetric('telegram'),
    tiles: [
      { id: 'subscribers', source: { kind: 'followers' } },
      { id: 'sent', source: { kind: 'posts' }, withBefore: true },
      { id: 'delivered', source: { kind: 'delivered' } },
      { id: 'views', source: { kind: 'absent', phrase: true } },
    ],
    chart: { kind: 'daily', field: 'followerGains' },
    readBy: ['subscribers', 'delivery'],
    notRead: ['views', 'reactions', 'comments'],
    link: 'channel',
  },

  discord: {
    ...base,
    platform: 'discord',
    copy: 'discord',
    layout: 'delivery',
    keyMetric: preferredKeyMetric('discord'),
    tiles: [
      { id: 'sent', source: { kind: 'posts' }, withBefore: true },
      { id: 'delivered', source: { kind: 'delivered' } },
      { id: 'lastSent', source: { kind: 'lastSent' } },
      { id: 'reactions', source: { kind: 'absent', phrase: true } },
    ],
    readBy: ['delivery'],
    notRead: ['reactions', 'replies', 'views', 'members'],
  },

  google_business: {
    ...base,
    platform: 'google_business',
    copy: 'googleBusiness',
    layout: 'delivery',
    keyMetric: preferredKeyMetric('google_business'),
    tiles: [
      { id: 'sent', source: { kind: 'posts' }, withBefore: true },
      { id: 'delivered', source: { kind: 'delivered' } },
      { id: 'lastSent', source: { kind: 'lastSent' } },
      { id: 'views', source: { kind: 'absent', phrase: true } },
    ],
    readBy: ['delivery'],
    notRead: ['viewsClicks', 'followers', 'calls'],
    link: 'performance',
  },

  slack: {
    ...base,
    platform: 'slack',
    copy: 'slack',
    layout: 'delivery',
    keyMetric: preferredKeyMetric('slack'),
    tiles: [
      { id: 'sent', source: { kind: 'posts' }, withBefore: true },
      { id: 'delivered', source: { kind: 'delivered' } },
      { id: 'lastSent', source: { kind: 'lastSent' } },
      { id: 'reactions', source: { kind: 'absent', phrase: true } },
    ],
    readBy: ['delivery'],
    notRead: ['reactions', 'replies', 'views'],
  },
}

/** A LinkedIn profile reports saves, link clicks and visits, but no clicks. */
const LINKEDIN_PROFILE: Partial<PlatformConfig> = {
  tiles: [
    { id: 'impressions', source: { kind: 'sum', metric: 'impressions' } },
    { id: 'unique', source: { kind: 'sum', metric: 'reach' } },
    { id: 'linkClicks', source: { kind: 'sum', metric: 'linkClicks' } },
    { id: 'followers', source: { kind: 'followers' } },
  ],
  formatCaption: ['impressions', 'linkClicks'],
  topColumns: [
    { metric: 'impressions' },
    { metric: 'reach' },
    { metric: 'linkClicks' },
    { metric: 'engagement' },
    { metric: 'engagementPerImpression', strong: true },
  ],
  notReported: ['clicks', 'videoWatch'],
}

/** Every network the view is configured for. */
export const CONFIGURED_PLATFORMS = Object.keys(CONFIGS)

/**
 * The view for one account. A LinkedIn profile differs from a page; a network
 * this table does not know gets the delivery view, which claims nothing.
 */
export function platformConfigFor(platform: string, accountType?: string): PlatformConfig {
  const config = CONFIGS[platform]
  if (!config) return { ...CONFIGS.slack, platform, copy: 'slack' }
  if (platform === 'linkedin' && accountType !== 'organization') return { ...config, ...LINKEDIN_PROFILE }
  return config
}

/**
 * What this account is judged by: the first of its network's ranking that its
 * posts measured, else the network's first (shown as not measured yet). Null
 * on a delivery network.
 */
export function accountKeyMetric(config: PlatformConfig, rows: PerformanceRow[]): KeyMetric | null {
  if (!config.keyMetric) return null
  return keyMetricFor(config.platform, rows) ?? config.keyMetric
}

/** The chips under the key metric: how the network ranks a post, best signal first. */
export function rankingChips(platform: string): readonly KeyMetric[] {
  return KEY_METRIC_RANKING[platform] ?? []
}

/* -------------------------------------------------------------------------- */
/* Values                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * A total of one metric over the rows, null when no row measured it. A rate
 * (shares per reach) is pooled over the posts it counts, never summed.
 */
export function rowsSum(rows: PerformanceRow[], metric: KeyMetric): number | null {
  return keyMetricTotal(rows, metric)
}

/** The same metric from the window before, where the summary has it. */
export function previousSum(previous: PlatformSummary | null, metric: KeyMetric): number | null {
  if (!previous) return null
  return keyMetricFromTotals(previous.platform, metric, previous.totals, previous.engagement)
}

/** A row's value for a metric, judged among `peers` (the account's rows: a rate's floor). */
function valueOf(row: PerformanceRow, metric: KeyMetric, peers: readonly PerformanceRow[]): number | null {
  return metricScorer(metric, peers)(row)
}

/**
 * Engagement over views or impressions, in percent, counting only posts that
 * measured both: a post with no views read must not add likes to the top.
 */
export function engagementRate(rows: PerformanceRow[]): number | null {
  let engagement = 0
  let reach = 0
  for (const row of rows) {
    const views = valueOf(row, 'impressions', rows)
    if (row.engagement === null || views === null || row.rate === null) continue
    engagement += row.engagement
    reach += views
  }
  return reach > 0 ? Math.round((engagement / reach) * 1000) / 10 : null
}

/** Watch time over views, in seconds, over posts that measured both. */
export function averageWatch(rows: PerformanceRow[]): number | null {
  let watch = 0
  let views = 0
  for (const row of rows) {
    const w = valueOf(row, 'watchTimeSeconds', rows)
    const v = valueOf(row, 'impressions', rows)
    if (w === null || v === null) continue
    watch += w
    views += v
  }
  return views > 0 ? Math.round(watch / views) : null
}

/** A row's value for a top-posts column, among the account's rows (`peers`). */
export function columnValue(row: PerformanceRow, metric: ColumnSpec['metric'], peers: readonly PerformanceRow[]): number | null {
  if (metric === 'rate') return row.rate
  if (metric === 'avgWatch') return row.avgWatchTimeSeconds ?? null
  return valueOf(row, metric, peers)
}

export interface TileValue {
  value: number | null
  /** A second value for a `pair` tile. */
  second?: number | null
  previous: number | null
  /** Relative change (0-1) or, for followers, posts and rates, an absolute one. */
  change: number | null
  changeKind: 'relative' | 'absolute' | 'points'
  spark: (number | null)[]
}

/** A series summed over the current window, null when no day was measured. */
function seriesTotal(pair: SeriesPair | undefined, side: 'current' | 'previous'): number | null {
  return pair ? sumSeries(pair[side]) : null
}

/** What a series-backed spark draws for a metric: its per-day values. A per-post score has none. */
function sparkFor(series: AccountSeries | undefined, metric: KeyMetric): (number | null)[] {
  if (!series || isDerivedMetric(metric)) return []
  const pair = keyMetricSeries(series, metric)
  return pair ? [...pair.current] : []
}

/**
 * One tile's numbers. Lifetime totals of this window's posts, as the tables
 * below them count; the change is against the window before where the read
 * has it (`previous`, the network's posts before, only when this account is
 * the workspace's one account on it).
 */
export function tileValue(
  source: TileSource,
  input: { rows: PerformanceRow[]; series: AccountSeries | undefined; previous: PlatformSummary | null },
): TileValue {
  const { rows, series, previous } = input
  const none: TileValue = { value: null, previous: null, change: null, changeKind: 'relative', spark: [] }
  switch (source.kind) {
    case 'followers': {
      const f = series?.followers
      if (!f || f.current === null) return none
      return {
        value: f.current,
        previous: f.start,
        change: f.change,
        changeKind: 'absolute',
        spark: f.points.map((p) => p.followers),
      }
    }
    case 'sum': {
      const value = rowsSum(rows, source.metric)
      const prev = previousSum(previous, source.metric)
      return { value, previous: prev, change: percentChange(value, prev), changeKind: 'relative', spark: sparkFor(series, source.metric) }
    }
    case 'series': {
      const pair = series?.metrics[source.field]
      const value = seriesTotal(pair, 'current')
      const prev = seriesTotal(pair, 'previous')
      return { value, previous: prev, change: percentChange(value, prev), changeKind: 'relative', spark: pair ? [...pair.current] : [] }
    }
    case 'pair': {
      const [a, b] = source.metrics
      const value = rowsSum(rows, a)
      const second = rowsSum(rows, b)
      const total = value === null && second === null ? null : (value ?? 0) + (second ?? 0)
      const prevA = previousSum(previous, a)
      const prevB = previousSum(previous, b)
      const prev = prevA === null && prevB === null ? null : (prevA ?? 0) + (prevB ?? 0)
      return { value, second, previous: prev, change: percentChange(total, prev), changeKind: 'relative', spark: sparkFor(series, a) }
    }
    case 'rate': {
      const value = engagementRate(rows)
      const prev = previous?.rate ?? null
      return {
        value,
        previous: prev,
        change: value !== null && prev !== null ? Math.round((value - prev) * 10) / 10 : null,
        changeKind: 'points',
        spark: [],
      }
    }
    case 'avgWatch':
      return { ...none, value: averageWatch(rows) }
    case 'posts':
    case 'delivered': {
      const value = rows.length
      const prev = source.kind === 'posts' && previous ? previous.postCount : null
      return { value, previous: prev, change: prev !== null ? value - prev : null, changeKind: 'absolute', spark: [] }
    }
    case 'lastSent':
    case 'absent':
      return none
  }
}

/**
 * A tile's number per day, for the chart under the tiles when the tile is
 * clicked (as on the All accounts tab). `count` days add up to the window's
 * total; `duration` is seconds; `rate` is a percentage; a ratio (average view,
 * engagement rate) is worked out per day from the two series and never summed.
 * Followers chart as followers gained per day. Null for a tile with no daily
 * reading: a post count, a date, a per-post score, a number not reported.
 */
export interface TileDaily {
  pair: SeriesPair
  format: 'count' | 'duration' | 'rate'
  followers: boolean
  /** A ratio: the window's figure is the tile's own, not a sum of days. */
  ratio: boolean
}

export function tileDaily(source: TileSource, series: AccountSeries | undefined): TileDaily | null {
  if (!series) return null
  const observed = (pair: SeriesPair | undefined): pair is SeriesPair =>
    !!pair && (pair.current.some((v) => v !== null) || pair.previous.some((v) => v !== null))
  const counted = (pair: SeriesPair | undefined, metric: string): TileDaily | null =>
    observed(pair) ? { pair, format: metric === 'watchTimeSeconds' ? 'duration' : 'count', followers: false, ratio: false } : null
  const divide = (top: SeriesPair | undefined, bottom: SeriesPair | undefined, f: (t: number, b: number) => number) => {
    if (!top || !bottom) return undefined
    const side = (a: (number | null)[], b: (number | null)[]) => a.map((t, i) => (t === null || b[i] == null || (b[i] as number) <= 0 ? null : f(t, b[i] as number)))
    return { current: side(top.current, bottom.current), previous: side(top.previous, bottom.previous) }
  }
  switch (source.kind) {
    case 'followers':
      return observed(series.followerGains) ? { pair: series.followerGains, format: 'count', followers: true, ratio: false } : null
    case 'sum':
      return isDerivedMetric(source.metric) ? null : counted(keyMetricSeries(series, source.metric), source.metric)
    case 'series':
      return counted(series.metrics[source.field], source.field)
    case 'pair': {
      const [a, b] = source.metrics.map((m) => (isDerivedMetric(m) ? undefined : keyMetricSeries(series, m)))
      if (!a || !b) return counted(a ?? b, source.metrics[0])
      const pair = {
        current: addSeries([a.current, b.current], a.current.length),
        previous: addSeries([a.previous, b.previous], a.previous.length),
      }
      return counted(pair, source.metrics[0])
    }
    case 'avgWatch': {
      const pair = divide(series.metrics.watchTimeSeconds, series.metrics.impressions, (w, v) => Math.round(w / v))
      return observed(pair) ? { pair, format: 'duration', followers: false, ratio: true } : null
    }
    case 'rate': {
      const pair = divide(keyMetricSeries(series, 'engagement'), series.metrics.impressions, (e, v) => Math.round((e / v) * 1000) / 10)
      return observed(pair) ? { pair, format: 'rate', followers: false, ratio: true } : null
    }
    default:
      return null
  }
}

/** The newest publish time among the rows, ISO. */
export function lastPublished(rows: PerformanceRow[]): string | null {
  return rows.reduce<string | null>((max, r) => (r.publishedAt && (!max || r.publishedAt > max) ? r.publishedAt : max), null)
}

/** When any of the rows' numbers was last read, ISO, or null when none ever was. */
export function lastRead(rows: PerformanceRow[]): string | null {
  let max: string | null = null
  for (const row of rows) {
    for (const cell of Object.values(row.metrics)) {
      if (cell?.state === 'measured' && cell.asOf && (!max || cell.asOf > max)) max = cell.asOf
    }
  }
  return max
}

/** When this post's numbers were last read, or null if never. */
export function rowLastRead(row: PerformanceRow): string | null {
  return lastRead([row])
}

/* -------------------------------------------------------------------------- */
/* Groups: by format, or by caption length                                     */
/* -------------------------------------------------------------------------- */

export type CaptionLength = 'short' | 'medium' | 'long'
export const CAPTION_LENGTHS: readonly CaptionLength[] = ['short', 'medium', 'long']
/** Upper bounds, in characters: up to 100 is short, 101 to 400 medium. */
export const CAPTION_LIMITS = { short: 100, medium: 400 } as const

export function captionLength(text: string): CaptionLength {
  const n = text.trim().length
  if (n <= CAPTION_LIMITS.short) return 'short'
  if (n <= CAPTION_LIMITS.medium) return 'medium'
  return 'long'
}

export interface RowGroup {
  key: string
  rows: PerformanceRow[]
}

/** The rows grouped as the config says, in the config's order; empty groups included. */
export function groupRows(config: PlatformConfig, rows: PerformanceRow[]): RowGroup[] {
  if (config.grouping === 'caption') {
    return CAPTION_LENGTHS.map((key) => ({ key, rows: rows.filter((r) => captionLength(r.text) === key) }))
  }
  if (config.grouping === 'format') {
    const listed = config.formats.map((key) => ({ key: key as string, rows: rows.filter((r) => r.format === key) }))
    // A format the design does not list still shows when it was posted.
    const extra = (['text', 'image', 'carousel', 'video'] as const)
      .filter((f) => !config.formats.includes(f) && rows.some((r) => r.format === f))
      .map((key) => ({ key: key as string, rows: rows.filter((r) => r.format === key) }))
    return [...listed, ...extra]
  }
  return []
}

/**
 * Mean of a metric over the rows that measured it, and how many did. `peers`
 * are the account's rows, against whose median a rate's floor is set (a
 * group is a subset of them).
 */
export function groupAverage(
  rows: PerformanceRow[],
  metric: KeyMetric | 'rate',
  peers: readonly PerformanceRow[] = rows,
): { average: number | null; measured: number } {
  const score = metric === 'rate' ? (r: PerformanceRow) => r.rate : metricScorer(metric, peers)
  const values = rows.map(score).filter((v): v is number => v !== null)
  return { average: values.length ? values.reduce((s, v) => s + v, 0) / values.length : null, measured: values.length }
}

export interface GroupFinding {
  key: string
  multiple: number
  average: number
  otherAverage: number
  posts: number
  otherPosts: number
  bestPostId: string
}

/** A group must beat the rest by this much before it is called out. */
const MIN_MULTIPLE = 1.5

/**
 * The group that clearly beats the rest of the account's posts on the key
 * metric, or null. Both sides need `MIN_RANKED` measured posts, the same floor
 * as `formatFinding`, so "carousels get 3x" is never one carousel.
 */
export function groupFinding(groups: RowGroup[], metric: KeyMetric): GroupFinding | null {
  let best: GroupFinding | null = null
  const all = groups.flatMap((g) => g.rows)
  const score = metricScorer(metric, all)
  for (const group of groups) {
    const mine = groupAverage(group.rows, metric, all)
    if (mine.average === null || mine.measured < MIN_RANKED || mine.average <= 0) continue
    const others = groups.filter((g) => g.key !== group.key).flatMap((g) => g.rows)
    const theirs = groupAverage(others, metric, all)
    if (theirs.average === null || theirs.measured < MIN_RANKED) continue
    const multiple = theirs.average > 0 ? mine.average / theirs.average : Infinity
    if (multiple < MIN_MULTIPLE) continue
    if (best && multiple <= best.multiple) continue
    const top = [...group.rows].sort((a, b) => (score(b) ?? -1) - (score(a) ?? -1))[0]
    best = {
      key: group.key,
      multiple: Number.isFinite(multiple) ? multiple : mine.average,
      average: mine.average,
      otherAverage: theirs.average,
      posts: mine.measured,
      otherPosts: theirs.measured,
      bestPostId: top.postId,
    }
  }
  return best
}

/** Rows ranked by a metric among `peers` (the account's rows), unmeasured last, newest first among ties. */
export function rankRows(rows: PerformanceRow[], metric: KeyMetric, peers: readonly PerformanceRow[] = rows): PerformanceRow[] {
  const score = metricScorer(metric, peers)
  return [...rows].sort(
    (a, b) =>
      (score(b) ?? -1) - (score(a) ?? -1) ||
      (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''),
  )
}

/** A Bluesky or Mastodon profile, a Telegram channel: the network's own page, when the handle says where. */
export function externalLinkFor(platform: string, handle: string): string | null {
  const h = handle.replace(/^@/, '').trim()
  if (!h) return null
  if (platform === 'bluesky') return `https://bsky.app/profile/${encodeURIComponent(h)}`
  if (platform === 'mastodon') {
    const [user, server] = h.split('@')
    return user && server ? `https://${server}/@${encodeURIComponent(user)}` : null
  }
  if (platform === 'telegram') return `https://t.me/${encodeURIComponent(h)}`
  if (platform === 'google_business') return 'https://business.google.com/'
  return null
}
