import { KEY_METRIC_RANKING, type KeyMetric } from '@/lib/metrics/key-metric'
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

/**
 * What each key metric comes down to on a stranger's post. A rate's
 * denominator (reach, impressions) is private to the author, and the
 * conversation weights need replies told apart from reposts on every network,
 * so the likes / replies / reshares a post shows publicly stand in for all of
 * them; views stand in for views.
 */
const PUBLIC_SIGNAL: Partial<Record<KeyMetric, 'engagement' | 'impressions'>> = {
  engagement: 'engagement',
  conversation: 'engagement',
  conversationPerReach: 'engagement',
  conversationPerView: 'engagement',
  conversationPerImpression: 'engagement',
  engagementPerImpression: 'engagement',
  sharesPerReach: 'engagement',
  likesPerReach: 'engagement',
  impressions: 'impressions',
}

/** The public signal a network is ranked by. */
export function signalMetric(platform: string): 'engagement' | 'impressions' {
  const ranking = KEY_METRIC_RANKING[platform] ?? []
  const metric = ranking.find((m) => PUBLIC_SIGNAL[m])
  return metric ? (PUBLIC_SIGNAL[metric] as 'engagement' | 'impressions') : 'engagement'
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
 * The smallest audience a post is measured against. Without it a 3-subscriber
 * YouTube channel's 23 views scored 74x the set (dev test, 2026-11-06): per
 * follower, any tiny account "goes viral" on numbers nobody would study. A
 * post has to beat what an account of at least this size would get.
 */
export const FOLLOWER_FLOOR: Record<string, number> = {
  youtube: 1000,
  x: 500,
  bluesky: 200,
  mastodon: 100,
}
const DEFAULT_FOLLOWER_FLOOR = 200

/**
 * The longest text a discovered post carries back, like `get_post_context`'s
 * recent posts: a YouTube description runs to thousands of characters of
 * links and chapters, which cost the assistant tokens and teach it nothing
 * about the hook. Traits are read from the full text first.
 */
export const DISCOVERED_TEXT_MAX = 600

function clipText(text: string): string {
  const chars = [...text]
  return chars.length <= DISCOVERED_TEXT_MAX ? text : `${chars.slice(0, DISCOVERED_TEXT_MAX).join('').trimEnd()}…`
}

/**
 * Score and sort. A `handle` read compares the author with themself; a search
 * compares engagement per follower when at least half the authors' follower
 * counts are known (a hidden count, e.g. a YouTube channel that hides its
 * subscribers, is given the set's median count), and the raw signal otherwise.
 * Requiring every count let one hidden channel switch a whole YouTube search
 * back to raw views, so big channels won (dev test, 2026-11-06). A zero median
 * (a set where most posts got nothing) falls back to the mean, so a post with
 * any traction still stands out.
 */
export function rankDiscovered(
  platform: string,
  posts: RawDiscoveredPost[],
  source: 'search' | 'account',
): { posts: DiscoveredPost[]; scoreBasis: ScoreBasis } {
  const signals = posts.map((p) => signalOf(platform, p))
  const known = posts.map((p) => p.author.followers ?? 0).filter((f) => f > 0)
  const byFollowers = source === 'search' && posts.length > 0 && known.length * 2 >= posts.length
  const scoreBasis: ScoreBasis = source === 'account' ? 'author' : byFollowers ? 'followers' : 'set'
  const typicalFollowers = median(known) || 1
  const floor = FOLLOWER_FLOOR[platform] ?? DEFAULT_FOLLOWER_FLOOR
  const audience = (followers: number | null | undefined) =>
    Math.max((followers ?? 0) > 0 ? (followers as number) : typicalFollowers, floor)
  const values = byFollowers ? signals.map((s, i) => s / audience(posts[i].author.followers)) : signals
  const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0
  const baseline = median(values) || mean || 1

  const ranked = posts
    .map((p, i) => ({
      ...p,
      text: clipText(p.text),
      signal: signals[i],
      outlierScore: round2(values[i] / baseline),
      traits: traitsOf(p.text),
    }))
    // A stable sort: ties keep the network's own order.
    .sort((a, b) => b.outlierScore - a.outlierScore || b.signal - a.signal)
  return { posts: ranked, scoreBasis }
}
