import { readFileSync } from 'fs'
import { join } from 'path'

import { PLANS, parsePaidPlan, publicPlanId } from '@/lib/billing/entitlements'
import { money, usd } from '@/lib/billing/plan-copy-vars'
import { QUEUED_POST_CAPS } from '@/lib/posts/daily-cap-limits'
import { PUBLIC_PLATFORM_ORDER } from '@/components/socials/platform-brand'
import { compareRows, networkCount } from '@/components/pricing/compare-rows'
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
    // Scale never sold extras: just its 30.
    expect(rows.accounts.scale).toEqual({ kind: 'number', value: PLANS.scale.accounts })
    expect(rows.accounts.agency).toEqual({
      kind: 'then',
      accounts: PLANS.agency.accounts,
      extra: usd(PLANS.agency.extraAccountMonthlyUsd),
      currency: 'usd',
    })
  })

  it('quotes the prices in EUR for a reader charged in EUR (#3411)', () => {
    const eur = Object.fromEntries(compareRows('eur').map((row) => [row.key, row.cells]))
    expect(eur.accounts.agency).toEqual({
      kind: 'then',
      accounts: PLANS.agency.accounts,
      extra: usd(PLANS.agency.extraAccountMonthlyEur),
      currency: 'eur',
    })
    expect(eur.xLinks.builder).toMatchObject({ kind: 'xLinks', price: PLANS.xCredits.link.eur, currency: 'eur' })
    expect(rows.xLinks.builder).toMatchObject({ kind: 'xLinks', price: PLANS.xCredits.link.usd, currency: 'usd' })
  })

  it('caps posts and workspaces only where PLANS does', () => {
    expect(rows.posts.free).toEqual({ kind: 'number', value: PLANS.free.postsPerMonth })
    expect(rows.workspaces.free).toEqual({ kind: 'number', value: PLANS.free.workspaces })
    for (const plan of ['builder', 'business', 'scale', 'agency'] as const) {
      expect(rows.posts[plan]).toEqual({ kind: 'word', word: 'unlimited' })
      expect(rows.workspaces[plan]).toEqual({ kind: 'word', word: 'unlimited' })
    }
  })

  it('quotes media storage per plan from PLANS, and meters drafts and campaigns on none', () => {
    for (const plan of ['free', 'builder', 'business', 'scale', 'agency'] as const) {
      expect(rows.storage[plan]).toEqual({ kind: 'gb', value: PLANS[plan].mediaStorageGb })
      expect(rows.drafts[plan]).toEqual({ kind: 'word', word: 'unlimited' })
    }
    // The figures Iker set on 2026-10-29.
    expect(['free', 'builder', 'business', 'scale', 'agency'].map((p) => PLANS[p as 'free'].mediaStorageGb)).toEqual([
      1, 10, 25, 50, 100,
    ])
  })

  it('no longer calls media unmetered, and says where storage is counted, in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8'))
      const { rows: copy, values } = messages.aiNative.pricingPage.compare
      expect(copy.drafts.label).not.toMatch(/media|medios/i)
      expect(copy.drafts.hint).not.toMatch(/media|medios/i)
      expect(copy.storage.hint).toMatch(/workspaces|espacios de trabajo/)
      expect(values.gb).toContain('{value}')
      expect(messages.aiNative.pricingPage.faq.q6.a).toContain('{freeStorage}')
      expect(messages.aiNative.pricingPage.faq.q6.a).toContain('{agencyStorage}')
      expect(messages.plans.upgrade.reason.storage_limit).toContain('{builderStorage}')
    }
  })

  it('marks analytics, teammates and the Agency features from PLANS', () => {
    for (const plan of ['free', 'builder', 'business', 'scale', 'agency'] as const) {
      expect(rows.analytics[plan].kind).toBe(PLANS[plan].analytics ? 'yes' : 'no')
      expect(rows.approvals[plan].kind).toBe(PLANS[plan].features.approvals ? 'yes' : 'no')
      expect(rows.clientLink[plan].kind).toBe(PLANS[plan].features.clientLinks ? 'yes' : 'no')
      expect(rows.reports[plan].kind).toBe(PLANS[plan].features.reports ? 'yes' : 'no')
      expect(rows.allClients[plan].kind).toBe(PLANS[plan].features.allClients ? 'yes' : 'no')
    }
    expect(rows.teammates.free).toEqual({ kind: 'no' })
    expect(rows.approvals.scale).toEqual({ kind: 'no' })
    // Teammates are free wherever there are any; roles are their own row.
    for (const plan of ['builder', 'business', 'scale', 'agency'] as const) {
      expect(rows.teammates[plan]).toEqual({ kind: 'word', word: 'noExtraCost' })
      expect(rows.roles[plan].kind).toBe(PLANS[plan].features.roles ? 'yes' : 'no')
    }
    expect(rows.roles.agency).toEqual({ kind: 'yes' })
    expect(rows.roles.scale).toEqual({ kind: 'no' })
  })

  it('offers the REST API on every plan and comments on the paid ones', () => {
    for (const plan of ['free', 'builder', 'business', 'scale', 'agency'] as const) {
      expect(rows.comments[plan]).toEqual({ kind: plan === 'free' ? 'no' : 'yes' })
      expect(rows.api[plan]).toEqual({ kind: 'yes' })
    }
  })

  it('puts limits first and the Agency rows last', () => {
    const keys = compareRows().map((row) => row.key)
    expect(keys.slice(0, 10)).toEqual(['accounts', 'posts', 'queue', 'daily', 'xPosts', 'xLinks', 'drafts', 'storage', 'workspaces', 'scheduleAhead'])
    expect(keys.slice(-5)).toEqual(['roles', 'approvals', 'clientLink', 'reports', 'allClients'])
  })

  it('has a short label and a hint for every row, in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8'))
      const copy = messages.aiNative.pricingPage.compare.rows as Record<string, { label: string; hint: string }>
      expect(Object.keys(copy).sort()).toEqual(compareRows().map((row) => row.key).sort())
      for (const [key, { label, hint }] of Object.entries(copy)) {
        expect([key, label.split(/\s+/).length <= 4]).toEqual([key, true])
        expect(hint.length).toBeGreaterThan(label.length)
      }
    }
  })

  it('reads the queue cap and the network count from their constants', () => {
    expect(rows.queue.free).toEqual({ kind: 'number', value: QUEUED_POST_CAPS.free })
    expect(rows.queue.agency).toEqual({ kind: 'number', value: QUEUED_POST_CAPS.paid })
    // The networks anyone can see: a gated one is never counted on a public page.
    expect(networkCount()).toBe(PUBLIC_PLATFORM_ORDER.length)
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
      saved: null,
    })
  })

  it('applies the founding offer to the first year, striking the list price', () => {
    const percent = PLANS.foundingOffer.percentOff
    const price = planCardPrice('business', 'year', percent)
    const first = (PLANS.business.yearlyUsd * (100 - percent)) / 100
    expect(price.was).toBe(usd(PLANS.business.yearlyUsd / 12))
    expect(price.firstYear).toBe(usd(first))
    expect(price.price).toBe(usd(first / 12))
    // The card says what the offer saves, not what the second year costs.
    expect(price.saved).toBe(usd(PLANS.business.yearlyUsd - first))
  })

  it('is nothing on Free', () => {
    expect(planCardPrice('free', 'year', 50).price).toBe('0')
  })
})

