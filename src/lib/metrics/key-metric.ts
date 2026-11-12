import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'
import type { PerformanceRow } from './performance-core'

/**
 * What "performed" means on each network, best signal first, and the one
 * place each signal's formula lives.
 *
 * A mirror of `RANKING` in `src/lib/posts/post-context.ts` (MCP's drafting
 * context), which is what `get_post_context` ranks an account's posts by
 * before a draft. The analytics page judges each account by the same metric
 * so the page and the agent agree about which post worked;
 * `key-metric.test.ts` pins the two tables together.
 *
 * Sources, one per network (read 2026-11):
 * - Instagram, Mosseri 2025-01-22, sends per reach is the strongest signal: https://www.socialmediatoday.com/news/instagram-shares-algorithm-2025/738034/
 * - Facebook, Meta's ranking transparency (comments and shares, "meaningful interactions"): https://transparency.meta.com/en-us/features/ranking-and-content/
 * - Threads, Meta's Threads feed system card (likes, replies, reposts, quotes): https://transparency.meta.com/features/explaining-ranking/ig-threads-feed/
 * - TikTok, how For You recommends (views and watch completion, then shares): https://newsroom.tiktok.com/how-tik-tok-recommends-video-for-you?lang=en-MY
 * - YouTube, the recommendation system (watch time and satisfaction, not raw views): https://blog.youtube/inside-youtube/on-youtubes-recommendation-system/
 * - X, its open-sourced home mixer weights: https://github.com/xai-org/x-algorithm (home-mixer params)
 * - LinkedIn, the 2025 feed ranking paper and the 2026 feed post: https://arxiv.org/html/2502.03417v1 and https://news.linkedin.com/2026/ImprovingTheFeed
 * - Pinterest, closeup multi-task ranking (saves and outbound clicks): https://medium.com/pinterest-engineering/deep-multi-task-learning-and-real-time-personalization-for-closeup-recommendations-1030edfe445f
 * - Google Business Profile, post insights sunset: https://developers.google.com/my-business/content/sunset-dates
 *
 * The 3× / 2× weights for Facebook, Threads and Bluesky are heuristics that
 * follow each platform's stated emphasis on replies and reshares over likes;
 * no platform publishes them. X's are its open weights normalised to like = 1.
 */

/** A score computed from a post's cells rather than stored. */
export type DerivedMetric =
  | 'sharesPerReach'
  | 'likesPerReach'
  | 'conversation'
  | 'conversationPerReach'
  | 'conversationPerView'
  | 'conversationPerImpression'
  | 'engagementPerImpression'

/** `engagement` is likes + comments + shares as the read model computes it. */
export type KeyMetric = CumulativeMetricField | 'engagement' | DerivedMetric

export const KEY_METRIC_RANKING: Record<string, readonly KeyMetric[]> = {
  // Sends per reach, then likes per reach, then saves; follows is growth, not a post's quality.
  instagram: ['sharesPerReach', 'likesPerReach', 'saves'],
  // Comments and shares over likes, per person reached; raw where a photo has no reach.
  facebook: ['conversationPerReach', 'conversation', 'reach'],
  threads: ['conversationPerView', 'impressions'],
  // Views first. A shares-per-view second would need views too, so it could
  // never be chosen where views are missing: shares and engagement stand in.
  tiktok: ['impressions', 'shares', 'engagement'],
  youtube: ['watchTimeSeconds', 'impressions', 'engagement'],
  // Per impression where the token reads impressions, raw otherwise.
  x: ['conversationPerImpression', 'conversation'],
  linkedin: ['engagementPerImpression', 'impressions', 'engagement'],
  // Pin impressions are a rolling 30-day window, so no rate over them.
  pinterest: ['saves', 'linkClicks', 'impressions'],
  // No views or impressions exist on Bluesky.
  bluesky: ['conversation'],
  // Mastodon has no views either; boosts are how a post travels.
  mastodon: ['shares', 'engagement'],
  // Delivery networks report nothing per post Antwork can read (Google
  // retired post insights): no key metric, never an engagement stand-in.
  telegram: [],
  discord: [],
  slack: [],
  google_business: [],
}

/** A ranking needs something to compare against, the same floor as the agent's. */
export const MIN_RANKED = 2

/**
 * A rate counts a post only when its denominator is at least this share of
 * the account's median in the window, so a post three people saw cannot top
 * the ranking with one share.
 */
export const RATE_FLOOR = 0.3

type Part = 'likes' | 'comments' | 'shares'

/** Weighted likes, replies and reshares, per network. */
const CONVERSATION_WEIGHTS: Record<string, Record<Part, number>> = {
  facebook: { likes: 1, comments: 3, shares: 3 },
  threads: { likes: 1, comments: 3, shares: 2 },
  bluesky: { likes: 1, comments: 2, shares: 2 },
  // X's `shares` is reposts + quotes. Where quotes are read on their own the
  // split weights below apply instead.
  x: { likes: 1, comments: 7, shares: 3 },
}
/** X's open weights per repost and per quote, like = 1. */
const X_REPOST_WEIGHT = 1.4
const X_QUOTE_WEIGHT = 7

