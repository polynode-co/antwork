import type { ScheduledPost } from '@/types/database'
import { detectMediaTypeFromPath } from '@/lib/platforms/common/media-specs'
import { reachBasisFor } from '@/lib/metrics/capabilities'
import { supportsRate } from '@/lib/metrics/metric-model'
import { TIME_BANDS } from '@/lib/metrics/analytics-summary'

/**
 * Pulse and "What's working" for the workspace Home.
 *
 * Deterministic and computed from the posts the app already holds: each
 * published post carries its own latest metrics. No model writes any of this,
 * so it is always there, costs nothing, and cannot say something the numbers
 * do not. What a post is ABOUT is left to the user's own assistant; this only
 * reads what can be measured — when, which format, how long, what it
 * contains.
 */

const DAY = 86_400_000

export interface PostPerf {
  post: ScheduledPost
  at: Date
  impressions: number
  engagement: number
  /** Engagements per 100 reached, only where the platform's reach supports a rate. */
  rate: number | null
}

/** Published posts with whatever their platform reported. */
export function postPerformance(posts: ScheduledPost[]): PostPerf[] {
  const out: PostPerf[] = []
  for (const post of posts) {
    if (post.status !== 'published' || post.deletedAt || !post.platform) continue
    const at = new Date(post.publishedAt ?? post.scheduledFor)
    if (Number.isNaN(at.getTime())) continue
    const m = post.platformMetrics?.[post.platform]?.metrics
    const impressions = m?.impressions ?? 0
    const engagement = (m?.likes ?? 0) + (m?.comments ?? 0) + (m?.shares ?? 0)
    const rate =
      m && impressions > 0 && supportsRate(reachBasisFor(post.platform)) ? (engagement / impressions) * 100 : null
    out.push({ post, at, impressions, engagement, rate })
  }
  return out
}

/* -------------------------------------------------------------------------- */
/* Pulse                                                                       */
/* -------------------------------------------------------------------------- */

export interface PulseMetric {
  value: number
  previous: number
  /** One bar per bucket across the window, oldest first. */
  series: number[]
}

export interface Pulse {
  reached: PulseMetric
  engagements: PulseMetric
  posts: PulseMetric
  daysPosted: PulseMetric
  /** Platform with the largest share of reach, and that share (0–1). */
  topPlatform: { platform: string; share: number } | null
  /** Median engagement rate over the window, null when nothing was rateable. */
  medianRate: number | null
  /** Weekday (0 = Sunday) with the most posts in the window. */
  busiestWeekday: number | null
}

/**
 * The window is measured by publish date: "reached" is what the posts
 * published in the window have reached so far. Metrics are cumulative per
 * post, so that is the only reading that does not double-count.
 */
export function buildPulse(perf: PostPerf[], windowDays: number, now = Date.now()): Pulse {
  const start = now - windowDays * DAY
  const prevStart = start - windowDays * DAY
  const cur = perf.filter(p => p.at.getTime() >= start && p.at.getTime() <= now)
  const prev = perf.filter(p => p.at.getTime() >= prevStart && p.at.getTime() < start)

  const buckets = Math.min(windowDays, 15)
  const bucketMs = (windowDays * DAY) / buckets
  const seriesOf = (pick: (p: PostPerf) => number) => {
    const s = new Array(buckets).fill(0)
    for (const p of cur) {
      const i = Math.min(buckets - 1, Math.floor((p.at.getTime() - start) / bucketMs))
      s[i] += pick(p)
    }
    return s
  }
  const sum = (list: PostPerf[], pick: (p: PostPerf) => number) => list.reduce((a, p) => a + pick(p), 0)
  const days = (list: PostPerf[]) => new Set(list.map(p => p.at.toDateString())).size

  const daySeries = new Array(buckets).fill(0)
  const seen = new Set<string>()
  for (const p of cur) {
    const key = p.at.toDateString()
    if (seen.has(key)) continue
    seen.add(key)
    daySeries[Math.min(buckets - 1, Math.floor((p.at.getTime() - start) / bucketMs))] += 1
  }

  const byPlatform = new Map<string, number>()
  for (const p of cur) byPlatform.set(p.post.platform!, (byPlatform.get(p.post.platform!) ?? 0) + p.impressions)
  const totalReach = sum(cur, p => p.impressions)
  let topPlatform: Pulse['topPlatform'] = null
  if (totalReach > 0 && byPlatform.size > 1) {
    const [platform, value] = [...byPlatform.entries()].sort((a, b) => b[1] - a[1])[0]
    topPlatform = { platform, share: value / totalReach }
  }

  const weekdayCounts = new Array(7).fill(0)
  for (const p of cur) weekdayCounts[p.at.getDay()] += 1
  const maxCount = Math.max(...weekdayCounts)

  return {
    reached: { value: totalReach, previous: sum(prev, p => p.impressions), series: seriesOf(p => p.impressions) },
    engagements: { value: sum(cur, p => p.engagement), previous: sum(prev, p => p.engagement), series: seriesOf(p => p.engagement) },
    posts: { value: cur.length, previous: prev.length, series: seriesOf(() => 1) },
    daysPosted: { value: days(cur), previous: days(prev), series: daySeries },
    topPlatform,
    medianRate: median(cur.map(p => p.rate).filter((r): r is number => r !== null)),
    busiestWeekday: maxCount > 0 && cur.length >= 3 ? weekdayCounts.indexOf(maxCount) : null,
  }
}

