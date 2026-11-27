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
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import {
  PLATFORM_DATA,
  PLATFORM_ORDER,
  SOURCES,
  busiestHour,
  dailyHourCounts,
  dailyHoursOf,
  dayRanking,
  earliestHour,
  emptyDaysOf,
  formatDayWindows,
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
      expect(en.tools.bestTimeToPost.platformPage.datasets[entry.source.datasetKey].length).toBeGreaterThan(10)
      expect(es.tools.bestTimeToPost.platformPage.datasets[entry.source.datasetKey].length).toBeGreaterThan(10)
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

describe('per-platform variants', () => {
  it('exist only where the source publishes a second series', () => {
    // SocialPilot measures YouTube long-form and Shorts apart. Sprout does not
    // split Instagram Reels from feed posts, so Instagram must NOT gain a
    // toggle — the leaf page says as much in its FAQ.
    const withVariants = PLATFORM_ORDER.filter((p) => PLATFORM_DATA[p].variants)
    expect(withVariants).toEqual(['youtube'])
    expect(PLATFORM_DATA.instagram.variants).toBeUndefined()
  })

  it('gives YouTube two genuinely different series', () => {
    const variants = PLATFORM_DATA.youtube.variants!
    expect(variants.map((v) => v.id)).toEqual(['longForm', 'shorts'])

    const [longForm, shorts] = variants
    // The source calls them "almost completely opposite"; the data should show
    // it rather than being two copies of the same afternoon block.
    expect(longForm.windows).not.toEqual(shorts.windows)
    expect(longForm.bestDay).not.toBe(shorts.bestDay)
    expect(dailyHoursOf(shorts.windows).every((n) => n > 0)).toBe(true)
  })

  it('keeps the default window set in step with the first variant', () => {
    expect(PLATFORM_DATA.youtube.windows).toEqual(PLATFORM_DATA.youtube.variants![0].windows)
    expect(PLATFORM_DATA.youtube.bestDay).toBe(PLATFORM_DATA.youtube.variants![0].bestDay)
  })
})

describe('day window formatting', () => {
  it('renders a range, and collapses a single hour', () => {
    // Instagram Wednesday is 12-9pm plus a lone 11pm slot.
    expect(formatDayWindows(PLATFORM_DATA.instagram.windows, 2, 'en')).toBe('12 PM – 9 PM, 11 PM')
  })

  it('is empty on a day the study names no window for', () => {
    expect(formatDayWindows(PLATFORM_DATA.instagram.windows, 5, 'en')).toBe('')
  })

  it('uses a 24-hour clock in Spanish', () => {
    expect(formatDayWindows(PLATFORM_DATA.linkedin.windows, 1, 'es')).toBe('11:00 – 17:00')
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

describe('the per-leaf depth sections', () => {
  it("ranks the source's best day first, then every other day once", () => {
    const { windows, bestDay } = PLATFORM_DATA.instagram
    const order = dayRanking(windows, bestDay)
    expect(order[0]).toBe(bestDay)
    expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('backs the "worst time" FAQ with days that really have no window', () => {
    expect(emptyDaysOf(PLATFORM_DATA.instagram.windows)).toEqual([4, 5, 6])
    expect(emptyDaysOf(PLATFORM_DATA.threads.windows)).toEqual([])
  })

  it('"nothing before noon" holds for Facebook and Instagram', () => {
    expect(earliestHour(PLATFORM_DATA.facebook.windows)).toBe(12)
    expect(earliestHour(PLATFORM_DATA.instagram.windows)).toBe(12)
  })

  it('does not rank Threads or YouTube days by window width', () => {
    expect(PLATFORM_DATA.threads.widthRanksDays).toBe(false)
    expect(PLATFORM_DATA.youtube.widthRanksDays).toBe(false)
  })
})

describe("each network page's own substance (#3507)", () => {
  // The eight leaves were one template with the network swapped in, which a
  // search engine reads as duplicates. What keeps them apart is this per-network block; a network without it falls back to the
  // shared template, so its absence fails here rather than on Search Console.
  type Depth = {
    title: string
    paragraphs: string[]
    formats: { name: string; body: string }[]
    example: { title: string; body: string }
    faq: { question: string; answer: string }[]
  }
  const locales = { en, es } as const

  it.each(Object.keys(locales) as (keyof typeof locales)[])('%s: every network has its own ranking, formats, example and FAQ', (locale) => {
    const platforms = locales[locale].tools.bestTimeToPost.depth.platforms as Record<string, Depth>
    expect(Object.keys(platforms).sort()).toEqual([...PLATFORM_ORDER].sort())
    for (const p of PLATFORM_ORDER) {
      const d = platforms[p]
      expect(d.title).toBeTruthy()
      expect(d.paragraphs.length).toBeGreaterThanOrEqual(2)
      expect(d.formats.length).toBeGreaterThanOrEqual(3)
      expect(d.faq.length).toBeGreaterThanOrEqual(2)
      // The example's hours come from the data, never typed into the copy.
      for (const slot of ['{day}', '{time}', '{posterDay}', '{posterTime}', '{audienceCity}', '{posterCity}']) {
        expect(d.example.body).toContain(slot)
      }
    }
  })

  it('no network reuses another network\'s questions', () => {
    for (const locale of Object.values(locales)) {
      const platforms = locale.tools.bestTimeToPost.depth.platforms as Record<string, Depth>
      const questions = PLATFORM_ORDER.flatMap((p) => platforms[p].faq.map((f) => f.question))
      expect(new Set(questions).size).toBe(questions.length)
    }
  })
})
