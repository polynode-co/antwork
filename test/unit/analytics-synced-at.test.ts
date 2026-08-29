/**
 * The analytics header's "Synced" badge names when the numbers were last read.
 *
 * It used to name the OLDEST read instead. That is not a sync time, and it
 * cannot behave like one: the refresh cron queries only posts published inside
 * its `maxAgeDays` window (30 days), so a post's `fetchedAt` freezes for good
 * once it ages out. The analytics page defaults to a 90-day range, so the badge
 * was pinned to a frozen post and never moved — on prd it read 87 days stale
 * while the cron had refreshed at 06:00 that morning.
 */

import { buildMetricCells } from '@/lib/metrics/build-cells'
import { summarise, type PerformanceRow } from '@/lib/metrics/performance'

const FRESH = '2026-08-29T06:00:49.000Z'
const FROZEN = '2026-07-01T18:00:06.000Z'

const row = (over: Partial<PerformanceRow>): PerformanceRow => ({
  postId: 'p',
  platform: 'linkedin',
  text: '',
  publishedAt: null,
  metrics: {} as PerformanceRow['metrics'],
  engagement: null,
  rate: null,
  degraded: [],
  ...over,
})

/** A row as the page really builds one: cells derived from a stored read. */
const rowAt = (
  postId: string,
  fetchedAt: string,
  platform = 'linkedin',
  variant?: Parameters<typeof buildMetricCells>[2],
): PerformanceRow =>
  row({
    postId,
    platform,
    metrics: buildMetricCells(
      platform,
      { fetchedAt: new Date(fetchedAt), metrics: { impressions: 10, likes: 2 } } as never,
      variant,
    ),
  })

describe('summarise staleness stamps', () => {
  it('reports the newest read as syncedAt, not the oldest', () => {
    // The regression, in the shape prd actually had: one post still inside the
    // refresh window and one frozen after ageing out of it.
    const [linkedin] = summarise([rowAt('fresh', FRESH), rowAt('frozen', FROZEN)])

    expect(linkedin.syncedAt).toBe(FRESH)
    expect(linkedin.oldestAsOf).toBe(FROZEN)
  })

  it('keeps both stamps when every post was read at the same time', () => {
    const [linkedin] = summarise([rowAt('a', FRESH), rowAt('b', FRESH)])

    expect(linkedin.syncedAt).toBe(FRESH)
    expect(linkedin.oldestAsOf).toBe(FRESH)
  })

  it('stamps a platform whose impressions are unsupported', () => {
    // Keying on `impressions.asOf` alone made these platforms contribute
    // nothing: the impressions cell is `unsupported` and carries no stamp, so
    // Facebook page posts and `x:basic` reported neither a sync time nor any
    // staleness. Every other cell on the same row carries the same `fetchedAt`.
    const [facebook] = summarise([rowAt('fb', FRESH, 'facebook', 'facebook:page_post')])

    expect(facebook.totals).toBeDefined()
    expect(facebook.syncedAt).toBe(FRESH)
    expect(facebook.oldestAsOf).toBe(FRESH)
  })

  it('reports null for a platform with no successful read at all', () => {
    // `buildMetricCells` with no stored read: every cell is `never_fetched` or
    // `unsupported`, and neither carries a stamp.
    const [linkedin] = summarise([
      row({ postId: 'never', metrics: buildMetricCells('linkedin', undefined) }),
    ])

    expect(linkedin.syncedAt).toBeNull()
    expect(linkedin.oldestAsOf).toBeNull()
  })
})