const RATES: Record<
  Exclude<DerivedMetric, 'conversation'>,
  { numerator: Part | 'conversation' | 'engagement'; denominator: 'reach' | 'impressions' }
> = {
  sharesPerReach: { numerator: 'shares', denominator: 'reach' },
  likesPerReach: { numerator: 'likes', denominator: 'reach' },
  conversationPerReach: { numerator: 'conversation', denominator: 'reach' },
  conversationPerView: { numerator: 'conversation', denominator: 'impressions' },
  conversationPerImpression: { numerator: 'conversation', denominator: 'impressions' },
  engagementPerImpression: { numerator: 'engagement', denominator: 'impressions' },
}

export function isRateMetric(metric: KeyMetric): boolean {
  return metric in RATES
}

/** A score computed per post, with no stored counter or daily series behind it. */
export function isDerivedMetric(metric: KeyMetric): metric is DerivedMetric {
  return metric === 'conversation' || metric in RATES
}

function cellValue(row: PerformanceRow, field: CumulativeMetricField): number | null {
  const cell = row.metrics?.[field]
  return cell?.state === 'measured' && typeof cell.value === 'number' ? cell.value : null
}

/** The weighted conversation score, or null when none of its parts was measured. */
export function conversationOf(row: PerformanceRow): number | null {
  const weights = CONVERSATION_WEIGHTS[row.platform] ?? { likes: 1, comments: 1, shares: 1 }
  const likes = cellValue(row, 'likes')
  const comments = cellValue(row, 'comments')
  const shares = cellValue(row, 'shares')
  const quotes = row.platform === 'x' ? cellValue(row, 'quotes') : null
  if (likes === null && comments === null && shares === null) return null
  let total = (likes ?? 0) * weights.likes + (comments ?? 0) * weights.comments
  if (shares !== null && quotes !== null && quotes <= shares) {
    total += (shares - quotes) * X_REPOST_WEIGHT + quotes * X_QUOTE_WEIGHT
  } else if (shares !== null) {
    total += shares * weights.shares
  }
  return total
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * How to score rows on a metric. `peers` are the account's rows in the window:
 * a rate's floor is measured against their median denominator, so score an
 * account's rows with that account's rows, never a mixed set.
 */
export function metricScorer(
  metric: KeyMetric,
  peers: readonly PerformanceRow[],
): (row: PerformanceRow) => number | null {
  if (metric === 'engagement') return (row) => row.engagement ?? null
  if (metric === 'conversation') return conversationOf
  if (!(metric in RATES)) return (row) => cellValue(row, metric as CumulativeMetricField)
  const { numerator, denominator } = RATES[metric as keyof typeof RATES]
  const typical = median(peers.map((r) => cellValue(r, denominator)).filter((v): v is number => v !== null))
  const floor = (typical ?? 0) * RATE_FLOOR
  const top = (row: PerformanceRow): number | null =>
    numerator === 'conversation' ? conversationOf(row) : numerator === 'engagement' ? row.engagement ?? null : cellValue(row, numerator)
  return (row) => {
    const d = cellValue(row, denominator)
    if (d === null || d <= 0 || d < floor) return null
    const n = top(row)
    return n === null ? null : n / d
  }
}

/** One row's value for a key metric among its account's rows, or null when it was not measured. */
export function rowMetricValue(row: PerformanceRow, metric: KeyMetric, peers: readonly PerformanceRow[]): number | null {
  return metricScorer(metric, peers)(row)
}

/**
 * The metric an account is judged by: the first in its network's ranking that
 * was measured on at least `MIN_RANKED` of its posts. Null when none was, or
 * when the network has no key metric at all (Telegram, Discord, Slack, Google
 * Business Profile), which the page shows as a dash rather than falling back
 * to some other number the network does not care about.
 */
export function keyMetricFor(platform: string, rows: PerformanceRow[]): KeyMetric | null {
  for (const metric of KEY_METRIC_RANKING[platform] ?? []) {
    const score = metricScorer(metric, rows)
    const measured = rows.filter((row) => score(row) !== null).length
    if (measured >= MIN_RANKED) return metric
  }
  return null
}

/** The network's preferred metric before any data: what the column is about. Null on a delivery network. */
export function preferredKeyMetric(platform: string): KeyMetric | null {
  return KEY_METRIC_RANKING[platform]?.[0] ?? null
}

const PART_WORDS: Record<string, Record<Part, string>> = {
  x: { likes: 'likes', comments: 'replies', shares: 'reposts and quotes' },
  threads: { likes: 'likes', comments: 'replies', shares: 'reposts and quotes' },
  bluesky: { likes: 'likes', comments: 'replies', shares: 'reposts and quotes' },
  facebook: { likes: 'reactions', comments: 'comments', shares: 'shares' },
  mastodon: { likes: 'favourites', comments: 'replies', shares: 'boosts' },
}
const DEFAULT_PART_WORDS: Record<Part, string> = { likes: 'likes', comments: 'comments', shares: 'shares' }

function conversationFormula(platform: string): string {
  const words = PART_WORDS[platform] ?? DEFAULT_PART_WORDS
  if (platform === 'x') {
    return `likes + ${CONVERSATION_WEIGHTS.x.comments}×replies + ${X_REPOST_WEIGHT}×reposts + ${X_QUOTE_WEIGHT}×quotes`
  }
  const w = CONVERSATION_WEIGHTS[platform] ?? { likes: 1, comments: 1, shares: 1 }
  const term = (part: Part) => (w[part] === 1 ? words[part] : `${w[part]}×${words[part]}`)
  return (['likes', 'comments', 'shares'] as const).map(term).join(' + ')
}

const FIELD_WORDS: Partial<Record<CumulativeMetricField, string>> = {
  watchTimeSeconds: 'total watch time',
  linkClicks: 'link clicks',
  profileVisits: 'profile visits',
}

function impressionsWord(platform: string): string {
  if (platform === 'pinterest') return 'impressions over the last 30 days'
  return platform === 'threads' || platform === 'tiktok' || platform === 'youtube' || platform === 'instagram' ? 'views' : 'impressions'
}

/**
 * The formula in one short phrase, for the AI reading `get_post_context`
 * (`performance.rankedByMeans`): "shares ÷ accounts reached".
 */
export function keyMetricFormula(platform: string, metric: KeyMetric): string {
  const per = (n: string, d: 'reach' | 'impressions') =>
    `(${n}) ÷ ${d === 'reach' ? 'people reached' : impressionsWord(platform)}`
  switch (metric) {
    case 'sharesPerReach':
      return 'shares ÷ people reached'
    case 'likesPerReach':
      return 'likes ÷ people reached'
    case 'conversation':
      return conversationFormula(platform)
    case 'conversationPerReach':
      return per(conversationFormula(platform), 'reach')
    case 'conversationPerView':
    case 'conversationPerImpression':
      return per(conversationFormula(platform), 'impressions')
    case 'engagementPerImpression':
      return per('likes + comments + shares', 'impressions')
    case 'engagement':
      return 'likes + comments + shares'
    case 'impressions':
      return impressionsWord(platform)
    case 'reach':
      return 'people reached'
    default:
      return FIELD_WORDS[metric] ?? metric
  }
}

/**
 * A key metric over many posts, as the analytics page's key-metric block
 * shows it: a rate pooled over the posts it counts (their numerators over
 * their denominators, the floor applied), a conversation score or a counter
 * summed. Null when no post measured it.
 */
export function keyMetricTotal(rows: readonly PerformanceRow[], metric: KeyMetric): number | null {
  if (!(metric in RATES)) {
    const score = metricScorer(metric, rows)
    let total: number | null = null
    for (const row of rows) {
      const v = score(row)
      if (v !== null) total = (total ?? 0) + v
    }
    return total
  }
  const { numerator, denominator } = RATES[metric as keyof typeof RATES]
  const score = metricScorer(metric, rows)
  let top = 0
  let bottom = 0
  for (const row of rows) {
    if (score(row) === null) continue
    const n = numerator === 'conversation' ? conversationOf(row) : numerator === 'engagement' ? row.engagement : cellValue(row, numerator)
    top += n ?? 0
    bottom += cellValue(row, denominator) ?? 0
  }
  return bottom > 0 ? top / bottom : null
}

/**
 * The same figure from a window's platform totals (the previous window's
 * summary, which has no per-post rows: a rate there is pooled without the
 * floor). Null when a part it needs was not measured.
 */
export function keyMetricFromTotals(
  platform: string,
  metric: KeyMetric,
  totals: Partial<Record<CumulativeMetricField, number | null>>,
  engagement: number | null,
): number | null {
  if (metric === 'engagement') return engagement
  const conversation = (): number | null => {
    const w = CONVERSATION_WEIGHTS[platform] ?? { likes: 1, comments: 1, shares: 1 }
    const { likes, comments, shares } = totals
    if (likes == null && comments == null && shares == null) return null
    // Totals cannot tell which posts had quotes read, so X uses its unsplit weight.
    return (likes ?? 0) * w.likes + (comments ?? 0) * w.comments + (shares ?? 0) * w.shares
  }
  if (metric === 'conversation') return conversation()
  if (!(metric in RATES)) return totals[metric as CumulativeMetricField] ?? null
  const { numerator, denominator } = RATES[metric as keyof typeof RATES]
  const d = totals[denominator]
  const n = numerator === 'conversation' ? conversation() : numerator === 'engagement' ? engagement : totals[numerator] ?? null
  return d && d > 0 && n !== null ? n / d : null
}
