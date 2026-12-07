import {
  LIFETIME_PLANS,
  LIFETIME_TIERS,
  PLANS,
  billsExtraAccounts,
  hasProAccess,
  onPlanBillingExtras,
  planHasFeature,
  isComped,
  lifetimeCodesOf,
  lifetimePlanOf,
  publicPlanId,
  resolvePlanEntitlements,
  trialStatus,
} from '@/lib/billing/entitlements'
import { canBuyXCredits } from '@/lib/billing/x-credits-rules'
import { capTierFromUser } from '@/lib/posts/daily-cap-limits'

/**
 * The lifetime plan (#2878): AppSumo codes, stacked one to four on the
 * account that redeems them (`users/<uid>.appsumoCodes`, the redeemed codes'
 * ids). One code is Pro, two Business, three Scale, four Agency: 10, 25, 50
 * and 100 accounts and GB, the named plan's posts, tools and features (the
 * Agency features on lifetime Agency), never billed, with no X posts included, so every X
 * post spends an X credit.
 */

const NOW = Date.parse('2027-01-20T12:00:00Z')
const DAY = 86_400_000
const codes = (n: number) => Array.from({ length: n }, (_, i) => `code${i}`)
const ltd = (n: number, extra: Record<string, unknown> = {}) => ({ billingModel: 'plans', appsumoCodes: codes(n), ...extra })

describe('lifetime tiers', () => {
  it('stack: one code is Pro, two Business, three Scale, four Agency', () => {
    expect(lifetimePlanOf(ltd(1))).toBe('builder')
    expect(lifetimePlanOf(ltd(2))).toBe('business')
    expect(lifetimePlanOf(ltd(3))).toBe('scale')
    expect(lifetimePlanOf(ltd(4))).toBe('agency')
  })

  it('none without a code, and a malformed field is no code', () => {
    expect(lifetimePlanOf(ltd(0))).toBeNull()
    expect(lifetimePlanOf({})).toBeNull()
    expect(lifetimePlanOf(undefined)).toBeNull()
    expect(lifetimePlanOf({ appsumoCodes: 'code0' })).toBeNull()
    expect(lifetimeCodesOf({ appsumoCodes: ['a', 7, '', null, 'b'] })).toBe(2)
  })

  it('never passes Agency, whatever is stored', () => {
    expect(lifetimePlanOf(ltd(5))).toBe('agency')
    expect(lifetimeCodesOf(ltd(5))).toBe(4)
  })

  it('hold the figures that were sold: 10, 25, 50 and 100 accounts, with as many GB', () => {
    const sold = (n: number) => {
      const e = resolvePlanEntitlements(ltd(n), NOW)
      return { accounts: e.accountLimit, gb: e.mediaStorageGb, posts: e.postsPerMonth }
    }
    expect(sold(1)).toEqual({ accounts: 10, gb: 10, posts: null })
    expect(sold(2)).toEqual({ accounts: 25, gb: 25, posts: null })
    expect(sold(3)).toEqual({ accounts: 50, gb: 50, posts: null })
    expect(sold(4)).toEqual({ accounts: 100, gb: 100, posts: null })
  })

  it('stack to four codes, one tier each', () => {
    expect(LIFETIME_PLANS).toEqual(['builder', 'business', 'scale', 'agency'])
    expect(PLANS.lifetime.maxCodes).toBe(4)
    expect(PLANS.lifetime.maxCodes).toBe(LIFETIME_TIERS.length)
  })

  it('leave the monthly and yearly plans as they are', () => {
    expect(resolvePlanEntitlements({ billingModel: 'plans', compPlan: 'builder' }, NOW).accountLimit).toBe(PLANS.builder.accounts)
    expect(PLANS.builder.accounts).not.toBe(LIFETIME_TIERS[0].accounts)
  })

  it('sell no extra accounts: lifetime Agency stops at its 100', () => {
    const e = resolvePlanEntitlements(ltd(4), NOW)
    expect(e.tier).toBe('agency')
    expect(billsExtraAccounts(e.tier)).toBe(true)
    expect(onPlanBillingExtras(e)).toBe(false)
    expect(onPlanBillingExtras(resolvePlanEntitlements({ billingModel: 'plans', compPlan: 'agency' }, NOW))).toBe(true)
  })
})

