/**
 * The trial-end monthly offer (`trial-end-offer.ts`): its window from the
 * trial's end, once per person, and never next to another offer. Invented
 * values throughout: the real terms are server configuration
 * (`TRIAL_END_MONTHLY_OFFER`).
 */

let flagValue: string | boolean | undefined = undefined
let flagCalls = 0
let posthogConfigured = true
jest.mock('@/lib/posthog-server-client', () => ({
  getPostHogServerClient: () =>
    posthogConfigured
      ? {
          getFeatureFlag: async () => {
            flagCalls += 1
            return flagValue
          },
        }
      : null,
}))

import {
  hasEverPaid,
  monthlyOfferPrice,
  trialEndMonthlyOfferConfig,
  trialEndMonthlyOfferFor,
  trialEndOfferFlagOn,
  trialEndOfferPrices,
} from '@/lib/billing/trial-end-offer'
import { resolveTrialEndMonthlyOffer } from '@/lib/billing/trial-end-offer-server'
import { PLANS } from '@/lib/billing/entitlements'

const DAY = 86_400_000
const TRIAL_END = Date.parse('2031-03-01T12:00:00Z')
const CLOSES = Date.parse('2031-12-31T00:00:00Z')
const CONFIG = { couponId: 'test-trial-end-coupon', percentOff: 25, windowDays: 7, endsAt: CLOSES }
const RAW = JSON.stringify({ couponId: 'test-trial-end-coupon', percentOff: 25, windowDays: 7, endsAt: '2031-12-31T00:00:00Z' })
const trialUser = (extra: Record<string, unknown> = {}) => ({ proTrialEndsAt: new Date(TRIAL_END), ...extra })

afterEach(() => {
  delete process.env.TRIAL_END_MONTHLY_OFFER
  delete process.env.LAUNCH_OFFER
  flagValue = undefined
  flagCalls = 0
  posthogConfigured = true
})

describe('the setting (TRIAL_END_MONTHLY_OFFER)', () => {
  it('reads coupon, percentage, window and end, the window defaulting to 7 days', () => {
    expect(trialEndMonthlyOfferConfig(RAW)).toEqual(CONFIG)
    const { windowDays: _omitted, ...rest } = JSON.parse(RAW)
    expect(trialEndMonthlyOfferConfig(JSON.stringify(rest))?.windowDays).toBe(7)
  })

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['not JSON', '{nope'],
    ['without a coupon', JSON.stringify({ percentOff: 25, endsAt: '2031-12-31T00:00:00Z' })],
    ['with a blank coupon', JSON.stringify({ couponId: ' ', percentOff: 25, endsAt: '2031-12-31T00:00:00Z' })],
    ['with a percentage out of range', JSON.stringify({ couponId: 'c', percentOff: 100, endsAt: '2031-12-31T00:00:00Z' })],
    ['with a window of zero days', JSON.stringify({ couponId: 'c', percentOff: 25, windowDays: 0, endsAt: '2031-12-31T00:00:00Z' })],
    ['without an end', JSON.stringify({ couponId: 'c', percentOff: 25 })],
  ])('is no offer, without throwing, %s', (_label, raw) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    expect(trialEndMonthlyOfferConfig(raw)).toBeNull()
    process.env.TRIAL_END_MONTHLY_OFFER = raw ?? ''
    expect(trialEndMonthlyOfferFor(trialUser(), TRIAL_END + DAY)).toBeNull()
    warn.mockRestore()
  })
})

describe('the window', () => {
  const offerAt = (nowMs: number, user: Record<string, unknown> = trialUser()) =>
    trialEndMonthlyOfferFor(user, nowMs, { config: CONFIG })

  it('opens at the trial end and closes windowDays later', () => {
    expect(offerAt(TRIAL_END - 1)).toBeNull()
    expect(offerAt(TRIAL_END)).toEqual({
      kind: 'trial_end_monthly',
      couponId: 'test-trial-end-coupon',
      percentOff: 25,
      startsAt: TRIAL_END,
      endsAt: TRIAL_END + 7 * DAY,
    })
    expect(offerAt(TRIAL_END + 7 * DAY - 1)?.endsAt).toBe(TRIAL_END + 7 * DAY)
    expect(offerAt(TRIAL_END + 7 * DAY)).toBeNull()
  })

  it('is cut short by the offer end, and never opens for a trial ending after it', () => {
    const config = { ...CONFIG, endsAt: TRIAL_END + 3 * DAY }
    expect(trialEndMonthlyOfferFor(trialUser(), TRIAL_END + DAY, { config })?.endsAt).toBe(TRIAL_END + 3 * DAY)
    expect(trialEndMonthlyOfferFor(trialUser(), TRIAL_END + 3 * DAY, { config })).toBeNull()
    const late = { ...CONFIG, endsAt: TRIAL_END - 1 }
    expect(trialEndMonthlyOfferFor(trialUser(), TRIAL_END + DAY, { config: late })).toBeNull()
    expect(trialEndMonthlyOfferFor(trialUser(), TRIAL_END - DAY, { config: late, upcoming: true })).toBeNull()
  })

  it('upcoming answers for a trial still running, with the window it will open', () => {
    const offer = trialEndMonthlyOfferFor(trialUser(), TRIAL_END - 2 * DAY, { config: CONFIG, upcoming: true })
    expect(offer).toMatchObject({ startsAt: TRIAL_END, endsAt: TRIAL_END + 7 * DAY })
    // After the end, upcoming is the same as open.
    expect(trialEndMonthlyOfferFor(trialUser(), TRIAL_END + 8 * DAY, { config: CONFIG, upcoming: true })).toBeNull()
  })

  it('needs a trial: someone who never had one gets nothing', () => {
    expect(offerAt(TRIAL_END + DAY, {})).toBeNull()
    expect(trialEndMonthlyOfferFor(undefined, TRIAL_END + DAY, { config: CONFIG })).toBeNull()
  })
})

