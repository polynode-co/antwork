/**
 * The trial-end offers (`trial-end-offer.ts`), the first month off and the
 * first year off: who gets them (every trial, published or not), their
 * window from 2 days before the trial's end to 48 hours after, once per
 * account, the yearly setting, and the coupons read from Stripe. Invented coupon ids and
 * percentages throughout: the real coupon is per-environment configuration.
 */

let couponId: string | null = 'test-trial-coupon'
jest.mock('@/lib/billing/plans-price-ids', () => ({
  getTrialOfferCouponId: () => couponId,
}))

let coupons: Record<string, Record<string, unknown>> = {}
let couponCalls = 0
jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    coupons: {
      retrieve: async (id: string) => {
        couponCalls += 1
        if (!coupons[id]) throw new Error(`No such coupon: '${id}'`)
        return coupons[id]
      },
    },
  }))
)
jest.mock('@/lib/billing/billing-off', () => ({
  ...jest.requireActual('@/lib/billing/billing-off'),
  stripeSecretKey: () => 'sk_test_invented',
}))

import {
  CLOSES_AFTER_END_MS,
  OPENS_BEFORE_END_MS,
  hasEverPaid,
  monthlyOfferPrice,
  isTrialEndOfferKind,
  trialEndMonthlyOfferFor,
  trialEndOfferPrices,
  trialEndYearlyCouponId,
  trialEndYearlyOfferFor,
  trialEndYearlyOfferPrices,
  trialOfferEligibility,
  trialOfferPlan,
  trialOfferWindow,
} from '@/lib/billing/trial-end-offer'
import {
  resetTrialOfferCouponCache,
  resolveTrialEndMonthlyOffer,
  resolveTrialEndOffers,
  resolveTrialEndYearlyOffer,
  trialOfferCoupon,
  yearlyOfferNow,
} from '@/lib/billing/trial-end-offer-server'
import { PLANS } from '@/lib/billing/entitlements'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const TRIAL_END = Date.parse('2031-03-01T12:00:00Z')
const OPENS = TRIAL_END - 2 * DAY
const CLOSES = TRIAL_END + 48 * HOUR
const CONFIG = { couponId: 'test-trial-coupon', percentOff: 25 }
const trialUser = (extra: Record<string, unknown> = {}) => ({ proTrialEndsAt: new Date(TRIAL_END), ...extra })
const offerAt = (nowMs: number, user: Record<string, unknown> | undefined = trialUser()) =>
  trialEndMonthlyOfferFor(user, nowMs, CONFIG)

beforeEach(() => {
  couponId = 'test-trial-coupon'
  delete process.env.TRIAL_END_YEARLY_OFFER
  couponCalls = 0
  coupons = {
    'test-trial-coupon': { id: 'test-trial-coupon', percent_off: 25, valid: true },
    'test-yearly-coupon': { id: 'test-yearly-coupon', percent_off: 50, valid: true },
  }
  resetTrialOfferCouponCache()
})

describe('the window', () => {
  it('opens 2 days before the trial ends and closes 48 hours after it', () => {
    expect(OPENS_BEFORE_END_MS).toBe(2 * DAY)
    expect(CLOSES_AFTER_END_MS).toBe(48 * HOUR)
    expect(trialOfferWindow(TRIAL_END)).toEqual({ startsAt: OPENS, endsAt: CLOSES })
  })

  it('is closed the minute before it opens, and open from that instant', () => {
    expect(offerAt(OPENS - 60_000)).toBeNull()
    expect(offerAt(OPENS - 1)).toBeNull()
    expect(offerAt(OPENS)).toEqual({
      kind: 'trial_end_monthly',
      couponId: 'test-trial-coupon',
      percentOff: 25,
      startsAt: OPENS,
      endsAt: CLOSES,
      trialEndsAt: TRIAL_END,
    })
  })

  it('stays open across the trial end, through its last minute', () => {
    expect(offerAt(TRIAL_END - 1)).not.toBeNull()
    expect(offerAt(TRIAL_END)).not.toBeNull()
    expect(offerAt(TRIAL_END + DAY)).not.toBeNull()
    expect(offerAt(CLOSES - 60_000)?.endsAt).toBe(CLOSES)
    expect(offerAt(CLOSES - 1)?.endsAt).toBe(CLOSES)
  })

  it('is closed at the deadline and never again after it', () => {
    expect(trialOfferEligibility(trialUser(), CLOSES, 'c')).toBe('closed')
    expect(offerAt(CLOSES)).toBeNull()
    expect(offerAt(CLOSES + 30 * DAY)).toBeNull()
  })

  it('follows a trial end the review bonus moved', () => {
    const later = TRIAL_END + 3 * DAY
    const user = trialUser({ proTrialEndsAt: new Date(later) })
    expect(offerAt(OPENS, user)).toBeNull()
    expect(offerAt(later - 2 * DAY, user)?.endsAt).toBe(later + 48 * HOUR)
  })
})

