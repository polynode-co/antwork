import { bestTimesForAccount, localSlot } from '@/lib/best-times/engine'
import { suggestedTimesFromBest } from '@/lib/compose/suggested-times'
import type { ScheduledPost } from '@/types/database'

const post = (iso: string, impressions: number, likes: number, accountId = 'acc'): ScheduledPost =>
  ({
    id: `${iso}-${accountId}`,
    status: 'published',
    platform: 'x',
    accountId,
    publishedAt: new Date(iso),
    scheduledFor: new Date(iso),
    platformMetrics: { x: { metrics: { impressions, likes, comments: 0, shares: 0 }, fetchedAt: new Date() } },
  }) as unknown as ScheduledPost

describe('best times engine', () => {
  it('reads an instant in the given timezone (Monday = 0)', () => {
    expect(localSlot(new Date('2026-10-19T07:30:00Z'), 'Europe/Madrid')).toEqual({ day: 0, hour: 9 })
    expect(localSlot(new Date('2026-10-19T07:30:00Z'), 'America/New_York')).toEqual({ day: 0, hour: 3 })
  })

  it('with no posts, every window rests on research', () => {
    const best = bestTimesForAccount([], { id: 'acc', platform: 'x' }, 'UTC')
    expect(best.basedOnPosts).toBe(0)
    expect(best.basis).toBe('common')
    expect(best.top).toHaveLength(3)
    expect(new Set(best.top.map((w) => w.day)).size).toBe(3)
  })

  it("lets the account's own strong hour win once it has posts there", () => {
    const posts = [
      // 21:00 UTC posts do 10%, the rest 1%.
      post('2026-10-05T21:00:00Z', 100, 10),
      post('2026-10-06T21:00:00Z', 100, 10),
      post('2026-10-07T21:00:00Z', 100, 10),
      post('2026-10-05T10:00:00Z', 100, 1),
      post('2026-10-06T10:00:00Z', 100, 1),
      post('2026-10-07T10:00:00Z', 100, 1),
      post('2026-10-08T10:00:00Z', 100, 1),
      post('2026-10-08T21:00:00Z', 100, 9, 'someone-else'),
    ]
    const best = bestTimesForAccount(posts, { id: 'acc', platform: 'x' }, 'UTC')
    expect(best.basedOnPosts).toBe(7)
    const h21 = best.hours[21]
    expect(h21.basis).toBe('yours')
    expect(h21.posts).toBe(3)
    expect(best.top[0].hour).toBe(21)
    expect(suggestedTimesFromBest(best, '2026-10-19').some((s) => s.time === '21:00' && s.basis === 'yours')).toBe(true)
  })

  it('uses the pooled benchmark where it has a cell, before the study', () => {
    const best = bestTimesForAccount([], { id: 'acc', platform: 'x' }, 'UTC', {
      x: { hours: { '3': { lift: 3, accounts: 6 } }, days: {} },
    })
    expect(best.hours[3]).toMatchObject({ basis: 'antwork', score: 3 })
    expect(best.top[0].hour).toBe(3)
  })
})

describe('research fades as an account builds history', () => {
  it('an account with many ordinary posts is not sent to hours it never tried', () => {
    const posts = Array.from({ length: 30 }, (_, i) =>
      post(`2026-09-${String((i % 28) + 1).padStart(2, '0')}T${i % 2 ? '07' : '22'}:00:00Z`, 100, 3),
    )
    const best = bestTimesForAccount(posts, { id: 'acc', platform: 'x' }, 'UTC')
    // Two measured hours lead; the third window has to be a different hour.
    expect(best.top.slice(0, 2).map((w) => w.hour).sort((a, b) => a - b)).toEqual([7, 22])
  })
})

describe('a network no study covers', () => {
  it.each(['slack', 'discord', 'telegram', 'mastodon', 'bluesky', 'google_business'])(
    'a %s account with no history gets common daytime times, never midnight',
    (platform) => {
      const best = bestTimesForAccount([], { id: 'acc', platform }, 'UTC')
      expect(best.basis).toBe('common')
      const times = suggestedTimesFromBest(best, '2026-10-19')
      expect(times.map((t) => t.time)).toEqual(['09:00', '12:00', '18:00'])
      expect(times.every((t) => t.basis === 'common' && t.lift === undefined)).toBe(true)
      // get_post_context / performance findings read `top`: working days, common hours.
      expect(best.top.map((w) => w.hour).sort((a, b) => a - b)).toEqual([9, 12, 18])
      expect(best.top.every((w) => w.day < 5)).toBe(true)
    },
  )

  it('a flat set of hours falls back to the plain common times instead of 00:00', () => {
    const best = bestTimesForAccount([], { id: 'acc', platform: 'slack' }, 'UTC')
    const flat = { ...best, hours: best.hours.map((h) => ({ ...h, score: 1 })) }
    expect(suggestedTimesFromBest(flat, '2026-10-19').map((t) => t.time)).toEqual(['09:30', '12:00', '18:00'])
  })
})
