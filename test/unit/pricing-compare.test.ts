import { readFileSync } from 'fs'
import { join } from 'path'

import { PLANS } from '@/lib/billing/entitlements'
import { usd } from '@/lib/billing/plan-copy-vars'
import { QUEUED_POST_CAPS } from '@/lib/posts/daily-cap-limits'
import { PLATFORM_ORDER } from '@/components/socials/platform-brand'
import { NETWORK_COUNT, compareRows } from '@/components/pricing/compare-rows'
import { planCardPrice } from '@/components/pricing/plan-prices'
import { billingHref, readBillingFocus, recommendedPlan } from '@/lib/billing/billing-link'

/**
 * The `/pricing` compare table and the `/billing` cards state the plans, so
 * every value is read from `PLANS` (and the queue cap, the network count from
 * their own constants). These pin that the table says what the plans are.
 */
const rows = Object.fromEntries(compareRows().map((row) => [row.key, row.cells]))

describe('the compare table', () => {
  it('quotes accounts from PLANS, with the extra-account price where a plan bills extras', () => {
    expect(rows.accounts.free).toEqual({ kind: 'number', value: PLANS.free.accounts })
    expect(rows.accounts.builder).toEqual({ kind: 'number', value: PLANS.builder.accounts })
    // Business sells no extras (2026-10-28): just its 10.
    expect(rows.accounts.business).toEqual({ kind: 'number', value: PLANS.business.accounts })
    expect(rows.accounts.agency).toEqual({
      kind: 'then',
      accounts: PLANS.agency.accounts,
      extra: usd(PLANS.agency.extraAccountMonthlyUsd),
    })
  })

  it('caps posts and workspaces only where PLANS does', () => {
    expect(rows.posts.free).toEqual({ kind: 'number', value: PLANS.free.postsPerMonth })
    expect(rows.workspaces.free).toEqual({ kind: 'number', value: PLANS.free.workspaces })
    for (const plan of ['builder', 'business', 'agency'] as const) {
      expect(rows.posts[plan]).toEqual({ kind: 'word', word: 'unlimited' })
      expect(rows.workspaces[plan]).toEqual({ kind: 'word', word: 'unlimited' })
    }
  })

  it('marks analytics, teammates and the Agency features from PLANS', () => {
    for (const plan of ['free', 'builder', 'business', 'agency'] as const) {
      expect(rows.analytics[plan].kind).toBe(PLANS[plan].analytics ? 'yes' : 'no')
      expect(rows.approvals[plan].kind).toBe(PLANS[plan].features.approvals ? 'yes' : 'no')
      expect(rows.clientLink[plan].kind).toBe(PLANS[plan].features.clientLinks ? 'yes' : 'no')
      expect(rows.reports[plan].kind).toBe(PLANS[plan].features.reports ? 'yes' : 'no')
      expect(rows.allClients[plan].kind).toBe(PLANS[plan].features.allClients ? 'yes' : 'no')
    }
    expect(rows.teammates.free).toEqual({ kind: 'no' })
    expect(rows.teammates.builder).toEqual({ kind: 'word', word: 'free' })
    expect(rows.teammates.agency).toEqual({ kind: 'word', word: 'freeRoles' })
  })

  it('reads the queue cap and the network count from their constants', () => {
    expect(rows.queue.free).toEqual({ kind: 'number', value: QUEUED_POST_CAPS.free })
    expect(rows.queue.agency).toEqual({ kind: 'number', value: QUEUED_POST_CAPS.paid })
    expect(NETWORK_COUNT).toBe(PLATFORM_ORDER.length)
  })

  it('types no number into the component', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/pricing/compare-rows.ts'), 'utf8')
    expect(source).not.toMatch(/value: \d/)
  })
})

describe('a card price', () => {
  it('is the monthly price, or the yearly one over twelve', () => {
    expect(planCardPrice('builder', 'month', null).price).toBe(usd(PLANS.builder.monthlyUsd))
    expect(planCardPrice('agency', 'year', null)).toEqual({
      price: usd(PLANS.agency.yearlyUsd / 12),
      yearTotal: usd(PLANS.agency.yearlyUsd),
      was: null,
      firstYear: null,
    })
  })

  it('applies the founding offer to the first year, striking the list price', () => {
    const percent = PLANS.foundingOffer.percentOff
    const price = planCardPrice('business', 'year', percent)
    const first = (PLANS.business.yearlyUsd * (100 - percent)) / 100
    expect(price.was).toBe(usd(PLANS.business.yearlyUsd / 12))
    expect(price.firstYear).toBe(usd(first))
    expect(price.price).toBe(usd(first / 12))
  })

  it('is nothing on Free', () => {
    expect(planCardPrice('free', 'year', 50).price).toBe('0')
  })
})

describe('the link every plan prompt follows', () => {
  it('opens /billing on a plan, with the reason', () => {
    expect(billingHref({ plan: 'business', reason: 'builder_account_limit' })).toBe(
      '/billing?plan=business&reason=builder_account_limit'
    )
    expect(billingHref()).toBe('/billing')
  })

  it('is read back by /billing, dropping what it does not know', () => {
    const read = (query: string) => readBillingFocus(new URLSearchParams(query))
    expect(read('plan=agency&reason=analytics&interval=year')).toEqual({
      plan: 'agency',
      reason: 'analytics',
      interval: 'year',
    })
    expect(read('plan=pro').plan).toBe('builder')
    expect(read('plan=enterprise&reason=nope&interval=week')).toEqual({ plan: null, reason: null, interval: null })
  })

  it('recommends the plan that answers the reason, never the one already held', () => {
    expect(recommendedPlan('analytics', 1, 'free')).toBe('builder')
    expect(recommendedPlan('account_limit', PLANS.builder.accounts + 1, 'free')).toBe('business')
    expect(recommendedPlan('builder_account_limit', 5, 'builder')).toBe('business')
    expect(recommendedPlan('paused', 1, 'builder')).toBe('business')
    expect(recommendedPlan('paused', 20, 'business')).toBe('agency')
  })

  // Business sells no extra accounts, so Business over its limit is Agency's
  // job, as Pro over its 5 is Business's.
  it('sends Business over its limit to Agency', () => {
    expect(recommendedPlan('business_account_limit', PLANS.business.accounts, 'business')).toBe('agency')
    expect(recommendedPlan('account_limit', PLANS.business.accounts + 1, 'business')).toBe('agency')
    expect(recommendedPlan('paused', PLANS.business.accounts + 1, 'free')).toBe('agency')
    expect(recommendedPlan('trial_account_limit', PLANS.business.accounts + 1, 'trial')).toBe('agency')
    expect(recommendedPlan('account_limit', PLANS.business.accounts, 'free')).toBe('business')
  })
})

describe('no plan dialog is left', () => {
  it.each([
    'src/components/workspace/socials-tab.tsx',
    'src/app/[locale]/(app)/workspace/[workspaceId]/analytics/page.tsx',
    'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx',
    'src/components/billing/pro-checkout-starter.tsx',
  ])('%s links to /billing instead', (file) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8')
    expect(source).not.toMatch(/PlanUpgradeDialog|PlanSwitchConfirm|@\/components\/ui\/dialog/)
  })

  // Picking a plan happens on the cards; the one dialog on /billing is the
  // confirm of a switch or a move to Free (Iker, 2026-10-28).
  it('/billing has no plan-picking dialog, only the confirm', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/billing/plan-billing-page.tsx'), 'utf8')
    expect(source).not.toMatch(/PlanUpgradeDialog|PlanSwitchConfirm/)
    expect(source.match(/<Dialog\b/g) ?? []).toHaveLength(1)
  })
})
