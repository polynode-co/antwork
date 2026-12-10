/**
 * A failed renewal (`billing/past-due.ts`): the plan holds for
 * `PAST_DUE_GRACE_DAYS` from the first failed attempt, then gives Free's
 * limits until a payment goes through. Both billing models that carry a
 * subscription status follow it: the plans (`proPastDueSince`) and the old
 * model (`subscriptionPastDueSince`).
 */
import {
  PAST_DUE_GRACE_DAYS,
  daysPastDue,
  pastDueGraceEnd,
  pastDueGraceLapsed,
} from '@/lib/billing/past-due'
import { entitledPaidPlanOf, hasProAccess, paidPlanOf, resolvePlanEntitlements } from '@/lib/billing/entitlements'
import { resolveEntitledPlan } from '@/lib/plan-limits'
import { pastDueDetailOf } from '@/lib/billing/plans-summary'

const DAY = 86_400_000
const NOW = Date.parse('2026-12-10T12:00:00Z')
const ts = (ms: number) => ({ toMillis: () => ms })

const payer = (extra: Record<string, unknown> = {}) => ({
  proSubscriptionId: 'sub_1',
  proStatus: 'past_due',
  proPlan: 'business',
  // Paying ended the trial long ago.
  proTrialEndsAt: ts(NOW - 90 * DAY),
  ...extra,
})

describe('the grace', () => {
  it('is seven days by default', () => {
    expect(PAST_DUE_GRACE_DAYS).toBe(7)
    expect(pastDueGraceEnd(ts(NOW))).toBe(NOW + 7 * DAY)
  })

  it('reads every stored shape of the stamp, and nothing else', () => {
    expect(pastDueGraceEnd(new Date(NOW))).toBe(NOW + 7 * DAY)
    expect(pastDueGraceEnd(new Date(NOW).toISOString())).toBe(NOW + 7 * DAY)
    expect(pastDueGraceEnd({ toDate: () => new Date(NOW) })).toBe(NOW + 7 * DAY)
    expect(pastDueGraceEnd(undefined)).toBeNull()
    expect(pastDueGraceEnd('not a date')).toBeNull()
  })

  it('lapses only for a past-due subscription that is stamped and past it', () => {
    const since = ts(NOW - 8 * DAY)
    expect(pastDueGraceLapsed('past_due', since, NOW)).toBe(true)
    expect(pastDueGraceLapsed('past_due', ts(NOW - 6 * DAY), NOW)).toBe(false)
    // Not stamped yet: the failure was just seen, so the plan holds.
    expect(pastDueGraceLapsed('past_due', undefined, NOW)).toBe(false)
    expect(pastDueGraceLapsed('active', since, NOW)).toBe(false)
  })

  it('counts whole days to recover', () => {
    expect(daysPastDue(ts(NOW - 3.5 * DAY), NOW)).toBe(3)
    expect(daysPastDue(undefined, NOW)).toBeNull()
  })
})

describe('plans: a paid plan past due', () => {
  it('keeps its limits inside the grace', () => {
    const user = payer({ proPastDueSince: ts(NOW - 2 * DAY) })
    const e = resolvePlanEntitlements(user, NOW)
    expect(e.tier).toBe('business')
    expect(e.accountLimit).toBe(10)
    expect(entitledPaidPlanOf(user, NOW)).toBe('business')
    expect(hasProAccess(user, NOW)).toBe(true)
  })

  it('keeps them before the failure is stamped', () => {
    expect(resolvePlanEntitlements(payer(), NOW).tier).toBe('business')
  })

  it('gives the plan back on read to a customer already past due, whatever the legacy plan field says', () => {
    // Went past due before the grace existed: no stamp, and the old `plan`
    // field reads free. Entitled as soon as this is deployed, with no webhook.
    const user = payer({ plan: 'free', subscriptionStatus: 'canceled' })
    expect(resolvePlanEntitlements(user, NOW).tier).toBe('business')
    expect(hasProAccess(user, NOW)).toBe(true)
  })

  it("gives Free's limits once the grace is over, while the subscription stays live", () => {
    const user = payer({ proPastDueSince: ts(NOW - 8 * DAY) })
    const e = resolvePlanEntitlements(user, NOW)
    expect(e.tier).toBe('free')
    expect(e.accountLimit).toBe(2)
    expect(hasProAccess(user, NOW)).toBe(false)
    // Still a subscriber: Stripe is retrying, and paying restores the plan.
    expect(paidPlanOf(user)).toBe('business')
  })

  it('restores the plan as soon as the subscription is paid', () => {
    const user = payer({ proStatus: 'active', proPastDueSince: ts(NOW - 12 * DAY) })
    expect(resolvePlanEntitlements(user, NOW).tier).toBe('business')
  })

  it('tells the app what failed and until when', () => {
    expect(pastDueDetailOf(payer({ proPastDueSince: ts(NOW), proPastDueInvoiceUrl: 'https://invoice.stripe.com/i/x' }))).toEqual({
      plan: 'business',
      graceEndsAt: new Date(NOW + 7 * DAY).toISOString(),
      invoiceUrl: 'https://invoice.stripe.com/i/x',
    })
    expect(pastDueDetailOf(payer())).toMatchObject({ graceEndsAt: null, invoiceUrl: null })
    expect(pastDueDetailOf(payer({ proStatus: 'active' }))).toBeNull()
    expect(pastDueDetailOf(undefined)).toBeNull()
    // Only a Stripe https link is passed on to the button.
    expect(pastDueDetailOf(payer({ proPastDueInvoiceUrl: 'javascript:alert(1)' }))?.invoiceUrl).toBeNull()
  })
})

describe('old model: a legacy subscription past due', () => {
  it('keeps Pro inside the grace, and before the stamp', () => {
    expect(resolveEntitledPlan('pro', 'past_due', new Date(NOW - 2 * DAY), NOW)).toBe('pro')
    expect(resolveEntitledPlan('pro', 'past_due', undefined, NOW)).toBe('pro')
  })

  it('drops to Free after it', () => {
    expect(resolveEntitledPlan('pro', 'past_due', new Date(NOW - 8 * DAY), NOW)).toBe('free')
  })

  it('leaves every other status as it was', () => {
    expect(resolveEntitledPlan('pro', 'active', undefined, NOW)).toBe('pro')
    expect(resolveEntitledPlan('pro', 'trialing', undefined, NOW)).toBe('pro')
    for (const status of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired']) {
      expect(resolveEntitledPlan('pro', status, new Date(NOW), NOW)).toBe('free')
    }
  })
})
