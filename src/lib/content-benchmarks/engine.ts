import type { ScheduledPost } from '@/types/database'
import { localSlot, median } from '@/lib/best-times/engine'
import { reachBasisFor } from '@/lib/metrics/capabilities'
import { supportsRate, type ReachBasis } from '@/lib/metrics/metric-model'
import { detectMediaTypeFromPath } from '@/lib/platforms/common/media-specs'
import { threadPartsFor } from '@/lib/platforms/common/thread-chain'

/**
 * Anonymised content benchmarks: what a typical post gets, per platform, split
 * by format, length, posting hour and weekday, and media vs none. Written for
 * data-led blog posts, so every number has to be safe to print.
 *
 * Privacy, enforced here and pinned by content-benchmarks.test.ts:
 * - a group is published only when at least MIN_ACCOUNTS distinct accounts
 *   posted in it, and each metric only when that many accounts reported it;
 * - the output carries no account, workspace, post or user id, no text and no
 *   URL: only the platform, the split, counts and the statistics;
 * - internal accounts never reach this function (`loadBenchmarkPool`).
 *
 * One vote per account: each account's posts in a group are reduced to that
 * account's median first, and the median and p75 are taken over those. So one
 * prolific account cannot make a platform's benchmark its own, and the p75 is
 * "the account a quarter of the way from the top", not one account's best week.
 *
 * Read the medians as "the typical account's typical post".
 */

/** Distinct accounts a group (and each metric in it) needs before it is published. */
export const MIN_ACCOUNTS = 30
/** How far back posts are read. */
export const WINDOW_DAYS = 90

export type Format = 'text' | 'image' | 'video' | 'carousel' | 'thread'
export type Dimension = 'all' | 'format' | 'length' | 'hour' | 'weekday' | 'media'

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
/** Platforms whose every post is a video. */
const VIDEO_PLATFORMS = new Set(['tiktok', 'youtube'])

/** Character-count buckets of the post's text (the first part, for a thread). */
export function lengthBucket(text: string): string {
  const n = Array.from(text.trim()).length
  if (n < 100) return 'under_100'
  if (n < 300) return '100_299'
  if (n < 1000) return '300_999'
  return '1000_plus'
}

/**
 * A post's format, from what it carries. A PDF counts as a carousel: LinkedIn,
 * the one network that takes one, shows it as a swipeable document.
 */
export function formatOf(post: ScheduledPost): Format {
  if (threadPartsFor(post.platformMetadata, post.accountId).length > 0) return 'thread'
  const media = post.content?.mediaUrls?.filter(Boolean) ?? []
  if (post.platform && VIDEO_PLATFORMS.has(post.platform)) return 'video'
  if (media.length === 0) return 'text'
  if (media.length > 1) return 'carousel'
  const kind = detectMediaTypeFromPath(media[0].split('?')[0])
  if (kind === 'video') return 'video'
  if (kind === 'document') return 'carousel'
  return 'image'
}

/** One post, reduced to what the benchmark may see. */
export interface BenchmarkSample {
  /** Used only to count distinct accounts and to give each one vote; never output. */
  accountKey: string
  platform: string
  format: Format
  length: string
  hour: number
  weekday: (typeof WEEKDAYS)[number]
  hasMedia: boolean
  views: number | null
  reach: number | null
  engagementRate: number | null
}

/**
 * A published post as a sample, or null when it says nothing: not published,
 * deleted, no platform or account, outside the window, or no metrics read yet.
 * Times are read in `timezone`, the workspace's.
 */
export function sampleOf(post: ScheduledPost, timezone: string, since: Date): BenchmarkSample | null {
  if (post.status !== 'published' || post.deletedAt || !post.platform || !post.accountId) return null
  const at = post.publishedAt ? new Date(post.publishedAt) : null
  if (!at || Number.isNaN(at.getTime()) || at < since) return null
  const pm = post.platformMetrics?.[post.platform]
  const m = pm?.metrics
  if (!m) return null

  // What the reach-family number counts on this read. Only reads on the
  // platform's own basis count, so a platform's numbers are one quantity
  // (an X read without non-public scope counts something else).
  const platformBasis = reachBasisFor(post.platform)
  const readBasis: ReachBasis | undefined = pm.basis?.impressions ?? platformBasis
  const onBasis = readBasis !== undefined && readBasis === platformBasis
  const impressions = typeof m.impressions === 'number' && m.impressions > 0 ? m.impressions : null

  const views = onBasis && impressions !== null && (readBasis === 'impressions' || readBasis === 'views') ? impressions : null
  const reach =
    typeof m.reach === 'number' && m.reach > 0 ? m.reach : onBasis && readBasis === 'reach' ? impressions : null
  const engagement = (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0)
  const engagementRate = onBasis && impressions !== null && supportsRate(readBasis) ? (engagement / impressions) * 100 : null
  if (views === null && reach === null && engagementRate === null) return null

  const format = formatOf(post)
  const slot = localSlot(at, timezone)
  return {
    accountKey: post.accountId,
    platform: post.platform,
    format,
    length: lengthBucket(post.content?.text ?? ''),
    hour: slot.hour,
    weekday: WEEKDAYS[slot.day] ?? 'mon',
    hasMedia: VIDEO_PLATFORMS.has(post.platform) || (post.content?.mediaUrls?.filter(Boolean).length ?? 0) > 0,
    views,
    reach,
    engagementRate,
  }
}

