import { readFileSync } from 'fs'
import {
  activeFoundingOfferEnd,
  hasProAccess,
  PLANS,
  resolvePlanEntitlements,
} from '@/lib/billing/entitlements'
import { capTierFromUser } from '@/lib/posts/daily-cap-limits'

/**
 * The Free / Pro / Business plans: who gets which limits.
 *
 * Fails closed like the rest of billing: anything unreadable is Free, never a
 * paid plan, because a wrong Free is a support message and a wrong paid plan
 * is product given away without anyone noticing. The one exception is a live
 * subscription missing `proPlan`, which reads as Business (see `paidPlanOf`).
 */

const NOW = Date.parse('2026-11-01T12:00:00Z')
const DAY = 86_400_000

describe('plan figures', () => {
  it('are the ones the pricing review settled on', () => {
    expect(PLANS.free).toEqual({ accounts: 2, postsPerMonth: 10, analytics: false })
    expect(PLANS.builder).toEqual({
      accounts: 3,
      postsPerMonth: null,
      analytics: true,
      monthlyUsd: 15,
      yearlyUsd: 144,
    })
    expect(PLANS.business).toEqual({
      accounts: 10,
      postsPerMonth: null,
      analytics: true,
      monthlyUsd: 29,
      yearlyUsd: 276,
      extraAccountMonthlyUsd: 3,
      extraAccountYearlyUsd: 29,
    })
    expect(PLANS.trialDays).toBe(14)
    expect(PLANS.trialPlan).toBe('builder')
  })
})

describe('resolvePlanEntitlements', () => {
  it('gives Free to a user with nothing on their document', () => {
    expect(resolvePlanEntitlements({}, NOW)).toEqual({
      tier: 'free',
      accountLimit: 2,
      postsPerMonth: 10,
      analytics: false,
      trialEndsAt: null,
    })
    expect(resolvePlanEntitlements(undefined, NOW).tier).toBe('free')
  })

  it("gives Pro's limits inside the trial", () => {
    const end = NOW + 3 * DAY
    expect(resolvePlanEntitlements({ proTrialEndsAt: new Date(end) }, NOW)).toEqual({
      tier: 'trial',
      accountLimit: 3,
      postsPerMonth: null,
      analytics: true,
      trialEndsAt: end,
    })
  })

  it('drops to Free the moment the trial ends', () => {
    expect(resolvePlanEntitlements({ proTrialEndsAt: new Date(NOW) }, NOW).tier).toBe('free')
    expect(resolvePlanEntitlements({ proTrialEndsAt: new Date(NOW - DAY) }, NOW).tier).toBe(
      'free'
    )
  })

  it('reads a Firestore Timestamp as well as a Date', () => {
    const timestamp = { toMillis: () => NOW + DAY }
    expect(resolvePlanEntitlements({ proTrialEndsAt: timestamp }, NOW).tier).toBe('trial')
  })

  it('gives the paid plan to a live subscription, including while Stripe retries a card', () => {
    for (const proStatus of ['active', 'trialing', 'past_due']) {
      expect(
        resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus, proPlan: 'builder' }, NOW)
      ).toEqual({
        tier: 'builder',
        accountLimit: 3,
        postsPerMonth: null,
        analytics: true,
        trialEndsAt: null,
      })
      expect(
        resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus, proPlan: 'business' }, NOW)
          .accountLimit
      ).toBe(10)
    }
  })

  it('reads a live subscription without proPlan as Business, never cutting a payer', () => {
    expect(
      resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus: 'active' }, NOW).tier
    ).toBe('business')
    expect(
      resolvePlanEntitlements(
        { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency' },
        NOW
      ).tier
    ).toBe('business')
  })

  it('a paid plan wins over a trial still running', () => {
    expect(
      resolvePlanEntitlements(
        {
          proSubscriptionId: 'sub_1',
          proStatus: 'active',
          proPlan: 'business',
          proTrialEndsAt: new Date(NOW + DAY),
        },
        NOW
      ).tier
    ).toBe('business')
  })

  it('does not give Pro to a subscription that has ended or never started', () => {
    for (const proStatus of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired', '']) {
      expect(
        resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus }, NOW).tier
      ).toBe('free')
    }
    // A status with no subscription id is not Pro either.
    expect(resolvePlanEntitlements({ proStatus: 'active' }, NOW).tier).toBe('free')
  })

  it('keeps an explicit null allowance as the comp', () => {
    expect(resolvePlanEntitlements({ accountAllowance: null }, NOW)).toEqual({
      tier: 'comped',
      accountLimit: null,
      postsPerMonth: null,
      analytics: true,
      trialEndsAt: null,
    })
  })

  it('ignores a numeric per-account allowance, which belongs to the old pricing', () => {
    expect(
      resolvePlanEntitlements(
        { accountAllowance: 2, proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' },
        NOW
      ).accountLimit
    ).toBe(10)
  })
})

describe('paid plans and the daily caps', () => {
  it('puts paid and trial users on the paid caps', () => {
    expect(capTierFromUser({ proSubscriptionId: 'sub_1', proStatus: 'active' })).toBe('paid')
    expect(capTierFromUser({ proTrialEndsAt: new Date(Date.now() + DAY) })).toBe('paid')
  })

  it('leaves an ended trial and a cancelled plan on the free caps', () => {
    expect(capTierFromUser({ proTrialEndsAt: new Date(Date.now() - DAY) })).toBe('free')
    expect(capTierFromUser({ proSubscriptionId: 'sub_1', proStatus: 'canceled' })).toBe('free')
  })

  it('changes nothing for a per-account user', () => {
    expect(hasProAccess({ accountSubscriptionId: 'sub_acc' }, NOW)).toBe(false)
    expect(capTierFromUser({ accountSubscriptionId: 'sub_acc' })).toBe('paid')
    expect(capTierFromUser({})).toBe('free')
  })
})

describe('the MCP twin', () => {
  it('treats the same subscription statuses as Pro', () => {
    const python = readFileSync('agent-service/app/billing/entitlements.py', 'utf8')
    const ts = readFileSync('src/lib/billing/entitlements.ts', 'utf8')
    const statuses = (block: string | undefined) =>
      new Set([...(block ?? '').matchAll(/['"](\w+)['"]/g)].map((m) => m[1]))
    expect(statuses(python.match(/PRO_STATUSES = frozenset\(\{([^}]+)\}\)/)?.[1])).toEqual(
      statuses(ts.match(/PRO_STATUSES = new Set\(\[([^\]]+)\]\)/)?.[1])
    )
    expect(statuses(ts.match(/PRO_STATUSES = new Set\(\[([^\]]+)\]\)/)?.[1]).size).toBe(3)
  })
})

describe('the founding offer', () => {
  it('is half off, once, so the first year of a yearly plan', () => {
    expect(PLANS.foundingOffer).toEqual({ couponId: 'founding-50-first-year', percentOff: 50 })
  })

  it('runs until foundingOfferEndsAt and not a moment after', () => {
    const end = NOW + 3 * DAY
    expect(activeFoundingOfferEnd({ foundingOfferEndsAt: new Date(end) }, NOW)).toBe(end)
    expect(activeFoundingOfferEnd({ foundingOfferEndsAt: new Date(end) }, end)).toBeNull()
  })

  it('belongs to nobody who was not given one', () => {
    expect(activeFoundingOfferEnd({}, NOW)).toBeNull()
    expect(activeFoundingOfferEnd(undefined, NOW)).toBeNull()
  })
})