describe('eligibility', () => {
  const at = TRIAL_END - DAY

  it('an active trial is eligible, whether or not it published anything', () => {
    expect(trialOfferEligibility(trialUser(), at, 'c')).toBe('eligible')
    expect(offerAt(at, trialUser())).not.toBeNull()
  })

  it('needs a trial: someone who never had one gets nothing', () => {
    expect(trialOfferEligibility({}, at, 'c')).toBe('no_trial')
    expect(trialOfferEligibility(undefined, at, 'c')).toBe('no_trial')
  })

  it('never for someone who has paid: live, cancelled or ended', () => {
    for (const paid of [
      { proSubscriptionId: 'sub_1', proStatus: 'active' },
      { proSubscriptionId: 'sub_1', proStatus: 'canceled' },
      { proPlanEndedAt: new Date(TRIAL_END - DAY) },
    ]) {
      expect(hasEverPaid(paid)).toBe(true)
      expect(trialOfferEligibility(trialUser(paid), at, 'c')).toBe('paid')
    }
    expect(hasEverPaid(trialUser())).toBe(false)
  })

  it('never for a comp or a lifetime (AppSumo) account', () => {
    expect(trialOfferEligibility(trialUser({ compPlan: 'business' }), at, 'c')).toBe('comped')
    expect(trialOfferEligibility(trialUser({ accountAllowance: null }), at, 'c')).toBe('comped')
    expect(trialOfferEligibility(trialUser({ lifetimePlan: 'builder', appsumoCodes: ['X'] }), at, 'c')).toBe('comped')
  })

  it('a second use is refused: the redemption is recorded on the account', () => {
    const redeemed = trialUser({ trialOfferRedeemedAt: new Date(at - HOUR) })
    expect(trialOfferEligibility(redeemed, at, 'c')).toBe('redeemed')
    expect(offerAt(at, redeemed)).toBeNull()
  })

  it('a personal monthly offer wins', () => {
    const user = trialUser({ personalOffer: { couponId: 'half', endsAt: new Date(TRIAL_END + 5 * DAY) } })
    expect(trialOfferEligibility(user, at, 'c')).toBe('personal_offer')
  })

  it('runs next to a yearly offer (the launch offer), not instead of it', () => {
    process.env.LAUNCH_OFFER = JSON.stringify({
      couponId: 'test-launch-coupon',
      percentOff: 35,
      startsAt: new Date(TRIAL_END - 5 * DAY).toISOString(),
      endsAt: new Date(TRIAL_END + 5 * DAY).toISOString(),
    })
    try {
      expect(trialOfferEligibility(trialUser(), at, 'c')).toBe('eligible')
    } finally {
      delete process.env.LAUNCH_OFFER
    }
  })

  it('without a coupon in this environment, there is no offer', () => {
    expect(trialOfferEligibility(trialUser(), at, null)).toBe('no_coupon')
    expect(trialEndMonthlyOfferFor(trialUser(), at, null)).toBeNull()
  })

  it('quotes the trial plan when the offer discounts it, else Pro', () => {
    expect(trialOfferPlan(trialUser())).toBe('builder')
    expect(trialOfferPlan(trialUser({ trialPlan: 'business' }))).toBe('business')
    expect(trialOfferPlan(trialUser({ trialPlan: 'agency' }))).toBe('builder')
  })
})