/* -------------------------------------------------------------------------- */
/* What's working                                                              */
/* -------------------------------------------------------------------------- */

/** Posts per side before a comparison is allowed to speak. */
export const MIN_SIDE = 5
/** Smallest lift worth telling anyone about. */
export const MIN_LIFT = 1.3
/** Rated posts needed before the section stops saying "learning". */
export const MIN_RATED = 10
/** How far back the patterns look, independent of the Pulse window. */
export const PATTERN_DAYS = 90

export type PatternKind =
  | 'timeBand'
  | 'weekday'
  | 'video'
  | 'image'
  | 'textOnly'
  | 'short'
  | 'long'
  | 'number'
  | 'question'
  | 'noLink'
  | 'link'

export interface Pattern {
  kind: PatternKind
  /** How many times better the trait's median rate is than the rest's. */
  lift: number
  /** Posts with the trait / without it. */
  n: number
  rest: number
  /** For timeBand: the band's start hour. For weekday: 0 = Sunday. */
  value?: number
}

export type Working =
  | { state: 'learning'; rated: number; needed: number }
  | { state: 'none'; rated: number }
  | { state: 'patterns'; rated: number; patterns: Pattern[] }

const mediaKind = (post: ScheduledPost): 'video' | 'image' | 'none' => {
  const urls = post.content?.mediaUrls ?? []
  if (urls.length === 0) return 'none'
  const kinds = urls.map(u => detectMediaTypeFromPath(decodeURIComponent(u.split('?')[0])))
  return kinds.includes('video') ? 'video' : 'image'
}

const SHORT_CHARS = 280

/**
 * Each candidate splits the rated posts into "has the trait" and "the rest"
 * and compares their median engagement rates. Medians, so one viral post
 * cannot manufacture a pattern; a floor on both sides, so a pattern means
 * several posts agreeing. Opposite traits (short/long, link/noLink) are both
 * tried, and only the stronger direction survives.
 */
export function findPatterns(perf: PostPerf[], now = Date.now()): Working {
  const since = now - PATTERN_DAYS * DAY
  const rated = perf.filter(p => p.rate !== null && p.at.getTime() >= since)
  if (rated.length < MIN_RATED) return { state: 'learning', rated: rated.length, needed: MIN_RATED - rated.length }

  const candidates: Array<{ kind: PatternKind; test: (p: PostPerf) => boolean; value?: number }> = []
  for (const band of TIME_BANDS) {
    candidates.push({ kind: 'timeBand', value: band.startHour, test: p => p.at.getHours() >= band.startHour && p.at.getHours() < band.endHour })
  }
  for (let d = 0; d < 7; d++) candidates.push({ kind: 'weekday', value: d, test: p => p.at.getDay() === d })
  candidates.push(
    { kind: 'video', test: p => mediaKind(p.post) === 'video' },
    { kind: 'image', test: p => mediaKind(p.post) === 'image' },
    { kind: 'textOnly', test: p => mediaKind(p.post) === 'none' },
    { kind: 'short', test: p => (p.post.content?.text ?? '').length <= SHORT_CHARS },
    { kind: 'long', test: p => (p.post.content?.text ?? '').length > SHORT_CHARS },
    { kind: 'number', test: p => /\d{2,}|\d+%/.test(p.post.content?.text ?? '') },
    { kind: 'question', test: p => /\?\s*(\n|$)/.test(p.post.content?.text ?? '') },
    { kind: 'link', test: p => /https?:\/\/|\b[a-z0-9-]+\.(io|com|co|dev|app)\b/i.test(p.post.content?.text ?? '') },
    { kind: 'noLink', test: p => !/https?:\/\/|\b[a-z0-9-]+\.(io|com|co|dev|app)\b/i.test(p.post.content?.text ?? '') },
  )

  const found: Pattern[] = []
  for (const c of candidates) {
    const yes = rated.filter(c.test)
    const no = rated.filter(p => !c.test(p))
    if (yes.length < MIN_SIDE || no.length < MIN_SIDE) continue
    const a = median(yes.map(p => p.rate as number))
    const b = median(no.map(p => p.rate as number))
    if (a === null || b === null || b <= 0) continue
    const lift = a / b
    if (lift >= MIN_LIFT) found.push({ kind: c.kind, lift, n: yes.length, rest: no.length, value: c.value })
  }

  // One finding per family, the strongest: two time bands, or "short" and
  // "text only", saying overlapping things is noise.
  const family = (k: PatternKind) =>
    k === 'timeBand' ? 'time' : k === 'weekday' ? 'day' : k === 'video' || k === 'image' || k === 'textOnly' ? 'media' : k === 'short' || k === 'long' ? 'length' : k === 'link' || k === 'noLink' ? 'link' : k
  const best = new Map<string, Pattern>()
  for (const p of found.sort((x, y) => y.lift - x.lift)) {
    if (!best.has(family(p.kind))) best.set(family(p.kind), p)
  }
  const patterns = [...best.values()].slice(0, 3)
  return patterns.length ? { state: 'patterns', rated: rated.length, patterns } : { state: 'none', rated: rated.length }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
