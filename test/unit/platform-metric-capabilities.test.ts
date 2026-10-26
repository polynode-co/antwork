import { METRICS_SUPPORTED_PLATFORMS } from '@/lib/platforms/metrics'
import { CUMULATIVE_METRIC_FIELDS } from '@/lib/platforms/common/metrics-fetch'
import {
  capabilityFor,
  knownPlatforms,
  reachBasisFor,
  PLATFORM_METRIC_VARIANTS,
  type CapabilityVariant,
} from '@/lib/metrics/capabilities'
import { basesAreComparable, supportsRate } from '@/lib/metrics/metric-model'

/**
 * The capability table is the only thing standing between the analytics page
 * and the structural zeros it used to render — Pinterest likes, YouTube shares,
 * Facebook comments, LinkedIn personal clicks, all hardcoded `0` in the
 * fetchers and displayed as though measured.
 *
 * A table like that rots the moment a ninth platform lands and nobody updates
 * it. These tests are the tripwire: adding a platform to
 * METRICS_SUPPORTED_PLATFORMS without describing it here fails the suite.
 */

describe('platform metric capabilities', () => {
  it.each([...METRICS_SUPPORTED_PLATFORMS])('%s is described in the table', (platform) => {
    expect(knownPlatforms()).toContain(platform)
  })

  it('describes no platform the fetcher registry does not support', () => {
    for (const platform of knownPlatforms()) {
      expect(METRICS_SUPPORTED_PLATFORMS as readonly string[]).toContain(platform)
    }
  })

  it.each([...METRICS_SUPPORTED_PLATFORMS])(
    '%s answers for every cumulative metric field, or deliberately omits it',
    (platform) => {
      for (const field of CUMULATIVE_METRIC_FIELDS) {
        const cap = capabilityFor(platform, field)
        // `undefined` is a legal answer — it means "this platform has no notion
        // of the field". What is NOT legal is a supported capability with no
        // basis on the reach family, or an unsupported one with no reason.
        if (!cap) continue
        if (cap.supported) {
          if (field === 'impressions' || field === 'reach') {
            expect(cap.basis).toBeDefined()
          }
        } else {
          expect(cap.reason).toBeDefined()
        }
      }
    },
  )

  it('gives every platform that reports a reach-family number a basis', () => {
    // Bluesky and Mastodon have no views, impressions or reach at all, for
    // anyone: nothing in the reach family, and they say so.
    const noReachFamily = ['bluesky', 'mastodon']
    for (const platform of METRICS_SUPPORTED_PLATFORMS) {
      const basis = reachBasisFor(platform)
      if (noReachFamily.includes(platform)) {
        expect(basis).toBeUndefined()
        expect(capabilityFor(platform, 'impressions')).toEqual({ supported: false, reason: 'not_exposed_by_api' })
      } else {
        // Every other platform reports *something* in the reach family.
        expect(basis).toBeDefined()
      }
    }
  })

  it('every variant overlay names a platform in the base table', () => {
    for (const variant of Object.keys(PLATFORM_METRIC_VARIANTS) as CapabilityVariant[]) {
      const [platform] = variant.split(':')
      expect(knownPlatforms()).toContain(platform)
    }
  })
})

/**
 * The specific lies the old fetchers told. Each of these was a `0` on screen.
 */
describe('the structural zeros are now unsupported, not zero', () => {
  it.each([
    ['pinterest', 'likes'],
    ['pinterest', 'comments'],
    ['pinterest', 'shares'],
    ['youtube', 'shares'],
    ['facebook', 'shares'],
  ] as const)('%s %s is unsupported', (platform, field) => {
    const cap = capabilityFor(platform, field)
    expect(cap?.supported).toBe(false)
  })

  it('linkedin clicks depend on the account type', () => {
    // `linkedin/metrics.ts:118` hardcodes clicks: 0 for personal; :164 reads a
    // real clickCount for an organization.
    expect(capabilityFor('linkedin', 'clicks', 'linkedin:personal')?.supported).toBe(false)
    expect(capabilityFor('linkedin', 'clicks', 'linkedin:organization')?.supported).toBe(true)
  })

  it('x impressions depend on the granted scope, and are never zero without it', () => {
    const basic = capabilityFor('x', 'impressions', 'x:basic')
    expect(basic?.supported).toBe(false)
    expect(basic?.supported === false && basic.reason).toBe('requires_elevated_scope')
    expect(capabilityFor('x', 'impressions', 'x:elevated')?.supported).toBe(true)
  })

  it('facebook page posts report reach, not impressions', () => {
    // The insights endpoint returns post_impressions_unique, which is reach.
    // Today it is written into BOTH fields, so one number fills two columns.
    expect(capabilityFor('facebook', 'impressions', 'facebook:page_post')?.supported).toBe(false)
    expect(reachBasisFor('facebook', 'facebook:page_post')).toBe('reach')
  })
})

describe('bases are only comparable to themselves', () => {
  it('refuses to compare a view with an impression', () => {
    expect(basesAreComparable('views', 'impressions')).toBe(false)
    expect(basesAreComparable('reach', 'impressions')).toBe(false)
    expect(basesAreComparable('impressions', 'impressions')).toBe(true)
  })

  it('refuses to compare anything with an undefined basis', () => {
    expect(basesAreComparable(undefined, undefined)).toBe(false)
    expect(basesAreComparable('views', undefined)).toBe(false)
  })

  it('gives Pinterest no engagement rate', () => {
    // reach_30d shrinks as a pin ages while engagement only grows, so the rate
    // would climb on its own with no change in performance.
    expect(supportsRate(reachBasisFor('pinterest'))).toBe(false)
    expect(supportsRate(reachBasisFor('linkedin'))).toBe(true)
    expect(supportsRate(reachBasisFor('youtube'))).toBe(true)
  })
})
