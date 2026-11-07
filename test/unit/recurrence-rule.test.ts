/**
 * Recurring posts: the pure rules (`src/lib/posts/recurrence/rule.ts`).
 */
import {
  describeRepeat,
  evergreenSpacingMs,
  firstOccurrence,
  nextOccurrence,
  occurrenceText,
  parseEvergreenPerWeek,
  parseRepeatRule,
  parseVariants,
  recurrenceAllowedOn,
  repeatFinished,
} from '@/lib/posts/recurrence/rule'

const NOW = new Date('2026-11-07T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000

describe('parseRepeatRule', () => {
  it('reads every/unit, plural units and the optional ends', () => {
    expect(parseRepeatRule({ every: 2, unit: 'weeks', count: 5 }, NOW)).toEqual({ ok: true, value: { every: 2, unit: 'week', count: 5 } })
    const until = parseRepeatRule({ every: '3', unit: 'day', until: '2026-12-31' }, NOW)
    expect(until).toMatchObject({ ok: true, value: { every: 3, unit: 'day', until: '2026-12-31T00:00:00.000Z' } })
  })

  it.each([
    [null, 'must be an object'],
    [{ every: 1, unit: 'month' }, '"day" or "week"'],
    [{ every: 0, unit: 'day' }, '1 to 365'],
    [{ every: 53, unit: 'week' }, '1 to 52'],
    [{ every: 1, unit: 'day', until: 'soon' }, 'ISO 8601'],
    [{ every: 1, unit: 'day', until: '2026-01-01' }, 'in the past'],
    [{ every: 1, unit: 'day', count: 0 }, '1 to 100'],
  ])('refuses %j', (raw, message) => {
    const r = parseRepeatRule(raw, NOW)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toContain(message)
  })
})

describe('the rhythm', () => {
  it('starts one step after the source, or at the next step still ahead', () => {
    const rule = { every: 1, unit: 'week' as const }
    expect(firstOccurrence(new Date('2026-11-08T09:00:00Z'), rule, NOW).toISOString()).toBe('2026-11-15T09:00:00.000Z')
    // A source published three weeks ago does not burst: the next step after now.
    expect(firstOccurrence(new Date('2026-10-17T09:00:00Z'), rule, NOW).toISOString()).toBe('2026-11-14T09:00:00.000Z')
    expect(nextOccurrence(new Date('2026-11-14T09:00:00Z'), { every: 3, unit: 'day' }).toISOString()).toBe('2026-11-17T09:00:00.000Z')
  })

  it('finishes on count or after until', () => {
    expect(repeatFinished({ every: 1, unit: 'day', count: 3 }, 3, NOW)).toBe(true)
    expect(repeatFinished({ every: 1, unit: 'day', count: 3 }, 2, NOW)).toBe(false)
    expect(repeatFinished({ every: 1, unit: 'day', until: '2026-11-10T00:00:00Z' }, 9, new Date('2026-11-11T00:00:00Z'))).toBe(true)
    expect(repeatFinished({ every: 1, unit: 'day' }, 999, NOW)).toBe(false)
  })

  it('rotates the original and its versions', () => {
    const texts = [0, 1, 2, 3].map((i) => occurrenceText('A', ['B', 'C'], i))
    expect(texts).toEqual(['A', 'B', 'C', 'A'])
    expect(occurrenceText('A', [], 5)).toBe('A')
  })

  it('spreads the evergreen pace over the week', () => {
    expect(evergreenSpacingMs(7)).toBe(DAY)
    expect(evergreenSpacingMs(1)).toBe(7 * DAY)
  })

  it('describes a rule in words', () => {
    expect(describeRepeat({ every: 2, unit: 'week', count: 5 })).toBe('every 2 weeks, 5 times')
    expect(describeRepeat({ every: 1, unit: 'day', until: '2026-12-31T00:00:00.000Z' })).toBe('every day, until 2026-12-31')
  })
})

describe('inputs and platforms', () => {
  it('reads the evergreen pace and the versions', () => {
    expect(parseEvergreenPerWeek(undefined)).toEqual({ ok: true, value: 3 })
    expect(parseEvergreenPerWeek(22).ok).toBe(false)
    expect(parseVariants([' B ', 'B', '', 'C'])).toEqual({ ok: true, value: ['B', 'C'] })
    expect(parseVariants('B').ok).toBe(false)
  })

  it('never repeats on TikTok, whose rules have the user confirm every post', () => {
    expect(recurrenceAllowedOn('tiktok')).toBe(false)
    expect(recurrenceAllowedOn('x')).toBe(true)
    expect(recurrenceAllowedOn(undefined)).toBe(false)
  })
})
