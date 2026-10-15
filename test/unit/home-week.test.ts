import { buildWeek } from '@/lib/home/week'
import type { Working } from '@/lib/home/insights'
import type { ScheduledPost } from '@/types/database'

// Thursday 15 Oct 2026, 10:00 local.
const NOW = new Date(2026, 9, 15, 10, 0).getTime()
const at = (day: number, hour: number) => new Date(2026, 9, day, hour, 0)
const post = (id: string, extra: Partial<ScheduledPost>): ScheduledPost =>
  ({ id, content: { text: id }, status: 'scheduled', scheduledFor: at(15, 12), ...extra }) as ScheduledPost
const none: Working = { state: 'none', rated: 3 }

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

  it('puts the best-weekday tip on that empty weekday, and the strongest format tip on another empty day', () => {
    const working: Working = {
      state: 'patterns',
      rated: 20,
      patterns: [
        { kind: 'weekday', value: 2, lift: 5.9, n: 14, rest: 6 },
        { kind: 'short', lift: 2.9, n: 27, rest: 5 },
        { kind: 'video', lift: 3.3, n: 7, rest: 13 },
      ],
    }
    const week = buildWeek([post('thu', {})], working, NOW)
    const tue = week.find((d) => d.date.getDay() === 2)!
    expect(tue.tip).toMatchObject({ type: 'bestDay', pattern: { kind: 'weekday' } })
    const works = week.filter((d) => d.tip?.type === 'works')
    expect(works).toHaveLength(1)
    expect(works[0].tip?.pattern.kind).toBe('video')
    expect(works[0].posts).toEqual([])
    expect(week[0].tip).toBeNull()
  })

  it('gives no tips while it is still learning', () => {
    expect(buildWeek([], { state: 'learning', rated: 1, needed: 4 }, NOW).every((d) => d.tip === null)).toBe(true)
  })
})
