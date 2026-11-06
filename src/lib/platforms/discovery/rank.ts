import { KEY_METRIC_RANKING } from '@/lib/metrics/key-metric'
import { lengthBucket } from '@/lib/metrics/analytics-summary'
import type { DiscoveredPost, DiscoveredTraits, RawDiscoveredPost, ScoreBasis } from './types'

/**
 * Ranking other people's posts by how far each beat its baseline, not by raw
 * likes: a big account's ordinary post would otherwise bury a small account's
 * breakout, and the breakout is what the user's AI should study.
 *
 * The signal is the network's own priority (`KEY_METRIC_RANKING`, the table
 * `get_post_context` ranks by), reduced to what a stranger's post shows:
 * engagement on X, Bluesky and Mastodon; views on YouTube, whose watch time
 * and follows are private to the channel.
 */

const PUBLIC_SIGNALS = new Set(['engagement', 'impressions'])

/** The public signal a network is ranked by. */
export function signalMetric(platform: string): 'engagement' | 'impressions' {
  const ranking = KEY_METRIC_RANKING[platform] ?? ['engagement']
  const metric = ranking.find((m) => PUBLIC_SIGNALS.has(m))
  return metric === 'impressions' ? 'impressions' : 'engagement'
}

export function signalOf(platform: string, post: RawDiscoveredPost): number {
  const m = post.metrics
  if (signalMetric(platform) === 'impressions') return m.views ?? 0
  return (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.quotes ?? 0) + (m.bookmarks ?? 0)
}

const LINK = /https?:\/\/|www\./i

/** What the AI compares across outliers: the same length buckets as `sharedTraits`. */
export function traitsOf(text: string): DiscoveredTraits {
  const firstLine = (text.split('\n').find((line) => line.trim()) ?? '').trim()
  return {
    length: lengthBucket([...text].length),
    firstLine: [...firstLine].slice(0, 140).join(''),
    hashtags: (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length,
    hasLink: LINK.test(text),
    hasQuestion: text.includes('?') || text.includes('¿'),
  }
}

function median(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Score and sort. A `handle` read compares the author with themself; a search
 * compares engagement per follower when every author's followers are known,
 * and the raw signal otherwise. A zero median (a set where most posts got
 * nothing) falls back to the mean, so a post with any traction still stands out.
 */
export function rankDiscovered(
  platform: string,
  posts: RawDiscoveredPost[],
  source: 'search' | 'account',
): { posts: DiscoveredPost[]; scoreBasis: ScoreBasis } {
  const signals = posts.map((p) => signalOf(platform, p))
  const byFollowers = source === 'search' && posts.length > 0 && posts.every((p) => (p.author.followers ?? 0) > 0)
  const scoreBasis: ScoreBasis = source === 'account' ? 'author' : byFollowers ? 'followers' : 'set'
  const values = byFollowers ? signals.map((s, i) => s / (posts[i].author.followers as number)) : signals
  const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0
  const baseline = median(values) || mean || 1

  const ranked = posts
    .map((p, i) => ({
      ...p,
      signal: signals[i],
      outlierScore: round2(values[i] / baseline),
      traits: traitsOf(p.text),
    }))
    // A stable sort: ties keep the network's own order.
    .sort((a, b) => b.outlierScore - a.outlierScore || b.signal - a.signal)
  return { posts: ranked, scoreBasis }
}
