import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'
import type { PerformanceRow } from './performance'

/**
 * What "performed" means on each network, best signal first.
 *
 * A mirror of `RANKING` in `src/lib/posts/post-context.ts` (MCP's drafting context),
 * which is what `get_post_context` ranks an account's posts by before a draft.
 * The analytics page judges each account by the same metric so the page and
 * the agent agree about which post worked; `key-metric.test.ts` pins the two
 * tables together.
 *
 * `engagement` is likes + comments + shares as the read model computes it.
 */
export type KeyMetric = CumulativeMetricField | 'engagement'

export const KEY_METRIC_RANKING: Record<string, readonly KeyMetric[]> = {
  // Saves and shares are Instagram's distribution signals; follows is growth.
  instagram: ['saves', 'shares', 'follows', 'engagement'],
  // A pin's job is the click to the destination site.
  pinterest: ['linkClicks', 'saves', 'impressions'],
  youtube: ['watchTimeSeconds', 'follows', 'impressions'],
  tiktok: ['impressions', 'shares', 'engagement'],
  linkedin: ['engagement', 'linkClicks', 'impressions'],
  x: ['engagement', 'linkClicks', 'impressions'],
  facebook: ['engagement', 'linkClicks', 'reach'],
  threads: ['engagement', 'impressions'],
  // No views or impressions exist on Bluesky; likes, replies and reposts are all there is.
  bluesky: ['engagement'],
  // Mastodon has no views either: favourites, replies and boosts.
  mastodon: ['engagement'],
}

/** A ranking needs something to compare against, the same floor as the agent's. */
export const MIN_RANKED = 2

/** One row's value for a key metric, or null when it was not measured. */
export function rowMetricValue(row: PerformanceRow, metric: KeyMetric): number | null {
  if (metric === 'engagement') return row.engagement
  const cell = row.metrics[metric]
  return cell?.state === 'measured' && typeof cell.value === 'number' ? cell.value : null
}

/**
 * The metric an account is judged by: the first in its network's ranking that
 * was measured on at least `MIN_RANKED` of its posts. Null when none was,
 * which the page shows as a dash rather than falling back to some other
 * number the network does not care about.
 */
export function keyMetricFor(platform: string, rows: PerformanceRow[]): KeyMetric | null {
  for (const metric of KEY_METRIC_RANKING[platform] ?? ['engagement']) {
    const measured = rows.filter((row) => rowMetricValue(row, metric) !== null).length
    if (measured >= MIN_RANKED) return metric
  }
  return null
}

/** The network's preferred metric before any data: what the column is about. */
export function preferredKeyMetric(platform: string): KeyMetric {
  return (KEY_METRIC_RANKING[platform] ?? ['engagement'])[0]
}
