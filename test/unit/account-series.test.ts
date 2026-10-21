jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }))
jest.mock('@/lib/metrics/platform-daily', () => ({ loadPlatformDaily: jest.fn() }))
jest.mock('@/lib/platforms/followers', () => ({ staticFollowerReading: () => null }))

import {
  accumulateDeltas,
  assembleSeries,
  followerGains,
  previousWindow,
  type SnapshotReading,
} from '@/lib/metrics/account-series'
import type { FollowerSnapshotRow } from '@/lib/metrics/follower-series'

/**
 * What each account earned per day. The rules the old engagement chart learned
 * the hard way, now per account and per counter.
 */

const reading = (over: Partial<SnapshotReading>): SnapshotReading => ({
  postId: 'p1',
  accountId: 'a',
  platform: 'instagram',
  date: '2026-10-01',
  ...over,
})

const day = (deltas: ReturnType<typeof accumulateDeltas>, field: string, date: string) =>
  deltas.get('a')?.get(field as never)?.get(date)

describe('accumulateDeltas', () => {
  it('diffs consecutive readings and books the gap on the day observed', () => {
    const deltas = accumulateDeltas(
      [
        reading({ date: '2026-10-01', saves: 2 }),
        reading({ date: '2026-10-04', saves: 9 }),
      ],
      '2026-09-01',
    )
    expect(day(deltas, 'saves', '2026-10-01')).toBeUndefined()
    expect(day(deltas, 'saves', '2026-10-04')).toBe(7)
  })

  it("diffs a post's publish-day reading against zero, and only that one", () => {
    const fromZero = accumulateDeltas([reading({ ageDays: 0, likes: 3 })], '2026-09-01')
    expect(day(fromZero, 'likes', '2026-10-01')).toBe(3)
    // A series that opens mid-life earned things before its first reading.
    const midLife = accumulateDeltas([reading({ ageDays: 6, likes: 3 })], '2026-09-01')
    expect(day(midLife, 'likes', '2026-10-01')).toBeUndefined()
  })

  it('gives a degraded, rebased or newly collected field no delta', () => {
    const deltas = accumulateDeltas(
      [
        reading({ date: '2026-10-01', likes: 5, impressions: 100 }),
        reading({ date: '2026-10-02', likes: 5, impressions: 100, linkClicks: 40, degradedFields: ['likes'], rebasedFields: ['impressions'] }),
      ],
      '2026-09-01',
    )
    expect(day(deltas, 'likes', '2026-10-02')).toBeUndefined()
    expect(day(deltas, 'impressions', '2026-10-02')).toBeUndefined()
    // Link clicks first appeared today: 40 is a lifetime, not a day.
    expect(day(deltas, 'linkClicks', '2026-10-02')).toBeUndefined()
  })

  it('clamps a decrease to zero and sums posts of one account', () => {
    const deltas = accumulateDeltas(
      [
        reading({ date: '2026-10-01', likes: 5 }),
        reading({ date: '2026-10-02', likes: 4 }),
        reading({ postId: 'p2', date: '2026-10-01', likes: 1 }),
        reading({ postId: 'p2', date: '2026-10-02', likes: 3 }),
      ],
      '2026-09-01',
    )
    expect(day(deltas, 'likes', '2026-10-02')).toBe(2)
  })

  it('skips frozen rows for a platform the post no longer publishes to, and days before the window', () => {
    const deltas = accumulateDeltas(
      [
        reading({ date: '2026-10-01', likes: 1, isBoundPlatform: false }),
        reading({ date: '2026-10-02', likes: 9, isBoundPlatform: false }),
        reading({ postId: 'p2', date: '2026-08-01', ageDays: 0, likes: 4 }),
      ],
      '2026-09-01',
    )
    expect(deltas.size).toBe(0)
  })
})

describe('followerGains', () => {
  const row = (date: string, followers: number | null, state: FollowerSnapshotRow['state'] = 'measured'): FollowerSnapshotRow => ({
    accountId: 'a',
    date,
    followers,
    state,
  })

  it('books the change between two counts on the later day, gaps included', () => {
    const gains = followerGains([row('2026-10-05', 120), row('2026-10-01', 100), row('2026-10-02', 98)], '2026-09-01')
    expect([...gains.entries()]).toEqual([
      ['2026-10-02', -2],
      ['2026-10-05', 22],
    ])
  })

  it('ignores days the count was not measured', () => {
    const gains = followerGains([row('2026-10-01', 100), row('2026-10-02', null, 'unavailable' as never), row('2026-10-03', 104)], '2026-09-01')
    expect([...gains.entries()]).toEqual([['2026-10-03', 4]])
  })
})

describe('assembleSeries', () => {
  it('aligns both windows and lets the platform figure replace the estimate from its first day', () => {
    expect(previousWindow('2026-10-04', '2026-10-06')).toEqual({ fromKey: '2026-10-01', toKey: '2026-10-03' })
    const out = assembleSeries({
      window: { fromKey: '2026-10-04', toKey: '2026-10-06' },
      accounts: [{ id: 'a', platform: 'linkedin', accountName: 'A', accountHandle: 'a', isActive: true }],
      deltas: new Map([
        ['a', new Map([['impressions', new Map([['2026-10-02', 10], ['2026-10-04', 11], ['2026-10-05', 12]])]])],
      ]) as never,
      followerRows: new Map(),
      platformDaily: [{ accountId: 'a', platform: 'linkedin', series: new Map([['2026-10-05', 500], ['2026-10-06', 600]]) }],
      exactFrom: new Map([['a', '2026-10-05']]),
    })
    expect(out.days).toEqual(['2026-10-04', '2026-10-05', '2026-10-06'])
    expect(out.previousDays).toEqual(['2026-10-01', '2026-10-02', '2026-10-03'])
    const account = out.accounts[0]
    expect(account.exact).toEqual({ field: 'impressions', fromKey: '2026-10-05' })
    // Before the platform answers: the estimate. From then on: the platform.
    expect(account.metrics.impressions).toEqual({ current: [11, 500, 600], previous: [null, 10, null] })
    expect(account.followerGains).toEqual({ current: [null, null, null], previous: [null, null, null] })
  })

  it('leaves out a disconnected account with nothing to show', () => {
    const out = assembleSeries({
      window: { fromKey: '2026-10-04', toKey: '2026-10-04' },
      accounts: [{ id: 'gone', platform: 'x', accountName: '', accountHandle: '', isActive: false }],
      deltas: new Map(),
      followerRows: new Map(),
      platformDaily: [],
      exactFrom: new Map(),
    })
    expect(out.accounts).toEqual([])
  })
})
