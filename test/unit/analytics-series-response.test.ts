import { outcomeTiles, seriesFromResponse } from '@/lib/metrics/analytics-overview'

describe('seriesFromResponse', () => {
  it('reads a body with no day lists as an empty series', () => {
    const series = seriesFromResponse({ accounts: [] })
    expect(series).toEqual({ days: [], previousDays: [], accounts: [], unavailable: [] })
  })

  it('reads an empty or missing body as an empty series', () => {
    expect(seriesFromResponse({})).toEqual({ days: [], previousDays: [], accounts: [], unavailable: [] })
    expect(seriesFromResponse(null)).toEqual({ days: [], previousDays: [], accounts: [], unavailable: [] })
  })

  it('keeps the lists a full body carries', () => {
    const body = { days: ['2026-12-01'], previousDays: ['2026-11-30'], accounts: [], unavailable: ['posts' as const] }
    expect(seriesFromResponse(body)).toEqual(body)
  })

  it('lets the outcome tiles be built for a workspace with nothing measured', () => {
    const series = seriesFromResponse({})
    expect(() =>
      outcomeTiles(series.accounts, { current: series.days.length, previous: series.previousDays.length }),
    ).not.toThrow()
  })
})
