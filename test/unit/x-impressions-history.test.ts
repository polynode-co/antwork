/**
 * An X post must not lose its impressions when it turns 30 days old.
 *
 * X only serves non-public metrics for posts under 30 days
 * (docs.x.com/x-api/fundamentals/metrics). On day 31 the fetcher declares no
 * basis, `capabilityVariantFor` therefore resolves `x:basic`, and the
 * capability table says impressions are unsupported for that variant. The guard
 * used to `continue` on an unsupported capability, dropping the field — and
 * because the refresh writes `platformMetrics.<platform>` as a whole object,
 * dropping the key deleted the stored number.
 *
 * It was silent twice over: nothing threw, and the field was not marked
 * degraded, so no consumer could tell "we never knew" from "we knew and threw
 * it away". A 90-day view would show X posts with almost no impressions,
 * because everything older than a month had been emptied.
 */
import { applyMonotonicGuard } from '@/lib/services/metrics-refresh-service'
import { capabilityVariantFor } from '@/lib/metrics/capabilities'

const freshRead = {
  likes: 3,
  comments: 1,
  shares: 0,
  impressions: 32,
  basis: { impressions: 'impressions' as const },
}

/** Day 31: X returns nothing for impressions, so the fetcher declares none. */
const agedRead = {
  likes: 3,
  comments: 1,
  shares: 0,
  impressions: 0,
  unavailable: ['impressions' as const],
}

describe('X impressions across the 30-day cliff', () => {
  it('resolves the variant from the read, not the account', () => {
    expect(capabilityVariantFor('x', undefined, freshRead)).toBe('x:elevated')
    expect(capabilityVariantFor('x', undefined, agedRead)).toBe('x:basic')
  })

  it('keeps the last real reading when X stops serving it', () => {
    const day5 = applyMonotonicGuard(freshRead, undefined, {
      platform: 'x',
      variant: 'x:elevated',
    })
    expect(day5.metrics.impressions).toBe(32)

    const day31 = applyMonotonicGuard(agedRead, day5.metrics, {
      platform: 'x',
      variant: 'x:basic',
    })
    expect(day31.metrics.impressions).toBe(32)
  })

  it('marks the carried-forward value degraded rather than passing it off as measured', () => {
    const day5 = applyMonotonicGuard(freshRead, undefined, {
      platform: 'x',
      variant: 'x:elevated',
    })
    const day31 = applyMonotonicGuard(agedRead, day5.metrics, {
      platform: 'x',
      variant: 'x:basic',
    })
    expect(day31.degradedFields).toContain('impressions')
  })

  it('survives repeated reads, not just the first one past the cliff', () => {
    let carried = applyMonotonicGuard(freshRead, undefined, {
      platform: 'x',
      variant: 'x:elevated',
    }).metrics
    for (let day = 0; day < 10; day++) {
      carried = applyMonotonicGuard(agedRead, carried, {
        platform: 'x',
        variant: 'x:basic',
      }).metrics
    }
    expect(carried.impressions).toBe(32)
  })
})

describe('genuinely unsupported fields still get no fabricated number', () => {
  it('does not invent a value where none was ever measured', () => {
    // Pinterest exposes no likes at all, so there is never a previous value —
    // the carry-forward must not become a way to write a zero.
    const result = applyMonotonicGuard(
      { likes: 0, comments: 0, shares: 0, impressions: 5 },
      undefined,
      { platform: 'pinterest' },
    )
    expect(result.metrics.likes).toBeUndefined()
    expect(result.degradedFields).not.toContain('likes')
  })

  it('leaves an unsupported field alone when the platform never reported it', () => {
    // YouTube shares: unsupported, no prior value, nothing to carry.
    const result = applyMonotonicGuard(
      { likes: 4, comments: 2, shares: 0, impressions: 100 },
      { likes: 3, comments: 1, shares: 0, impressions: 90 },
      { platform: 'youtube' },
    )
    expect(result.metrics.impressions).toBe(100)
  })
})