describe('resolveTrialEndMonthlyOffer', () => {
  const at = TRIAL_END - DAY

  it("gives the offer with the coupon's own percentage", async () => {
    coupons['test-trial-coupon'].percent_off = 40
    expect(await resolveTrialEndMonthlyOffer(trialUser(), at)).toMatchObject({ percentOff: 40, endsAt: CLOSES })
  })

  it('hides itself when the coupon id is missing, the coupon is gone, spent or not a percentage', async () => {
    couponId = null
    expect(await resolveTrialEndMonthlyOffer(trialUser(), at)).toBeNull()
    couponId = 'no-such-coupon'
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await resolveTrialEndMonthlyOffer(trialUser(), at)).toBeNull()
    coupons.spent = { id: 'spent', percent_off: 25, valid: false }
    couponId = 'spent'
    expect(await resolveTrialEndMonthlyOffer(trialUser(), at)).toBeNull()
    coupons.amount = { id: 'amount', amount_off: 500, valid: true }
    couponId = 'amount'
    expect(await resolveTrialEndMonthlyOffer(trialUser(), at)).toBeNull()
    warn.mockRestore()
  })

  it('reads Stripe only for someone inside a window', async () => {
    expect(await resolveTrialEndMonthlyOffer(trialUser(), CLOSES)).toBeNull()
    expect(await resolveTrialEndMonthlyOffer(trialUser({ proSubscriptionId: 'sub_1' }), at)).toBeNull()
    expect(couponCalls).toBe(0)
  })

  it('keeps the coupon ten minutes between Stripe reads', async () => {
    await trialOfferCoupon('test-trial-coupon', at)
    await trialOfferCoupon('test-trial-coupon', at + 5 * 60_000)
    expect(couponCalls).toBe(1)
    await trialOfferCoupon('test-trial-coupon', at + 11 * 60_000)
    expect(couponCalls).toBe(2)
  })
})

describe('prices', () => {
  it('takes the percentage off the plan list price, to the cent', () => {
    expect(trialEndOfferPrices(25)).toEqual({
      priceUsd: Math.round(PLANS.builder.monthlyUsd * 75) / 100,
      fullUsd: PLANS.builder.monthlyUsd,
    })
    expect(monthlyOfferPrice(25, 'eur', 'business')).toBe(Math.round(PLANS.business.monthlyEur * 75) / 100)
  })
})

describe('the yearly setting (TRIAL_END_YEARLY_OFFER)', () => {
  it("unset or empty, is the config's coupon: the launch offer's terms", () => {
    expect(PLANS.trialEndYearlyOffer.couponId).toBe(PLANS.foundingOffer.couponId)
    expect(trialEndYearlyCouponId(undefined)).toBe(PLANS.trialEndYearlyOffer.couponId)
    expect(trialEndYearlyCouponId('')).toBe(PLANS.trialEndYearlyOffer.couponId)
    expect(trialEndYearlyCouponId('{}')).toBe(PLANS.trialEndYearlyOffer.couponId)
    expect(trialEndYearlyCouponId(undefined, null)).toBeNull()
  })

  it('is off disabled or malformed', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    expect(trialEndYearlyCouponId('{"enabled":false}')).toBeNull()
    expect(trialEndYearlyCouponId('{not json')).toBeNull()
    expect(trialEndYearlyCouponId('[]')).toBeNull()
    expect(trialEndYearlyCouponId('{"couponId":""}')).toBeNull()
    expect(trialEndYearlyCouponId('{"couponId":"c","enabled":"yes"}')).toBeNull()
    expect(trialEndYearlyCouponId('{"couponId":"c","enabled":false}')).toBeNull()
    warn.mockRestore()
  })

  it('is the coupon id when set, enabled unless told otherwise', () => {
    expect(trialEndYearlyCouponId('{"couponId":" test-yearly-coupon "}')).toBe('test-yearly-coupon')
    expect(trialEndYearlyCouponId('{"couponId":"test-yearly-coupon","enabled":true}')).toBe('test-yearly-coupon')
  })

  it('names both offers as subscription metadata', () => {
    expect(isTrialEndOfferKind('trial_end_monthly')).toBe(true)
    expect(isTrialEndOfferKind('trial_end_yearly')).toBe(true)
    expect(isTrialEndOfferKind('launch')).toBe(false)
    expect(isTrialEndOfferKind(undefined)).toBe(false)
  })
})