describe('lifetime entitlements', () => {
  it('read as the plan they are named after, given and never billed, marked lifetime', () => {
    const e = resolvePlanEntitlements(ltd(2), NOW)
    expect(e.tier).toBe('business')
    expect(e.comped).toBe(true)
    expect(e.lifetime).toBe(true)
    expect(e.analytics).toBe(true)
    expect(e.discovery).toBe(true)
    expect(e.recurring).toBe(true)
    expect(e.teammates).toBe(true)
    expect(e.features).toEqual(PLANS.business.features)
    expect(e.trialEndsAt).toBeNull()
  })

  it('give lifetime Agency the Agency features: approvals, client links, roles and reports', () => {
    const e = resolvePlanEntitlements(ltd(4), NOW)
    expect(e.features).toEqual(PLANS.agency.features)
    for (const feature of ['approvals', 'clientLinks', 'roles', 'reports'] as const) {
      expect(planHasFeature(e, feature)).toBe(true)
    }
    expect(e.analytics && e.comments && e.teammates).toBe(true)
    expect(e.workspaceLimit).toBeNull()
    // Still the lifetime tier's 100 accounts, never billed extras.
    expect(e.accountLimit).toBe(100)
    expect(onPlanBillingExtras(e)).toBe(false)
  })

  it('keep the Agency features off the three lower tiers', () => {
    for (const n of [1, 2, 3]) {
      expect(Object.values(resolvePlanEntitlements(ltd(n), NOW).features).some(Boolean)).toBe(false)
    }
  })

  it('include no X posts: X goes through credits only', () => {
    for (const n of [1, 2, 3, 4]) {
      expect(resolvePlanEntitlements(ltd(n), NOW).x).toEqual({ fairUsePostsPerMonth: 0, linkPostsPerMonth: 0 })
    }
  })

  it('can buy both kinds of X credits', () => {
    expect(canBuyXCredits('post', ltd(1), null)).toBe(true)
    expect(canBuyXCredits('link', ltd(1), null)).toBe(true)
  })

  it('replace the signup trial', () => {
    const user = ltd(1, { proTrialEndsAt: NOW + 5 * DAY, trialPlan: 'scale' })
    const e = resolvePlanEntitlements(user, NOW)
    expect(e.tier).toBe('builder')
    expect(e.lifetime).toBe(true)
    expect(trialStatus(user, NOW)).toBe('none')
  })

  it('count as paid access and as a comp (nothing to buy, never an unpaid owner)', () => {
    expect(hasProAccess(ltd(1), NOW)).toBe(true)
    expect(isComped(ltd(1))).toBe(true)
    expect(capTierFromUser(ltd(1))).toBe('paid')
  })

  it('give way to a live subscription, which is what the owner pays for', () => {
    const payer = ltd(1, { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'scale' })
    const e = resolvePlanEntitlements(payer, NOW)
    expect(e.tier).toBe('scale')
    expect(e.comped).toBe(false)
    expect(e.lifetime).toBeFalsy()
  })

  it('give way to a comp at a plan', () => {
    const e = resolvePlanEntitlements(ltd(1, { compPlan: 'agency' }), NOW)
    expect(e.tier).toBe('agency')
    expect(e.lifetime).toBeFalsy()
  })

  it('drop to Free once the last code is gone, not back into a trial', () => {
    const refunded = ltd(0, { proTrialEndsAt: NOW - DAY })
    const e = resolvePlanEntitlements(refunded, NOW)
    expect(e.tier).toBe('free')
    expect(e.lifetime).toBeFalsy()
    expect(isComped(refunded)).toBe(false)
  })

  it('are never lifetime on any other plan', () => {
    expect(resolvePlanEntitlements({ billingModel: 'plans' }, NOW).lifetime).toBeFalsy()
    expect(publicPlanId('builder')).toBe('pro')
  })
})
