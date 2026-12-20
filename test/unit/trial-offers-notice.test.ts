/**
 * The trial-end offers as an AI (MCP `account.trialNotice.offers`,
 * get_post_context) or the REST API hears them (`trial-offers-notice.ts`):
 * the first month off with its checkout link and the review bonus with its
 * testimonial link, each only while this person can take it, each link
 * marked with its placement, and `*_offer_shown` recorded once per placement.
 * Invented coupon and percentage.
 */
const stored: Record<string, Record<string, unknown>> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: (id: string) => ({ id }) }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async (ref: { id: string }) => ({ data: () => stored[ref.id] }),
        update: (ref: { id: string }, fields: Record<string, unknown>) => {
          const doc = (stored[ref.id] ??= {})
          for (const [path, value] of Object.entries(fields)) {
            const [head, key] = path.split('.')
            doc[head] = { ...((doc[head] as Record<string, unknown>) ?? {}), [key]: value }
          }
        },
      }),
  }),
}))
const events: Array<{ id: string; event: string; props: Record<string, unknown> }> = []
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (id: string, event: string, props: Record<string, unknown>) => {
    events.push({ id, event, props })
  },
}))
// The real eligibility rules, with the coupons given (`yearlyCoupon` null: the yearly offer is off).
let yearlyCoupon: { couponId: string; percentOff: number } | null = null
jest.mock('@/lib/billing/trial-end-offer-server', () => {
  const { trialEndMonthlyOfferFor, trialEndYearlyOfferFor } = jest.requireActual('@/lib/billing/trial-end-offer')
  return {
    resolveTrialEndOffers: async (user: Record<string, unknown>, nowMs: number) => ({
      monthly: trialEndMonthlyOfferFor(user, nowMs, { couponId: 'test-coupon', percentOff: 25 }),
      yearly: trialEndYearlyOfferFor(user, nowMs, yearlyCoupon),
    }),
  }
})
jest.mock('@/lib/billing/review-bonus-server', () => {
  const { reviewBonusEligibility } = jest.requireActual('@/lib/billing/review-bonus')
  return {
    reviewOfferFor: async (_id: string, user: Record<string, unknown>, nowMs: number) =>
      reviewBonusEligibility(user, nowMs, true) === 'eligible' ? { days: 3, sites: [] } : null,
  }
})
jest.mock('@/lib/quota-helpers', () => ({
  countBillableAccounts: async () => 1,
  countPausedAccounts: async () => 0,
}))
jest.mock('@/lib/billing/pro-trial-sweep', () => ({ ENDING_NOTICE_DAYS: 2 }))

import { trialNotice } from '@/lib/billing/trial-notice'
import { OFFER_SHOWN_FIELD } from '@/lib/billing/trial-offers-notice'
import { PLANS } from '@/lib/billing/entitlements'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.parse('2031-03-01T09:00:00Z')
const trialUser = (endMs: number, extra: Record<string, unknown> = {}) => ({
  billingModel: 'plans',
  proTrialEndsAt: new Date(endMs),
  proTrialStartedAt: new Date(endMs - PLANS.trialDays * DAY),
  trialPlan: 'builder',
  ...extra,
})

beforeEach(() => {
  yearlyCoupon = null
  events.length = 0
  for (const id of Object.keys(stored)) delete stored[id]
})

