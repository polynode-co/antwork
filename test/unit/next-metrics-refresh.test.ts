/** The analytics page's "next refresh": the next tick of the 6-hourly metrics job, in UTC. */
import { METRICS_CRON_HOURS_UTC, nextMetricsRefresh } from '@/lib/metrics/refresh-cadence'

describe('nextMetricsRefresh', () => {
  it('is the next 6-hour tick after now', () => {
    expect(nextMetricsRefresh(new Date('2026-11-17T13:05:00Z')).toISOString()).toBe('2026-11-17T18:00:00.000Z')
    expect(nextMetricsRefresh(new Date('2026-11-17T00:00:01Z')).toISOString()).toBe('2026-11-17T06:00:00.000Z')
  })

  it('never answers now itself, and rolls over to the next day after the last tick', () => {
    expect(nextMetricsRefresh(new Date('2026-11-17T12:00:00Z')).toISOString()).toBe('2026-11-17T18:00:00.000Z')
    expect(nextMetricsRefresh(new Date('2026-11-17T19:30:00Z')).toISOString()).toBe('2026-11-18T00:00:00.000Z')
    expect(nextMetricsRefresh(new Date('2026-12-31T23:59:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z')
  })

  it('matches the scheduler: every sixth hour', () => {
    expect(METRICS_CRON_HOURS_UTC).toEqual([0, 6, 12, 18])
  })
})