describe('once per person', () => {
  it('never for someone who has paid: live, cancelled or ended', () => {
    for (const paid of [
      { proSubscriptionId: 'sub_1', proStatus: 'active' },
      { proSubscriptionId: 'sub_1', proStatus: 'canceled' },
      { proPlanEndedAt: new Date(TRIAL_END - DAY) },
    ]) {
      expect(hasEverPaid(paid)).toBe(true)
      expect(trialEndMonthlyOfferFor(trialUser(paid), TRIAL_END + DAY, { config: CONFIG })).toBeNull()
    }
    expect(hasEverPaid(trialUser())).toBe(false)
  })

  it('never for a comp', () => {
    expect(trialEndMonthlyOfferFor(trialUser({ compPlan: 'business' }), TRIAL_END + DAY, { config: CONFIG })).toBeNull()
    expect(trialEndMonthlyOfferFor(trialUser({ accountAllowance: null }), TRIAL_END + DAY, { config: CONFIG })).toBeNull()
  })

  it('the trial is stamped once, so the window is too: a later visit is past it', () => {
    expect(trialEndMonthlyOfferFor(trialUser(), TRIAL_END + 30 * DAY, { config: CONFIG })).toBeNull()
  })
})

describe('another offer wins', () => {
  it('the founding offer', () => {
    const user = trialUser({ foundingOfferEndsAt: new Date(TRIAL_END + 10 * DAY) })
    expect(trialEndMonthlyOfferFor(user, TRIAL_END + DAY, { config: CONFIG })).toBeNull()
  })

  it('the launch offer', () => {
    process.env.LAUNCH_OFFER = JSON.stringify({
      couponId: 'test-launch-coupon',
      percentOff: 35,
      startsAt: new Date(TRIAL_END - DAY).toISOString(),
      endsAt: new Date(TRIAL_END + 2 * DAY).toISOString(),
    })
    expect(trialEndMonthlyOfferFor(trialUser(), TRIAL_END + DAY, { config: CONFIG })).toBeNull()
    // Once the launch window is over, the monthly offer's own window is open again.
    expect(trialEndMonthlyOfferFor(trialUser(), TRIAL_END + 3 * DAY, { config: CONFIG })).not.toBeNull()
  })

  it('the Black Friday offer, while it runs', () => {
    const bf = PLANS.blackFridayOffer
    if (!bf.enabled) return
    const start = Date.parse(bf.startsAt)
    const user = { proTrialEndsAt: new Date(start) }
    expect(trialEndMonthlyOfferFor(user, start + DAY, { config: { ...CONFIG, endsAt: start + 30 * DAY } })).toBeNull()
  })

  it('a personal monthly offer', () => {
    const user = trialUser({ personalOffer: { couponId: 'half', endsAt: new Date(TRIAL_END + 5 * DAY) } })
    expect(trialEndMonthlyOfferFor(user, TRIAL_END + DAY, { config: CONFIG })).toBeNull()
  })
})

describe('the flag (trial-end-monthly-offer)', () => {
  beforeEach(() => {
    process.env.TRIAL_END_MONTHLY_OFFER = RAW
  })

  it('on for true or the test variant only', () => {
    expect(trialEndOfferFlagOn(true)).toBe(true)
    expect(trialEndOfferFlagOn('test')).toBe(true)
    for (const off of [false, 'control', undefined, null, '']) expect(trialEndOfferFlagOn(off)).toBe(false)
  })

  it('gives the offer only with the flag on', async () => {
    flagValue = true
    expect(await resolveTrialEndMonthlyOffer('u1', trialUser(), TRIAL_END + DAY)).not.toBeNull()
    flagValue = 'control'
    expect(await resolveTrialEndMonthlyOffer('u1', trialUser(), TRIAL_END + DAY)).toBeNull()
    posthogConfigured = false
    flagValue = true
    expect(await resolveTrialEndMonthlyOffer('u1', trialUser(), TRIAL_END + DAY)).toBeNull()
  })

  it('asks PostHog only for someone inside a window', async () => {
    flagValue = true
    expect(await resolveTrialEndMonthlyOffer('u1', trialUser(), TRIAL_END + 30 * DAY)).toBeNull()
    expect(await resolveTrialEndMonthlyOffer('u1', trialUser({ proSubscriptionId: 'sub_1' }), TRIAL_END + DAY)).toBeNull()
    expect(flagCalls).toBe(0)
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
