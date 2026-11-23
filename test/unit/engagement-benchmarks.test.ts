/**
 * The engagement benchmarks, and the arithmetic on top of them.
 *
 * The table this replaced said Instagram "average" was 2% and "excellent" 6%,
 * with no source in the file. Socialinsider measures the Instagram median at
 * 0.48% by followers across 70 million posts, so a user on 1% — roughly twice
 * the published median — was being told they were poor. Every number is now
 * transcribed from a named study, and the two things that could silently go
 * wrong are pinned here: a benchmark losing its source, and a rate being scored
 * against a denominator it was never measured with.
 */
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import {
  BENCHMARKS,
  PLATFORM_ORDER,
  SOURCES,
  benchmarkFor,
  engagementRate,
  platformsWithBenchmark,
  standingFor,
  type Denominator,
} from '@/components/tools/engagement-calculator/benchmarks'

const DENOMINATORS: Denominator[] = ['followers', 'reach', 'impressions']

describe('published benchmarks', () => {
  it('gives every benchmark a source, a definition and a plausible rate', () => {
    for (const platform of PLATFORM_ORDER) {
      for (const denominator of DENOMINATORS) {
        const b = benchmarkFor(platform, denominator)
        if (!b) continue
        expect(b.source.url).toMatch(/^https:\/\//)
        expect(en.tools.engagementCalculator.sources.datasets[b.source.datasetKey].length).toBeGreaterThan(10)
        expect(es.tools.engagementCalculator.sources.datasets[b.source.datasetKey].length).toBeGreaterThan(10)
        expect(b.definition).toMatch(/divided by/)
        expect(b.rate).toBeGreaterThan(0)
        expect(b.rate).toBeLessThan(100)
      }
    }
  })

  it('credits exactly the sources the benchmarks reference', () => {
    const used = new Set<string>()
    for (const byDenominator of Object.values(BENCHMARKS)) {
      for (const b of Object.values(byDenominator ?? {})) used.add(b.source.url)
    }
    expect(new Set(SOURCES.map((s) => s.url))).toEqual(used)
  })

  it('publishes no rate benchmark for YouTube, on any denominator', () => {
    // Both studies report YouTube in views. The page says so instead of
    // scoring a percentage against the nearest available number.
    for (const denominator of DENOMINATORS) {
      expect(benchmarkFor('youtube', denominator)).toBeUndefined()
      expect(platformsWithBenchmark(denominator)).not.toContain('youtube')
    }
  })

  it('keeps follower-based and reach-based figures apart', () => {
    // The whole point of the page: the same platform, an order of magnitude
    // between denominators. If these ever collapse to one number, the split has
    // been lost.
    const byFollowers = benchmarkFor('instagram', 'followers')!
    const byReach = benchmarkFor('instagram', 'reach')!
    expect(byFollowers.rate).toBeCloseTo(0.48)
    expect(byReach.rate).toBeCloseTo(5.46)
    expect(byReach.rate / byFollowers.rate).toBeGreaterThan(5)
    expect(byFollowers.source.publisher).not.toBe(byReach.source.publisher)
  })
})

describe('engagementRate', () => {
  it('divides and converts to a percentage', () => {
    expect(engagementRate(1250, 50000)).toBeCloseTo(2.5)
    expect(engagementRate(1, 1)).toBeCloseTo(100)
  })

  it('refuses inputs it cannot divide instead of returning Infinity or NaN', () => {
    expect(engagementRate(100, 0)).toBeNull()
    expect(engagementRate(100, -5)).toBeNull()
    expect(engagementRate(-1, 100)).toBeNull()
    expect(engagementRate(NaN, 100)).toBeNull()
    expect(engagementRate(100, NaN)).toBeNull()
  })
})

describe('standing against the published median', () => {
  it('reads distance from the median, not invented tiers', () => {
    const median = 2
    expect(standingFor(0.5, median)).toBe('below')
    expect(standingFor(2, median)).toBe('around')
    expect(standingFor(3, median)).toBe('above')
    expect(standingFor(10, median)).toBe('wellAbove')
  })

  it('scores one rate differently per platform, which is the page-s thesis', () => {
    const rate = 2.5 // the default inputs, 1,250 / 50,000
    const verdicts = platformsWithBenchmark('followers').map((p) =>
      standingFor(rate, benchmarkFor(p, 'followers')!.rate),
    )
    // Not all the same: on TikTok's 2.6% median this is ordinary, on X's 0.12%
    // it is exceptional.
    expect(new Set(verdicts).size).toBeGreaterThan(1)
    expect(standingFor(rate, benchmarkFor('tiktok', 'followers')!.rate)).toBe('around')
    expect(standingFor(rate, benchmarkFor('twitter', 'followers')!.rate)).toBe('wellAbove')
  })
})
