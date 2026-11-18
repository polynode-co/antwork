/**
 * What a paid card's button says and where it goes, around the one trial an
 * account gets: "Start N-day trial" before it, "Get X" inside it (a link under it moves the trial there)
 * (same end date), "Keep X after the trial" on the trial's own card, and the
 * normal "Upgrade to X" once it is used.
 */
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
jest.mock('@/components/marketing/start-link', () => ({ StartLink: () => null }))
jest.mock('@/i18n/routing', () => ({ Link: () => null }))
jest.mock('@/contexts/subscription-context', () => ({ useSubscriptionContext: () => ({}) }))
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({}) }))
jest.mock('@/lib/analytics', () => ({ trackEvent: () => {} }))

import { planAction, type Reader } from '@/components/pricing/plan-cards'
import { PAID_PLANS, PLANS, type PaidPlan } from '@/lib/billing/entitlements'
import type { PlansSummary } from '@/lib/billing/plans-summary'

/** Copy that shows the key and its values, so the test reads which line was chosen. */
const copy = {
  t: (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.entries(values).filter(([k]) => ['plan', 'trial'].includes(k)).map(([k, v]) => `${k}=${v}`).join(',')})` : key,
  name: (plan: string) => plan,
} as never

function reader(over: Partial<PlansSummary> | null, signedIn = true): Reader {
  const plans = over === null ? null : ({ proInterval: null, ...over } as PlansSummary)
  const tier = plans?.tier ?? null
  const paidTier = tier && (PAID_PLANS as readonly string[]).includes(tier) ? (tier as PaidPlan) : null
  const trialPlan = tier === 'trial' ? (plans?.trialPlan ?? 'builder') : null
  return {
    resolving: false,
    yearlyOffer: null,
    signedIn,
    plans,
    tier,
    paidTier,
    trialPlan,
    currentCard: tier === 'free' ? 'free' : (trialPlan ?? paidTier),
    canTrial: plans?.canTrial === true,
  }
}

// Links carry the public plan id: Pro is `pro`, never the internal `builder`.
const slug = (plan: string) => (plan === 'builder' ? 'pro' : plan)
const trialHref = (plan: string) => `/pricing?start=${slug(plan)}&interval=month&trial=1`

describe('signed out', () => {
  it.each(['business', 'scale', 'agency'] as const)('%s starts its trial through sign-up', (plan) => {
    expect(planAction(plan, 'month', reader(null, false), copy)).toMatchObject({
      kind: 'link',
      href: trialHref(plan),
      label: `${plan}.cta(trial=${PLANS.trialDays})`,
      trial: true,
    })
  })

  it("Pro starts an account, whose trial is Pro's", () => {
    expect(planAction('builder', 'month', reader(null, false), copy)).toEqual({
      kind: 'start',
      label: `builder.cta(trial=${PLANS.trialDays})`,
    })
  })
})

describe('inside the trial', () => {
  const trying = reader({ tier: 'trial', trialPlan: 'business', canTrial: true, trialEndsAt: '2026-11-05T00:00:00Z' })

  it("badges the trial plan's card, which is kept by paying", () => {
    expect(trying.currentCard).toBe('business')
    expect(planAction('business', 'month', trying, copy)).toMatchObject({
      href: '/pricing?start=business&interval=month',
      label: 'current.keep(plan=business)',
    })
  })

  it.each(['builder', 'scale', 'agency'] as const)('buys %s now, or moves the trial to it from the link under', (plan) => {
    const action = planAction(plan, 'month', trying, copy)
    expect(action).toMatchObject({
      href: `/pricing?start=${slug(plan)}&interval=month`,
      label: `current.get(plan=${plan})`,
      alt: { href: trialHref(plan), label: 'current.switchTrialAlt()' },
    })
    expect(action).not.toHaveProperty('trial')
  })

  it('still offers the move when the trial end is unknown', () => {
    const noEnd = reader({ tier: 'trial', trialPlan: 'business', canTrial: true, trialEndsAt: null })
    expect(planAction('scale', 'month', noEnd, copy)).toMatchObject({
      alt: { href: trialHref('scale'), label: 'current.switchTrialAltNoDate' },
    })
  })
})

describe('before any trial', () => {
  it.each(PAID_PLANS)('offers a fresh trial of %s', (plan) => {
    expect(planAction(plan, 'year', reader({ tier: 'free', canTrial: true }), copy)).toMatchObject({
      href: `/pricing?start=${slug(plan)}&interval=year&trial=1`,
      label: `${plan}.cta(trial=${PLANS.trialDays})`,
    })
  })
})

describe('after the trial', () => {
  it.each(PAID_PLANS)('buys %s at checkout', (plan) => {
    const action = planAction(plan, 'month', reader({ tier: 'free', canTrial: false }), copy)
    expect(action).toMatchObject({ href: `/pricing?start=${slug(plan)}&interval=month`, label: `current.upgrade(plan=${plan})` })
    expect(action).not.toHaveProperty('trial')
  })

  it('switches a payer in place on /billing, never into a trial', () => {
    expect(planAction('agency', 'month', reader({ tier: 'builder', canTrial: false, proInterval: 'month' }), copy)).toMatchObject({
      href: '/billing?plan=agency&interval=month',
      label: 'current.switch(plan=agency)',
    })
  })
})
