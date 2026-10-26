import { buildWeek } from '@/lib/home/week'
import type { Finding } from '@/lib/metrics/analytics-overview'
import type { ScheduledPost } from '@/types/database'

// Thursday 15 Oct 2026, 10:00 local.
const NOW = new Date(2026, 9, 15, 10, 0).getTime()
const at = (day: number, hour: number) => new Date(2026, 9, day, hour, 0)
const post = (id: string, extra: Partial<ScheduledPost>): ScheduledPost =>
  ({ id, content: { text: id }, status: 'scheduled', scheduledFor: at(15, 12), ...extra }) as ScheduledPost
const none: Finding[] = []

describe('buildWeek', () => {
  it('is today and the next six days', () => {
    const week = buildWeek([], none, NOW)
    expect(week).toHaveLength(7)
    expect(week[0].isToday).toBe(true)
    expect(week.map((d) => d.date.getDate())).toEqual([15, 16, 17, 18, 19, 20, 21])
  })

  it('places scheduled and published posts on their day, in time order, and skips drafts', () => {
    const week = buildWeek(
      [
        post('late', { scheduledFor: at(15, 18) }),
        post('early', { scheduledFor: at(15, 9), status: 'published', publishedAt: at(15, 9) }),
        post('sun', { scheduledFor: at(18, 10) }),
        post('draft', { status: 'draft', scheduledFor: at(16, 10) }),
        post('failed', { status: 'failed', scheduledFor: at(16, 11) }),
        post('next-week', { scheduledFor: at(22, 10) }),
      ],
      none,
      NOW
    )
    expect(week[0].posts.map((p) => p.id)).toEqual(['early', 'late'])
    expect(week[3].posts.map((p) => p.id)).toEqual(['sun'])
    expect(week[1].posts).toEqual([])
    expect(week.flatMap((d) => d.posts).map((p) => p.id)).not.toContain('next-week')
  })

  it('puts the best-slot finding on that empty weekday, and the format finding on another empty day', () => {
    const findings: Finding[] = [
      { kind: 'insight', insight: { kind: 'bestSlot', weekday: 2, bandKey: '16', rate: 5.8, posts: 3, overall: 5.5, bars: [] } },
      {
        kind: 'format',
        finding: { platform: 'tiktok', format: 'video', metric: 'engagement', multiple: 3.2, average: 13.5, otherAverage: 4.3, posts: 4, bestPostId: 'p1' },
      },
    ]
    const week = buildWeek([post('thu', {})], findings, NOW)
    const tue = week.find((d) => d.date.getDay() === 2)!
    expect(tue.tip).toMatchObject({ type: 'bestDay', weekday: 2, bandKey: '16', rate: 5.8 })
    const works = week.filter((d) => d.tip?.type === 'works')
    expect(works).toHaveLength(1)
    expect(works[0].tip).toMatchObject({ type: 'works', finding: { format: 'video', bestPostId: 'p1' } })
    expect(works[0].posts).toEqual([])
    expect(week[0].tip).toBeNull()
  })

  it('gives no tips without findings', () => {
    expect(buildWeek([], [], NOW).every((d) => d.tip === null)).toBe(true)
  })
})