/** The p-quantile (0-1) by linear interpolation between closest ranks. */
export function quantile(values: number[], q: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export interface MetricStats {
  median: number
  p75: number
  /** Accounts that reported this metric in the group. */
  accounts: number
}

/** One published group. Holds no id, text or URL by construction. */
export interface BenchmarkGroup {
  platform: string
  dimension: Dimension
  /** The split's value: a format, a length bucket, an hour "0"-"23", a weekday, `media` / `no_media`, or `all`. */
  value: string
  accounts: number
  posts: number
  /** What the platform's views number counts (`impressions` or `views`). */
  viewsBasis: ReachBasis | null
  views: MetricStats | null
  reach: MetricStats | null
  /** Engagements (likes + comments + shares) per 100 of the platform's reach-family number. */
  engagementRate: MetricStats | null
}

export interface BenchmarkResult {
  groups: BenchmarkGroup[]
  /** Groups seen but held back by the account floor. */
  dropped: number
  posts: number
  accounts: number
}

function keysOf(s: BenchmarkSample): Array<[Dimension, string]> {
  return [
    ['all', 'all'],
    ['format', s.format],
    ['length', s.length],
    ['hour', String(s.hour)],
    ['weekday', s.weekday],
    ['media', s.hasMedia ? 'media' : 'no_media'],
  ]
}

function stats(byAccount: Map<string, number[]>, round: (n: number) => number): MetricStats | null {
  const votes: number[] = []
  for (const values of byAccount.values()) {
    const m = median(values)
    if (m !== null) votes.push(m)
  }
  if (votes.length < MIN_ACCOUNTS) return null
  return { median: round(quantile(votes, 0.5) as number), p75: round(quantile(votes, 0.75) as number), accounts: votes.length }
}

const whole = (n: number) => Math.round(n)
const twoDecimals = (n: number) => Math.round(n * 100) / 100

/** Pool the samples into published groups, dropping every group under the floor. */
export function computeContentBenchmarks(samples: BenchmarkSample[]): BenchmarkResult {
  interface Acc {
    platform: string
    dimension: Dimension
    value: string
    posts: number
    accounts: Set<string>
    views: Map<string, number[]>
    reach: Map<string, number[]>
    rate: Map<string, number[]>
  }
  const groups = new Map<string, Acc>()
  const push = (map: Map<string, number[]>, key: string, value: number | null) => {
    if (value === null) return
    const list = map.get(key)
    if (list) list.push(value)
    else map.set(key, [value])
  }
  const accounts = new Set<string>()

  for (const s of samples) {
    accounts.add(s.accountKey)
    for (const [dimension, value] of keysOf(s)) {
      const id = `${s.platform}|${dimension}|${value}`
      let g = groups.get(id)
      if (!g) {
        g = { platform: s.platform, dimension, value, posts: 0, accounts: new Set(), views: new Map(), reach: new Map(), rate: new Map() }
        groups.set(id, g)
      }
      g.posts++
      g.accounts.add(s.accountKey)
      push(g.views, s.accountKey, s.views)
      push(g.reach, s.accountKey, s.reach)
      push(g.rate, s.accountKey, s.engagementRate)
    }
  }

  const out: BenchmarkGroup[] = []
  let dropped = 0
  for (const g of groups.values()) {
    const views = g.accounts.size >= MIN_ACCOUNTS ? stats(g.views, whole) : null
    const reach = g.accounts.size >= MIN_ACCOUNTS ? stats(g.reach, whole) : null
    const engagementRate = g.accounts.size >= MIN_ACCOUNTS ? stats(g.rate, twoDecimals) : null
    if (!views && !reach && !engagementRate) {
      dropped++
      continue
    }
    const basis = reachBasisFor(g.platform)
    out.push({
      platform: g.platform,
      dimension: g.dimension,
      value: g.value,
      accounts: g.accounts.size,
      posts: g.posts,
      viewsBasis: views && (basis === 'impressions' || basis === 'views') ? basis : null,
      views,
      reach,
      engagementRate,
    })
  }
  out.sort((a, b) => `${a.platform}|${a.dimension}|${a.value}`.localeCompare(`${b.platform}|${b.dimension}|${b.value}`))
  return { groups: out, dropped, posts: samples.length, accounts: accounts.size }
}
