/**
 * `/live`'s chart data: every day of the range present (empty ones too),
 * unknown networks dropped, networks ranked by total.
 */
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { toPublishedByDay } from '@/lib/live/published-by-day'

const today = new Date(Date.UTC(2026, 10, 4, 15))

it('fills the whole range, oldest first, keeping empty days', () => {
  const data = toPublishedByDay([['2026-11-04', 'instagram', 3]], 7, today)
  expect(data.days.map((d) => d.date)).toEqual(['2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'])
  expect(data.days[0].counts).toEqual({})
  expect(data.total).toBe(3)
})

it('ranks networks by total and drops rows it cannot place', () => {
  const data = toPublishedByDay(
    [
      ['2026-11-03', 'threads', 5],
      ['2026-11-04', 'instagram', 2],
      ['2026-11-04', 'threads', 1],
      ['2026-11-04', 'myspace', 9],
      ['2025-01-01', 'x', 4],
      ['2026-11-04', null, 7],
    ],
    7,
    today,
  )
  expect(data.networks.map((n) => [n.id, n.total])).toEqual([['threads', 6], ['instagram', 2]])
  expect(data.networks[0].logo).toMatch(/^\//)
  expect(data.total).toBe(8)
  expect(data.sample).toBe(false)
})

it('totals the window just before the range for the "vs previous" figure, not older days', () => {
  const data = toPublishedByDay(
    [
      ['2026-11-04', 'instagram', 10],
      ['2026-10-28', 'instagram', 4],
      ['2026-10-22', 'x', 3],
      ['2026-10-21', 'x', 50],
    ],
    7,
    today,
  )
  expect(data.total).toBe(10)
  expect(data.previousTotal).toBe(7)
  expect(data.days[0].counts).toEqual({})
})