describe('the first year off', () => {
  const at = TRIAL_END - DAY
  const YEARLY = { couponId: 'test-yearly-coupon', percentOff: 50 }

  it('has the same window and guards as the first month off', () => {
    expect(trialEndYearlyOfferFor(trialUser(), OPENS - 1, YEARLY)).toBeNull()
    expect(trialEndYearlyOfferFor(trialUser(), at, YEARLY)).toEqual({
      kind: 'trial_end_yearly',
      couponId: 'test-yearly-coupon',
      percentOff: 50,
      startsAt: OPENS,
      endsAt: CLOSES,
      trialEndsAt: TRIAL_END,
    })
    expect(trialEndYearlyOfferFor(trialUser(), CLOSES, YEARLY)).toBeNull()
    expect(trialEndYearlyOfferFor(trialUser({ proSubscriptionId: 'sub_1' }), at, YEARLY)).toBeNull()
    expect(trialEndYearlyOfferFor(trialUser({ compPlan: 'business' }), at, YEARLY)).toBeNull()
    expect(trialEndYearlyOfferFor(trialUser({ trialOfferRedeemedAt: new Date(at - HOUR) }), at, YEARLY)).toBeNull()
  })

  it('a personal yearly offer wins over it; a personal monthly one only over the first month', () => {
    const yearlyPersonal = trialUser({ personalOffer: { couponId: 'p', endsAt: new Date(CLOSES + DAY), interval: 'year' } })
    expect(trialOfferEligibility(yearlyPersonal, at, 'c', 'year')).toBe('personal_offer')
    expect(trialOfferEligibility(yearlyPersonal, at, 'c', 'month')).toBe('eligible')
    const monthlyPersonal = trialUser({ personalOffer: { couponId: 'p', endsAt: new Date(CLOSES + DAY) } })
    expect(trialEndYearlyOfferFor(monthlyPersonal, at, YEARLY)).not.toBeNull()
  })

  it('resolves from the setting with the coupon\'s own percentage, next to the first month off', async () => {
    process.env.TRIAL_END_YEARLY_OFFER = JSON.stringify({ enabled: false })
    expect(await resolveTrialEndYearlyOffer(trialUser(), at)).toBeNull()
    process.env.TRIAL_END_YEARLY_OFFER = JSON.stringify({ couponId: 'test-yearly-coupon' })
    coupons['test-yearly-coupon'].percent_off = 45
    const offers = await resolveTrialEndOffers(trialUser(), at)
    expect(offers.monthly).toMatchObject({ kind: 'trial_end_monthly', percentOff: 25 })
    expect(offers.yearly).toMatchObject({ kind: 'trial_end_yearly', couponId: 'test-yearly-coupon', percentOff: 45 })
  })

  it('stands alone when the monthly coupon is missing, and goes when disabled', async () => {
    process.env.TRIAL_END_YEARLY_OFFER = JSON.stringify({ couponId: 'test-yearly-coupon' })
    couponId = null
    expect(await resolveTrialEndOffers(trialUser(), at)).toMatchObject({ monthly: null, yearly: { percentOff: 50 } })
    process.env.TRIAL_END_YEARLY_OFFER = JSON.stringify({ couponId: 'test-yearly-coupon', enabled: false })
    expect(await resolveTrialEndYearlyOffer(trialUser(), at)).toBeNull()
  })

  it('is the yearly offer a checkout takes, after any founding, Black Friday or launch offer', async () => {
    process.env.TRIAL_END_YEARLY_OFFER = JSON.stringify({ couponId: 'test-yearly-coupon' })
    expect(await yearlyOfferNow(trialUser(), at)).toEqual({
      kind: 'trial_end',
      couponId: 'test-yearly-coupon',
      percentOff: 50,
      endsAt: CLOSES,
    })
    process.env.LAUNCH_OFFER = JSON.stringify({
      couponId: 'test-launch-coupon',
      percentOff: 35,
      startsAt: new Date(TRIAL_END - 5 * DAY).toISOString(),
      endsAt: new Date(TRIAL_END + 5 * DAY).toISOString(),
    })
    try {
      expect(await yearlyOfferNow(trialUser(), at)).toMatchObject({ kind: 'launch', percentOff: 35 })
    } finally {
      delete process.env.LAUNCH_OFFER
    }
    expect(await yearlyOfferNow(trialUser(), CLOSES)).toBeNull()
  })

  it('quotes the first year off the plan\'s yearly list price', () => {
    expect(trialEndYearlyOfferPrices(50)).toEqual({
      priceUsd: Math.round(PLANS.builder.yearlyUsd * 50) / 100,
      fullUsd: PLANS.builder.yearlyUsd,
    })
  })
})