describe('trialNotice.offers', () => {
  it('near the end, carries both offers with working links and one sentence to relay', async () => {
    const n = await trialNotice('u1', trialUser(NOW + DAY), NOW)
    const pro = PLANS.builder.monthlyUsd
    const price = Math.round(pro * 75) / 100
    expect(n?.offers).toEqual({
      firstMonthOff: {
        percentOff: 25,
        plan: 'pro',
        planName: 'Pro',
        priceUsd: price,
        fullPriceUsd: pro,
        endsAt: new Date(NOW + DAY + 48 * HOUR).toISOString(),
        checkoutUrl: expect.stringMatching(/\/pricing\?start=pro&interval=month&ref=mcp_trial_offer&placement=mcp$/),
      },
      reviewBonus: { days: 3, testimonialUrl: expect.stringMatching(/\/testimonial\?from=review-bonus&placement=mcp$/) },
      advice: expect.any(String),
    })
    expect(n?.offers?.advice).toContain('Upgrade before your trial ends: 25% off your first month of Pro')
    expect(n?.offers?.advice).toContain('until Tuesday, March 4 at 09:00 UTC')
    expect(n?.offers?.advice).toContain(n!.offers!.firstMonthOff!.checkoutUrl)
    expect(n?.offers?.advice).toContain('Get 3 more trial days')
    expect(n?.offers?.advice).toContain(n!.offers!.reviewBonus!.testimonialUrl)
    expect(n?.instruction).toContain('`offers.advice` once in this conversation')
  })

  it('records each offer as shown once per placement, not on every call', async () => {
    await trialNotice('u1', trialUser(NOW + DAY), NOW)
    // The next call reads the user document with the latch set.
    await trialNotice('u1', trialUser(NOW + DAY, stored.u1), NOW + HOUR)
    expect(events).toEqual([
      {
        id: 'u1',
        event: 'trial_offer_shown',
        props: { placement: 'mcp', offers: ['trial_end_monthly'], percent_off: 25, hours_to_deadline: 72 },
      },
      { id: 'u1', event: 'review_offer_shown', props: { placement: 'mcp', days: 3 } },
    ])
    // The REST API is its own placement, with its own links.
    const api = await trialNotice('u1', trialUser(NOW + DAY, stored.u1), NOW, null, null, 'api')
    expect(api?.offers?.firstMonthOff?.checkoutUrl).toContain('placement=api')
    expect(events.filter((e) => e.props.placement === 'api')).toHaveLength(2)
    expect(Object.keys(stored.u1[OFFER_SHOWN_FIELD] as object).sort()).toEqual(['review_api', 'review_mcp', 'trial_api', 'trial_mcp'])
  })

  it('with the yearly offer on, carries the first year off beside the first month, as one choice', async () => {
    yearlyCoupon = { couponId: 'test-yearly-coupon', percentOff: 50 }
    const n = await trialNotice('u1', trialUser(NOW + DAY), NOW)
    const year = PLANS.builder.yearlyUsd
    expect(n?.offers?.firstYearOff).toEqual({
      percentOff: 50,
      plan: 'pro',
      planName: 'Pro',
      priceUsd: Math.round(year * 50) / 100,
      fullPriceUsd: year,
      endsAt: new Date(NOW + DAY + 48 * HOUR).toISOString(),
      checkoutUrl: expect.stringMatching(/\/pricing\?start=pro&interval=year&ref=mcp_trial_offer&placement=mcp$/),
    })
    expect(n?.offers?.advice).toContain('25% off your first month of Pro')
    expect(n?.offers?.advice).toContain(`or yearly, 50% off your first year`)
    expect(n?.offers?.advice).toContain(n!.offers!.firstYearOff!.checkoutUrl)
    expect(events.find((e) => e.event === 'trial_offer_shown')?.props).toEqual({
      placement: 'mcp',
      offers: ['trial_end_monthly', 'trial_end_yearly'],
      percent_off: 25,
      yearly_percent_off: 50,
      hours_to_deadline: 72,
    })
  })

  it('leaves the review bonus out once it was granted', async () => {
    const n = await trialNotice('u1', trialUser(NOW + DAY, { reviewBonusGrantedAt: new Date(NOW - DAY) }), NOW)
    expect(n?.offers?.reviewBonus).toBeUndefined()
    expect(n?.offers?.firstMonthOff?.percentOff).toBe(25)
    expect(n?.offers?.advice).not.toContain('review')
  })

  it('after the end, keeps only the first month off while its 48 hours run', async () => {
    const n = await trialNotice('u1', trialUser(NOW - 2 * HOUR, { proTrialEndedAt: new Date(NOW - HOUR) }), NOW)
    expect(n?.state).toBe('ended')
    expect(n?.offers?.reviewBonus).toBeUndefined()
    expect(n?.offers?.advice).toMatch(/^Still time: 25% off your first month of Pro/)
    const later = await trialNotice('u1', trialUser(NOW - 3 * DAY, { proTrialEndedAt: new Date(NOW - 3 * DAY) }), NOW)
    expect(later?.state).toBe('ended')
    expect(later?.offers).toBeUndefined()
    expect(later?.instruction).not.toContain('offers')
  })

  it('carries nothing outside the window, for a payer, or after the offer was redeemed', async () => {
    // Five days out: no notice at all, so no offers either.
    expect(await trialNotice('u1', trialUser(NOW + 5 * DAY), NOW)).toBeNull()
    expect(await trialNotice('u1', trialUser(NOW + DAY, { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }), NOW)).toBeNull()
    const redeemed = await trialNotice(
      'u1',
      trialUser(NOW + DAY, { trialOfferRedeemedAt: new Date(NOW - HOUR), reviewBonusGrantedAt: new Date(NOW - DAY) }),
      NOW
    )
    expect(redeemed?.state).toBe('ending')
    expect(redeemed?.offers).toBeUndefined()
    expect(events).toEqual([])
  })
})
