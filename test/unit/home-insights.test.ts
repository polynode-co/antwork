import { buildPulse, findPatterns, postPerformance, MIN_RATED } from '@/lib/home/insights'
import type { ScheduledPost } from '@/types/database'

const NOW = new Date('2026-10-09T08:00:00').getTime()
const DAY = 86_400_000

let seq = 0
const published = (
  daysAgo: number,
  hour: number,
  impressions: number,
  engagement: number,
  extra: Partial<ScheduledPost> = {}
): ScheduledPost => {
  const at = new Date(NOW - daysAgo * DAY)
  at.setHours(hour, 0, 0, 0)
  return {
    id: `p${seq++}`,
    status: 'published',
    platform: 'linkedin',
    accountId: 'a',
    content: { text: 'hello' },
    scheduledFor: at,
    publishedAt: at,
    createdAt: at,
    platformMetrics: {
      linkedin: { metrics: { likes: engagement, comments: 0, shares: 0, impressions }, fetchedAt: at, platformPostId: 'x' },
    },
    ...extra,
  } as ScheduledPost
}

describe('postPerformance', () => {
  it('rates engagement per 100 reached and skips unpublished posts', () => {
    const perf = postPerformance([
      published(1, 9, 200, 10),
      { ...published(1, 9, 200, 10), status: 'draft' } as ScheduledPost,
    ])
    expect(perf).toHaveLength(1)
    expect(perf[0].rate).toBeCloseTo(5)
  })
})

describe('buildPulse', () => {
  it('compares the window with the one before it, by publish date', () => {
    const perf = postPerformance([published(2, 9, 100, 5), published(3, 9, 300, 5), published(40, 9, 50, 1)])
    const pulse = buildPulse(perf, 30, NOW)
    expect(pulse.reached).toMatchObject({ value: 400, previous: 50 })
    expect(pulse.posts).toMatchObject({ value: 2, previous: 1 })
    expect(pulse.daysPosted.value).toBe(2)
    expect(pulse.reached.series.reduce((a, b) => a + b, 0)).toBe(400)
  })
})

describe('findPatterns', () => {
  it('says learning below the evidence floor', () => {
    const w = findPatterns(postPerformance([published(1, 9, 100, 5)]), NOW)
    expect(w).toEqual({ state: 'learning', rated: 1, needed: MIN_RATED - 1 })
  })

  it('finds an evening window that clearly outperforms', () => {
    const posts = [
      ...Array.from({ length: 6 }, (_, i) => published(i + 1, 18, 100, 10)),
      ...Array.from({ length: 6 }, (_, i) => published(i + 10, 9, 100, 2)),
    ]
    const w = findPatterns(postPerformance(posts), NOW)
    expect(w.state).toBe('patterns')
    if (w.state !== 'patterns') return
    const time = w.patterns.find(p => p.kind === 'timeBand')
    expect(time?.value).toBe(16)
    expect(time?.lift).toBeCloseTo(5)
  })

  it('stays quiet when nothing differs', () => {
    const posts = Array.from({ length: 12 }, (_, i) => published(i + 1, i % 2 ? 9 : 18, 100, 5))
    expect(findPatterns(postPerformance(posts), NOW).state).toBe('none')
  })
})
