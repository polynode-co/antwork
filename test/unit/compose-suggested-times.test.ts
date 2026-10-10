import { suggestedTimes } from '@/lib/compose/suggested-times'
import type { ScheduledPost } from '@/types/database'

let n = 0
const published = (hour: number, impressions: number, likes: number): ScheduledPost => {
  const at = new Date(2026, 9, 1 + (n % 20), hour, 0, 0)
  return {
    id: `p${n++}`,
    status: 'published',
    platform: 'linkedin',
    accountId: 'a',
    content: { text: 'x' },
    scheduledFor: at,
    publishedAt: at,
    createdAt: at,
    platformMetrics: { linkedin: { metrics: { likes, comments: 0, shares: 0, impressions }, fetchedAt: at, platformPostId: 'x' } },
  } as ScheduledPost
}

describe('suggestedTimes', () => {
  it('falls back to common times, marked as such, without posts', () => {
    expect(suggestedTimes([])).toEqual([
      { time: '09:30', basis: 'common' },
      { time: '12:00', basis: 'common' },
      { time: '18:00', basis: 'common' },
    ])
  })

  it('puts the hour that clearly does better first, with its lift', () => {
    const posts = [published(8, 100, 12), published(8, 100, 12), published(15, 100, 3), published(15, 100, 3), published(20, 100, 4), published(20, 100, 4)]
    const [first] = suggestedTimes(posts)
    expect(first.time).toBe('08:00')
    expect(first.basis).toBe('yours')
    expect(first.lift).toBeGreaterThan(1.1)
  })

  it('needs two posts in an hour before that hour can speak', () => {
    const posts = [published(7, 100, 50), published(15, 100, 3), published(15, 100, 3), published(20, 100, 3)]
    expect(suggestedTimes(posts).some((s) => s.time === '07:00')).toBe(false)
  })
})
