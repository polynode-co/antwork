import type { ScheduledPost } from '@/types/database'
import { reachBasisFor } from '@/lib/metrics/capabilities'
import { supportsRate } from '@/lib/metrics/metric-model'

/**
 * Pulse for the workspace Home. ("What's working" was a second pattern
 * engine here; Home now uses the analytics findings, see `workspaceFindings`.)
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

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