describe('the link every plan prompt follows', () => {
  it('opens /billing on a plan, with the reason', () => {
    expect(billingHref({ plan: 'business', reason: 'builder_account_limit' })).toBe(
      '/billing?plan=business&reason=pro_account_limit'
    )
    expect(billingHref()).toBe('/billing')
  })

  it('never puts the internal `builder` id in a link', () => {
    expect(billingHref({ plan: 'builder', reason: 'post_limit' })).toBe('/billing?plan=pro&reason=post_limit')
    const read = (query: string) => readBillingFocus(new URLSearchParams(query))
    expect(read('plan=pro&reason=pro_account_limit')).toMatchObject({ plan: 'builder', reason: 'builder_account_limit' })
    // Links sent before the public ids keep working.
    expect(read('plan=builder&reason=builder_account_limit')).toMatchObject({ plan: 'builder', reason: 'builder_account_limit' })
  })

  it('names plans by their public id and reads either id back', () => {
    expect(publicPlanId('builder')).toBe('pro')
    expect(publicPlanId('business')).toBe('business')
    expect(publicPlanId('free')).toBe('free')
    expect(parsePaidPlan('pro')).toBe('builder')
    expect(parsePaidPlan('builder')).toBe('builder')
    expect(parsePaidPlan('agency')).toBe('agency')
    expect(parsePaidPlan('free')).toBeNull()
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
    expect(recommendedPlan('paused', 20, 'business')).toBe('scale')
    expect(recommendedPlan('paused', 40, 'business')).toBe('agency')
    expect(recommendedPlan('all_clients', 1, 'scale')).toBe('agency')
  })

  it('answers a full media library with the next plan up, the trial plan counting as held', () => {
    expect(recommendedPlan('storage_limit', 0, 'free')).toBe('builder')
    expect(recommendedPlan('storage_limit', 0, 'builder')).toBe('business')
    expect(recommendedPlan('storage_limit', 0, 'business')).toBe('scale')
    expect(recommendedPlan('storage_limit', 0, 'scale')).toBe('agency')
    expect(recommendedPlan('storage_limit', 0, 'agency')).toBe('agency')
    // During a trial the trial plan's storage is the one that ran out.
    expect(recommendedPlan('storage_limit', 0, 'trial', 'builder')).toBe('business')
    expect(recommendedPlan('storage_limit', 0, 'trial', 'scale')).toBe('agency')
    expect(recommendedPlan('storage_limit', 0, 'trial')).toBe('business')
    expect(readBillingFocus(new URLSearchParams('plan=business&reason=storage_limit')).reason).toBe('storage_limit')
  })

  // Neither Business nor Scale sells extra accounts, so each one over its
  // limit is the next plan's job, as Pro over its 5 is Business's.
  it('sends Business over its limit to Scale', () => {
    expect(recommendedPlan('business_account_limit', PLANS.business.accounts, 'business')).toBe('scale')
    expect(recommendedPlan('account_limit', PLANS.business.accounts + 1, 'business')).toBe('scale')
    expect(recommendedPlan('paused', PLANS.business.accounts + 1, 'free')).toBe('scale')
    expect(recommendedPlan('trial_account_limit', PLANS.business.accounts + 1, 'trial')).toBe('scale')
    expect(recommendedPlan('account_limit', PLANS.business.accounts, 'free')).toBe('business')
    // More than Scale holds already: straight to Agency.
    expect(recommendedPlan('business_account_limit', PLANS.scale.accounts + 1, 'business')).toBe('agency')
  })

  it('sends Scale over its limit to Agency', () => {
    expect(recommendedPlan('scale_account_limit', PLANS.scale.accounts, 'scale')).toBe('agency')
    expect(recommendedPlan('account_limit', PLANS.scale.accounts + 1, 'scale')).toBe('agency')
    expect(recommendedPlan('paused', PLANS.scale.accounts + 1, 'free')).toBe('agency')
    expect(recommendedPlan('account_limit', PLANS.scale.accounts, 'free')).toBe('scale')
    // A payer on Scale is never pointed at Scale.
    expect(recommendedPlan('paused', PLANS.business.accounts + 1, 'scale')).toBe('agency')
    // Agency is the top: an Agency payer stays pointed at it.
    expect(recommendedPlan('paused', 500, 'agency')).toBe('agency')
  })

  it('knows the scale_account_limit reason', () => {
    expect(readBillingFocus(new URLSearchParams('plan=scale&reason=scale_account_limit'))).toEqual({
      plan: 'scale',
      reason: 'scale_account_limit',
      interval: null,
    })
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
  it('Plan & billing has no plan-picking dialog, only the confirm', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/billing/plan-billing-section.tsx'), 'utf8')
    expect(source).not.toMatch(/PlanUpgradeDialog|PlanSwitchConfirm/)
    expect(source.match(/<Dialog\b/g) ?? []).toHaveLength(1)
  })
})

/** #3263: copy and number formatting on the pricing pages. */
describe('pricing copy', () => {
  const messages = (locale: 'en' | 'es') =>
    JSON.parse(readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8'))

  it('carries the X link price as a number, formatted in the reader locale', () => {
    for (const plan of ['builder', 'business', 'scale', 'agency'] as const) {
      const cell = rows.xLinks[plan]
      if (cell.kind === 'xLinks') expect(typeof cell.price).toBe('number')
    }
  })

  it('writes es prices one way, "19 $", as the plan cards now render them', () => {
    const es = readFileSync(join(process.cwd(), 'src/messages/es.json'), 'utf8')
    expect(es.match(/\$(\{[a-zA-Z]+\}|\d)/g) ?? []).toEqual([])
    expect(money('19', 'es')).toBe('19 $')
    expect(money('7.50', 'es')).toBe('7,50 $')
    expect(money('19', 'en')).toBe('$19')
  })

  it('never says "campaign" on the pricing page or the limits page', () => {
    for (const locale of ['en', 'es'] as const) {
      const m = messages(locale)
      const text = JSON.stringify([m.aiNative.pricingPage, m.docsLimits])
      expect(text).not.toMatch(/campaign|campaña/i)
    }
  })
})
