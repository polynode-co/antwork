/**
 * Pins the published best-time windows and the claims the hub makes about them.
 *
 * These numbers were invented before 2026-09 — plausible-looking curves with no
 * source, which put LinkedIn at 8-10am (Sprout measures 11am-5pm) and Pinterest
 * at 8-10pm (Sprout measures 10am-1pm). They are now transcribed from named
 * studies, and the hub's three insight callouts are computed from them rather
 * than written by hand. This test is what stops either half drifting: if the
 * data changes, the copy's claims fail here instead of quietly going false on
 * the live page.
 */
import {
  PLATFORM_DATA,
  PLATFORM_ORDER,
  SOURCES,
  busiestHour,
  dailyHourCounts,
  hourlyDayCounts,
  peakHour,
  platformsActiveAt,
  toPosterClock,
  weekendPlatforms,
  type Platform,
} from '@/components/tools/best-time-to-post/platform-data'

describe('published best-time data', () => {
  it('covers every platform the hub lists, each with a source', () => {
    expect(PLATFORM_ORDER).toHaveLength(8)
    for (const p of PLATFORM_ORDER) {
      const entry = PLATFORM_DATA[p]
      expect(entry.source.url).toMatch(/^https:\/\//)
      expect(entry.source.dataset.length).toBeGreaterThan(10)
      expect(entry.windows).toHaveLength(7)
    }
  })

  it('credits exactly the sources the platforms reference', () => {
    const used = new Set(PLATFORM_ORDER.map((p) => PLATFORM_DATA[p].source.url))
    expect(new Set(SOURCES.map((s) => s.url))).toEqual(used)
  })

  it('holds only well-formed hour ranges', () => {
    for (const p of PLATFORM_ORDER) {
      for (const day of PLATFORM_DATA[p].windows) {
        for (const [start, end] of day) {
          expect(start).toBeGreaterThanOrEqual(0)
          expect(end).toBeLessThanOrEqual(24)
          expect(end).toBeGreaterThan(start)
        }
      }
    }
  })

  // The specific corrections that motivated sourcing the data at all.
  it('places LinkedIn in the middle of the day, not the early morning', () => {
    const hours = hourlyDayCounts('linkedin')
    expect(hours.slice(0, 9).every((n) => n === 0)).toBe(true)
    expect(peakHour('linkedin')).toBeGreaterThanOrEqual(11)
    expect(PLATFORM_DATA.linkedin.headline.hours).toBe('11 AM – 5 PM')
  })

  it('places Pinterest in the late morning, not the evening', () => {
    expect(peakHour('pinterest')).toBe(10)
    expect(hourlyDayCounts('pinterest').slice(17).every((n) => n === 0)).toBe(true)
  })

  it('places Threads in the morning, opposite to Instagram', () => {
    expect(peakHour('threads')).toBe(9)
    expect(peakHour('instagram')).toBeGreaterThan(11)
  })
})

describe('claims the hub renders', () => {
  it('"1 PM – 4 PM is the crowded block", 7 of 8 networks', () => {
    const busiest = busiestHour()
    expect(busiest.hour).toBe(13)
    expect(busiest.platforms).toBe(7)
    expect(busiest.platforms).toBeLessThan(PLATFORM_ORDER.length)
  })

  it('"mornings are nearly empty" — 9 AM holds a small minority', () => {
    const morning = platformsActiveAt(9)
    expect(morning.length).toBeLessThanOrEqual(3)
    expect(morning).toContain('threads')
  })

  it('"only two networks work weekends" — YouTube and Threads', () => {
    expect(weekendPlatforms()).toEqual(['youtube', 'threads'])
  })

  it('every other platform names no weekend window at all', () => {
    const weekend = new Set<Platform>(weekendPlatforms())
    for (const p of PLATFORM_ORDER) {
      if (weekend.has(p)) continue
      const daily = dailyHourCounts(p)
      expect(daily[5]).toBe(0)
      expect(daily[6]).toBe(0)
    }
  })
})

describe('audience-local times are not rotated', () => {
  it('leaves the hour untouched when poster and audience share a zone', () => {
    expect(toPosterClock(13, 'Europe/Madrid', 'Europe/Madrid')).toBe(13)
  })

  it('converts only between the audience and the poster', () => {
    const at = new Date('2026-09-02T12:00:00Z') // both zones on summer time
    // 1 PM for a New York audience is 7 PM on a Madrid poster's clock.
    expect(toPosterClock(13, 'America/New_York', 'Europe/Madrid', at)).toBe(19)
  })

  it('wraps across midnight rather than going negative', () => {
    const at = new Date('2026-09-02T12:00:00Z')
    const hour = toPosterClock(9, 'Asia/Tokyo', 'America/Los_Angeles', at)
    expect(hour).toBeGreaterThanOrEqual(0)
    expect(hour).toBeLessThan(24)
  })
})
