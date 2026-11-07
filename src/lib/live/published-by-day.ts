import { getPlatformLogo } from '@/lib/platform-utils'
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs'
import { log } from '@/lib/log'
import { hogql, NOT_INTERNAL, queryConfig } from './posthog-query'
import { NETWORK_COLORS, type LiveRange, type PublishedByDay } from './published-by-day-types'

/**
 * `/live`'s chart data: every post published through Antwork (web, AI over
 * MCP, API), per UTC day and network, read from PostHog's `post_published`
 * (server-side, one per post that reached the network), internal accounts
 * excluded. Until 2026-11-07 it counted only posts made over MCP, when the
 * page was titled "Published by AI agents". The query reads twice the range,
 * so the window before gives `previousTotal`.
 *
 * Counts only: no ids, text, accounts or places. Cached per instance for
 * `CACHE_MS` per range.
 */

const CACHE_MS = 5 * 60_000

// PostHog's query API returns 100 rows unless the query sets a LIMIT; a row per
// day and network passes that within a month, and without it the newest days
// come back empty. 90 days x 13 networks stays far under 5,000.
const query = (days: number) => `
SELECT toString(toDate(timestamp)) AS d, properties.platform AS p, count() AS n
FROM events
WHERE event = 'post_published' AND ${NOT_INTERNAL}
  AND timestamp >= toStartOfDay(now()) - INTERVAL ${days * 2 - 1} DAY
GROUP BY d, p
ORDER BY d
LIMIT 5000`

function dayKeys(range: LiveRange, today = new Date()): string[] {
  const out: string[] = []
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  for (let i = range - 1; i >= 0; i--) out.push(new Date(end - i * 86_400_000).toISOString().slice(0, 10))
  return out
}

/** Rows `[date, platform, count]` into the full range, empty days kept, networks ranked. */
export function toPublishedByDay(rows: unknown[][], range: LiveRange, today = new Date(), sample = false): PublishedByDay {
  const keys = dayKeys(range, today)
  const byDay = new Map(keys.map((k) => [k, {} as Record<string, number>]))
  const totals = new Map<string, number>()
  // The window before this one, same length, for the "vs previous" figure.
  const previousKeys = new Set(dayKeys(range, new Date(Date.parse(`${keys[0]}T00:00:00Z`) - 86_400_000)))
  let previousTotal = 0
  for (const [d, p, n] of rows) {
    const counts = byDay.get(String(d))
    const platform = typeof p === 'string' ? p : null
    const count = Number(n) || 0
    if (!platform || count <= 0 || !NETWORK_COLORS[platform]) continue
    if (!counts) {
      if (previousKeys.has(String(d))) previousTotal += count
      continue
    }
    counts[platform] = (counts[platform] ?? 0) + count
    totals.set(platform, (totals.get(platform) ?? 0) + count)
  }
  const networks = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, total]) => ({
      id,
      name: getPlatformSpecs(id)?.displayName || id,
      logo: getPlatformLogo(id) ?? '',
      color: NETWORK_COLORS[id],
      total,
    }))
  return {
    range,
    days: keys.map((date) => ({ date, counts: byDay.get(date)! })),
    networks,
    total: networks.reduce((a, n) => a + n.total, 0),
    previousTotal,
    generatedAt: new Date().toISOString(),
    sample,
  }
}

/** Development without a key: a made-up, steadily growing month, labelled `sample`. */
function sampleRows(range: LiveRange): unknown[][] {
  const base: [string, number][] = [['instagram', 14], ['threads', 13], ['x', 9], ['facebook', 4], ['youtube', 3], ['tiktok', 1.5], ['linkedin', 1.3]]
  const keys = dayKeys(range)
  return keys.flatMap((d, i) => {
    const growth = 1 + (i / keys.length) * 1.2
    const weekend = [0, 6].includes(new Date(d).getUTCDay()) ? 0.65 : 1
    return base.map(([p, b], j) => [d, p, Math.round(b * growth * weekend * (0.8 + ((i * 7 + j * 13) % 10) / 25))])
  })
}

const cache = new Map<LiveRange, { at: number; data: PublishedByDay }>()

/** The chart for `range`, or null when there is nothing honest to show. */
export async function getPublishedByDay(range: LiveRange): Promise<PublishedByDay | null> {
  const hit = cache.get(range)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data
  const config = queryConfig()
  if (!config) {
    return process.env.NODE_ENV === 'production' ? null : toPublishedByDay(sampleRows(range), range, new Date(), true)
  }
  try {
    const data = toPublishedByDay(await hogql(config, query(range), 'live-published-by-day'), range)
    cache.set(range, { at: Date.now(), data })
    return data
  } catch (error) {
    // error-reporting: log-only — PostHog's API (a third party) slow or down:
    // the last cached chart stands in, or the page says the data is unavailable.
    log.warn('live chart query failed', { event: 'live_chart_failed', range, error: error instanceof Error ? error.message : String(error) })
    return hit?.data ?? null
  }
}
