import { readFileSync } from 'fs'
import { join } from 'path'

import {
  PLAN_LIMITS,
  FREE_ACCOUNT_ALLOWANCE,
  SELF_SERVE_ACCOUNT_CEILING,
  type PlanType,
} from '@/lib/plan-limits'
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data'
import { PLANS, resolvePlanEntitlements } from '@/lib/billing/entitlements'
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { describeInfra, itInfra, readInfra } from '../utils/infra'

/**
 * The pricing page must state what the product actually does.
 *
 * The original version of this file guarded a two-tier page whose free limits
 * were hand-written sentences in two languages — change the tier, forget a
 * locale, and the site advertised a quota the product would refuse. Then it
 * guarded a per-account calculator. Now it guards the Free, Pro, Business,
 * Scale and Agency plan cards, and the same two things must not drift.
 *
 *   1. The limits shown must be the ones the server enforces.
 *   2. The dollar figures shown must be the ones Stripe actually charges.
 *
 * (2) is the one with teeth. The figures live in `plans.json` (`PLANS`); the
 * real prices are `unit_amount` in the infrastructure repo. Someone repricing
 * in Terraform and not there would leave the site quoting a number no customer
 * is billed. The page reads `PLANS` through `PLAN_COPY_VARS`, and the copy
 * carries placeholders only, so `plans.json` is the one place to change.
 */
const PAGE = readFileSync(
  join(process.cwd(), 'src/app/[locale]/(public)/pricing/page.tsx'),
  'utf8'
)
const CARDS = readFileSync(
  join(process.cwd(), 'src/components/pricing/plan-cards.tsx'),
  'utf8'
)
const LANDING_PLANS = readFileSync(
  join(process.cwd(), 'src/components/pricing/landing-plans.tsx'),
  'utf8'
)
const GRID = readFileSync(
  join(process.cwd(), 'src/components/pricing/plan-groups-grid.tsx'),
  'utf8'
)
const COPY = readFileSync(
  join(process.cwd(), 'src/components/pricing/plan-copy.ts'),
  'utf8'
)
const LANDING = readFileSync(
  join(process.cwd(), 'src/components/landing/v5/landing-v5.tsx'),
  'utf8'
)
const LANDING_COPY = readFileSync(
  join(process.cwd(), 'src/components/landing/v5/landing-v5-content.ts'),
  'utf8'
)
const TERRAFORM = readInfra('app/stripe.tf')

/** Every dollar figure the plans quote. None may be typed into the copy. */
const PLAN_FIGURES = [
  PLANS.builder.monthlyUsd,
  PLANS.builder.yearlyUsd,
  PLANS.builder.yearlyUsd / 12,
  PLANS.business.monthlyUsd,
  PLANS.business.yearlyUsd,
  PLANS.business.yearlyUsd / 12,
  PLANS.scale.monthlyUsd,
  PLANS.scale.yearlyUsd,
  PLANS.scale.yearlyUsd / 12,
  PLANS.agency.monthlyUsd,
  PLANS.agency.yearlyUsd,
  PLANS.agency.yearlyUsd / 12,
  PLANS.agency.extraAccountMonthlyUsd,
  PLANS.agency.extraAccountYearlyUsd,
]

describeInfra('the Pro, Business, Scale and Agency prices are the ones Stripe charges', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PLANS } = require('@/lib/billing/entitlements') as typeof import('@/lib/billing/entitlements')
  const cents = (resource: string) => {
    const block = TERRAFORM.slice(TERRAFORM.indexOf(`resource "stripe_price" "${resource}"`))
    return Number(block.match(/unit_amount\s*=\s*(\d+)/)![1])
  }

  it.each([
    ['plans_builder_monthly', PLANS.builder.monthlyUsd],
    ['plans_builder_yearly', PLANS.builder.yearlyUsd],
    ['plans_business_monthly', PLANS.business.monthlyUsd],
    ['plans_business_yearly', PLANS.business.yearlyUsd],
    ['plans_scale_monthly', PLANS.scale.monthlyUsd],
    ['plans_scale_yearly', PLANS.scale.yearlyUsd],
    ['plans_agency_monthly', PLANS.agency.monthlyUsd],
    ['plans_agency_yearly', PLANS.agency.yearlyUsd],
    ['plans_agency_extra_account_monthly', PLANS.agency.extraAccountMonthlyUsd],
    ['plans_agency_extra_account_yearly', PLANS.agency.extraAccountYearlyUsd],
  ])('%s matches plans.json', (resource, usd) => {
    // `<name>_usd` is the price sold; `<name>`
    // is the retired one subscriptions may still be on. Both charge the same.
    expect(cents(`${resource}_usd`)).toBe(Math.round(usd * 100))
    expect(cents(resource)).toBe(Math.round(usd * 100))
  })

  itInfra('makes every yearly price the stated discount, in whole dollars', () => {
    // A plan's yearly price is twelve whole-dollar months at the discount,
    // rounded down (Iker, 2026-10-28: floor(monthly x 0.8) x 12), so the card
    // can lead with a round monthly figure; the extra account, which is
    // quoted per year, rounds the year instead.
    const off = 1 - PLANS.yearlyDiscountPercent / 100
    expect(PLANS.yearlyDiscountPercent).toBe(20)
    for (const plan of [PLANS.builder, PLANS.business, PLANS.scale, PLANS.agency]) {
      expect(plan.yearlyUsd).toBe(Math.floor(plan.monthlyUsd * off) * 12)
    }
    expect(PLANS.agency.extraAccountYearlyUsd).toBe(
      Math.round(PLANS.agency.extraAccountMonthlyUsd * 12 * off)
    )
    // The EUR prices follow the same rule (#3411).
    for (const plan of [PLANS.builder, PLANS.business, PLANS.scale, PLANS.agency]) {
      expect(plan.yearlyEur).toBe(Math.floor(plan.monthlyEur * off) * 12)
    }
    expect(PLANS.agency.extraAccountYearlyEur).toBe(
      Math.round(PLANS.agency.extraAccountMonthlyEur * 12 * off)
    )
  })

  // The EUR amounts (#3411) are `currency_options` on the same prices. Checked
  // where stripe.tf has them, and all-or-none: one price without EUR makes
  // Checkout fall back to USD for the whole session (an Agency extra account
  // beside a EUR plan would charge a euro visitor in dollars). Checked on the
  // prices sold (`*_usd`), not the retired ones.
  const eurCents = (resource: string): number | null => {
    const start = TERRAFORM.indexOf(`resource "stripe_price" "${resource}_usd"`)
    const next = TERRAFORM.indexOf('\nresource ', start + 1)
    const block = TERRAFORM.slice(start, next === -1 ? undefined : next)
    const option = block.match(/currency_options\s*\{[^}]*key\s*=\s*"eur"[^}]*\}/)
    if (!option) return null
    expect(option[0]).toMatch(/tax_behavior\s*=\s*"exclusive"/)
    return Number(option[0].match(/unit_amount\s*=\s*(\d+)/)![1])
  }
  const EUR_PRICES: Array<[string, number]> = [
    ['plans_builder_monthly', PLANS.builder.monthlyEur],
    ['plans_builder_yearly', PLANS.builder.yearlyEur],
    ['plans_business_monthly', PLANS.business.monthlyEur],
    ['plans_business_yearly', PLANS.business.yearlyEur],
    ['plans_scale_monthly', PLANS.scale.monthlyEur],
    ['plans_scale_yearly', PLANS.scale.yearlyEur],
    ['plans_agency_monthly', PLANS.agency.monthlyEur],
    ['plans_agency_yearly', PLANS.agency.yearlyEur],
    ['plans_agency_extra_account_monthly', PLANS.agency.extraAccountMonthlyEur],
    ['plans_agency_extra_account_yearly', PLANS.agency.extraAccountYearlyEur],
  ]

  itInfra('gives every plan price the EUR amount in plans.json, or none of them', () => {
    const found = EUR_PRICES.map(([resource, eur]) => [resource, eurCents(resource), Math.round(eur * 100)] as const)
    const set = found.filter(([, cents]) => cents !== null)
    if (set.length === 0) return
    expect(found.map(([resource, cents]) => [resource, cents])).toEqual(found.map(([resource, , want]) => [resource, want]))
  })

  itInfra("writes Scale's prices to the price-ids file", () => {
    const file = TERRAFORM.slice(TERRAFORM.indexOf('resource "local_file" "stripe_plans_price_ids_json"'))
    expect(file).toMatch(/scale = \{\s*productId = stripe_product\.plans_scale\.id/)
    expect(file).toContain('monthly   = stripe_price.plans_scale_monthly_usd.id')
    expect(file).toContain('yearly    = stripe_price.plans_scale_yearly_usd.id')
    expect(file).toContain('stripe_price.plans_scale_monthly_usd,')
    expect(file).toContain('stripe_price.plans_scale_yearly_usd,')
    // The retired prices stay mapped, so subscriptions on them keep their plan.
    expect(file).toMatch(
      /scale = \[\{\s*monthly = stripe_price\.plans_scale_monthly\.id\s*yearly\s*= stripe_price\.plans_scale_yearly\.id/
    )
  })

  itInfra('describes the Scale and Agency products with their own account counts', () => {
    const product = (name: string) => {
      const block = TERRAFORM.slice(TERRAFORM.indexOf(`resource "stripe_product" "${name}"`))
      return block.match(/description\s*=\s*"([^"]+)"/)![1]
    }
    expect(product('plans_scale')).toContain(`Up to ${PLANS.scale.accounts} social accounts`)
    expect(product('plans_agency')).toContain(`Up to ${PLANS.agency.accounts} social accounts`)
    expect(product('plans_agency_extra_account')).toContain(`beyond the ${PLANS.agency.accounts} included`)
  })

  itInfra("writes Agency's prices, and its own extra-account prices, to the price-ids file", () => {
    // The app reads `agency` and `agencyExtraAccount` (`plans-price-ids.ts`).
    const file = TERRAFORM.slice(TERRAFORM.indexOf('resource "local_file" "stripe_plans_price_ids_json"'))
    expect(file).toMatch(/agency = \{\s*productId = stripe_product\.plans_agency\.id/)
    expect(file).toContain('monthly   = stripe_price.plans_agency_monthly_usd.id')
    expect(file).toContain('yearly    = stripe_price.plans_agency_yearly_usd.id')
    expect(file).toMatch(/agencyExtraAccount = \{\s*productId = stripe_product\.plans_agency_extra_account\.id/)
    expect(file).toContain('monthly   = stripe_price.plans_agency_extra_account_monthly_usd.id')
    expect(file).toContain('yearly    = stripe_price.plans_agency_extra_account_yearly_usd.id')
    expect(file).toMatch(
      /agency = \[\{\s*monthly = stripe_price\.plans_agency_monthly\.id\s*yearly\s*= stripe_price\.plans_agency_yearly\.id/
    )
    expect(file).toMatch(
      /agencyExtraAccount = \[\{\s*monthly = stripe_price\.plans_agency_extra_account_monthly\.id\s*yearly\s*= stripe_price\.plans_agency_extra_account_yearly\.id/
    )
  })

  // Business stopped selling extra accounts on 2026-10-28 (Iker), and Scale
  // never sold them: above each plan's accounts the next plan up holds more,
  // so neither plans.json, Stripe nor the price-ids files carry an
  // extra-account price for either.
  itInfra('has no Business or Scale extra-account price anywhere', () => {
    for (const plan of [PLANS.business, PLANS.scale]) {
      expect('extraAccountMonthlyUsd' in plan).toBe(false)
      expect('extraAccountYearlyUsd' in plan).toBe(false)
    }
    expect(TERRAFORM).not.toMatch(/"stripe_(product|price)" "plans_scale_extra/)
    expect(TERRAFORM).not.toMatch(/"stripe_(product|price)" "plans_extra_account/)
    expect(TERRAFORM).not.toMatch(/\bextraAccount = \{/)
    for (const env of ['dev', 'prd']) {
      const ids = JSON.parse(
        readFileSync(join(process.cwd(), `config/stripe/plans-price-ids.${env}.json`), 'utf8')
      )
      // xLinkCredits is the one-off X link credits pack (#2608), not a plan;
      // `retired` holds prices no longer sold, keyed by the same plans; `trialOffer` is a coupon, not a price.
      const plans = Object.keys(ids)
        .filter((key) => key !== 'xLinkCredits' && key !== 'retired' && key !== 'trialOffer')
        .sort()
      expect(plans).toEqual(['agency', 'agencyExtraAccount', 'builder', 'business', 'scale'])
      for (const retired of Object.keys(ids.retired ?? {})) expect(plans).toContain(retired)
    }
  })
})

describe('the advertised price is the charged price', () => {
  it('fills every placeholder from PLANS', () => {
    expect(PLAN_COPY_VARS).toEqual({
      free: PLANS.free.accounts,
      posts: PLANS.free.postsPerMonth,
      builder: PLANS.builder.accounts,
      builderPrice: '19',
      builderYearly: '180',
      builderYearlyMonthly: '15',
      business: PLANS.business.accounts,
      businessPrice: '29',
      businessYearly: '276',
      businessYearlyMonthly: '23',
      scale: PLANS.scale.accounts,
      scalePrice: '39',
      scaleYearly: '372',
      scaleYearlyMonthly: '31',
      agency: PLANS.agency.accounts,
      agencyPrice: '89',
      agencyYearly: '852',
      agencyYearlyMonthly: '71',
      agencyExtra: '1',
      agencyExtraYearly: '10',
      yearlySave: 20,
      trial: PLANS.trialDays,
      freeStorage: 1,
      builderStorage: 10,
      businessStorage: 25,
      scaleStorage: 50,
      agencyStorage: 100,
    })
  })

  it('is rendered from the constant, never typed into the page', () => {
    expect(CARDS).toContain('PLAN_COPY_VARS')
    // The page's FAQ quotes prices with the reader's currency sign (#3411):
    // `planMoneyVars`, which is `PLAN_COPY_VARS` with each price as money.
    expect(PAGE).toContain('planMoneyVars')
    expect(LANDING).toContain('PLAN_COPY_VARS')
    const typed = new RegExp(`\\$\\{?(${PLAN_FIGURES.join('|')})\\b`)
    for (const [name, source] of [
      ['page', PAGE],
      ['cards', CARDS],
      ['card copy', COPY],
      ['landing', LANDING],
      ['landing copy', LANDING_COPY],
    ] as const) {
      expect(`${name}: ${typed.test(source)}`).toBe(`${name}: false`)
    }
    // The landing's own pricing lines are placeholders filled from PLAN_COPY_VARS.
    expect(LANDING_COPY).toContain('{builderPrice}')
    expect(LANDING_COPY).toContain('{free}')
    expect(LANDING_COPY).not.toContain('{price}')
  })

  itInfra('is stated once, by the landing rendering the same cards', () => {
    // The landing previously restated the price in its own markup, and twice it
    // drifted: the Free/Pro tier cards outlived the tiers, and the card that
    // replaced them still offered an upgrade "when you outgrow the free tier"
    // months after the tiers were deleted. Rendering the real component is what
    // stops that recurring, so it is the thing pinned here: the landing draws
    // `/pricing`'s own plans (`PlanGroups`).
    expect(LANDING).toContain('<LandingPlans />')
    expect(LANDING_PLANS).toContain('<PlanGroups ')
    expect(PAGE).toContain('<PlanGroups ')
  })

  it('sends the paid plans to the checkout starter the page mounts', () => {
    // The cards build `/pricing?start=<public id>&interval=…` for each paid
    // plan, Agency included: the four brand plans in a row, Agency below.
    expect(CARDS).toContain('/pricing?start=${publicPlanId(plan)}&interval=${interval}')
    expect(GRID).toContain('BRAND_PLANS.map')
    expect(GRID).toContain("parts('agency')")
    expect(COPY).toContain("['free', 'builder', 'business', 'scale', 'agency']")
    expect(PAGE).toContain('<ProCheckoutStarter />')
  })

  it('keeps the Agency demand event on the Agency button', () => {
    expect(CARDS).toContain('EVENTS.AGENCY_PLAN_CLICKED')
    expect(CARDS).not.toContain('/contact?topic=sales')
  })

  itInfra('still matches Stripe for the per-account price existing users pay', () => {
    // In-app only now (the picker, the billing bar, the sidebar allowance):
    // users on per-account billing keep it until they move to the plans.
    const block = TERRAFORM.slice(TERRAFORM.indexOf('resource "stripe_price" "account_monthly"'))
    const match = block.match(/unit_amount\s*=\s*(\d+)/)
    expect(match).not.toBeNull()
    const cents = Number(match![1])
    expect(cents % 100).toBe(0) // a non-round price would render wrong as `$5`
    expect(cents / 100).toBe(ACCOUNT_PRICE_USD)
  })
})

describe('the advertised limits are the enforced limits', () => {
  it('are what a Free user is held to', () => {
    const free = resolvePlanEntitlements({}, Date.now())
    expect(free.tier).toBe('free')
    expect(free.accountLimit).toBe(PLAN_COPY_VARS.free)
    expect(free.postsPerMonth).toBe(PLAN_COPY_VARS.posts)
  })

  it.each([
    ['builder', PLAN_COPY_VARS.builder],
    ['business', PLAN_COPY_VARS.business],
    ['scale', PLAN_COPY_VARS.scale],
    ['agency', PLAN_COPY_VARS.agency],
  ] as const)('are what a %s user is held to', (plan, accounts) => {
    const paid = resolvePlanEntitlements(
      { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: plan },
      Date.now()
    )
    expect(paid.tier).toBe(plan)
    expect(paid.accountLimit).toBe(accounts)
    // The cards say "unlimited posts" and "analytics" on both paid plans.
    expect(paid.postsPerMonth).toBeNull()
    expect(paid.analytics).toBe(true)
  })

  it('give Free no analytics, as the page says', () => {
    expect(resolvePlanEntitlements({}, Date.now()).analytics).toBe(false)
  })

  it('make the trial Pro, as the page says', () => {
    const trial = resolvePlanEntitlements({ proTrialEndsAt: Date.now() + 86_400_000 }, Date.now())
    expect(trial.tier).toBe('trial')
    expect(trial.accountLimit).toBe(PLAN_COPY_VARS.builder)
    expect(PLANS.trialPlan).toBe('builder')
  })

  it('leave the per-account allowance to the users still on it', () => {
    expect(PLAN_LIMITS.usage.socialAccounts).toBe(FREE_ACCOUNT_ALLOWANCE)
    // If the allowance were ever null the limit check would return early and
    // accounts would be free, so the in-app price would be charging for
    // something the product gives away.
    expect(PLAN_LIMITS.usage.socialAccounts).not.toBeNull()
  })
})

describe('the self-serve ceiling', () => {
  const QUOTA = readFileSync(join(process.cwd(), 'src/lib/quota-helpers.ts'), 'utf8')

  it('is far above any real customer', () => {
    // If this ever drops near real usage it has stopped being a backstop and
    // become rationing, which is not what it is for.
    expect(SELF_SERVE_ACCOUNT_CEILING).toBeGreaterThanOrEqual(1000)
  })

  it('is checked before the branch that opens a checkout', () => {
    // Past the ceiling the answer is "talk to us", so reaching a checkout first
    // would sell an account we then refuse to connect.
    const ceilingAt = QUOTA.indexOf('SELF_SERVE_ACCOUNT_CEILING', QUOTA.indexOf('export async function checkSocialAccountLimit'))
    const paymentAt = QUOTA.indexOf('AccountPaymentRequiredError', QUOTA.indexOf('export async function checkSocialAccountLimit'))
    expect(ceilingAt).toBeGreaterThan(-1)
    expect(paymentAt).toBeGreaterThan(-1)
    expect(ceilingAt).toBeLessThan(paymentAt)
  })

  it('refuses with a code the callbacks already catch', () => {
    // Extending the plan refusal is what keeps the ten OAuth callbacks working
    // unchanged; an unknown type there is reported as a connection failure.
    expect(QUOTA).toContain('class AccountCeilingReachedError extends SocialAccountLimitReachedError')
    expect(QUOTA).toContain("readonly code = 'social_account_ceiling_reached'")
  })

})

describe('what the page says is unlimited, is', () => {
  // A cap here is what put a paywall in front of brand-new accounts: the
  // browser's workspace list lags the server, so a first-time user whose
  // workspace already existed server-side was refused for having "used" a
  // workspace they had never seen. Workspaces are free to hold — accounts and
  // posts are the meters — so no plan may cap them.
  it.each(Object.keys(PLAN_LIMITS) as PlanType[])(
    'the %s plan does not cap workspaces',
    (plan) => {
      expect(PLAN_LIMITS[plan].workspaces).toBeNull()
    }
  )

  it.each(['postsPerCycle', 'workspaces'] as const)('%s is uncapped on the usage plan', (key) => {
    // Both are listed as unlimited in the copy. This is the assertion that
    // caught them still being capped at 20 and 1 while the model said otherwise.
    expect(PLAN_LIMITS.usage[key]).toBeNull()
  })
})

describe('pricing copy ships in both locales', () => {
  const locales = { en: en.aiNative, es: es.aiNative }
  type Page = {
    headline: string
    description: string
    trust: string
    plans: {
      free: { features: Record<string, string>; cta: string }
      builder: { features: Record<string, string>; cta: string; tagline: string }
      business: { features: Record<string, string>; cta: string; tagline: string }
      scale: { features: Record<string, string>; cta: string; tagline: string }
      agency: { features: Record<string, string>; cta: string; tagline: string }
    } & Record<string, unknown>
    faq: Record<string, { q: string; a: string }>
    closing: { sub: string }
  }

  it.each(Object.keys(locales))('%s has the plan cards block', (locale) => {
    const page = locales[locale as 'en' | 'es'].pricingPage as unknown as Page
    for (const key of ['intervalLabel', 'monthly', 'yearly', 'perMonth', 'billedYearly', 'orYearly', 'firstYear']) {
      expect(page.plans[key]).toBeTruthy()
    }
    for (const key of ['accounts', 'posts', 'workspaces', 'ai', 'caps', 'paused']) {
      expect(page.plans.free.features[key]).toBeTruthy()
    }
    for (const key of ['accounts', 'posts', 'analytics', 'caps', 'workspaces', 'teammates']) {
      expect(page.plans.builder.features[key]).toBeTruthy()
    }
    for (const key of ['accounts', 'posts', 'analytics', 'caps', 'workspaces']) {
      expect(page.plans.business.features[key]).toBeTruthy()
      expect(page.plans.scale.features[key]).toBeTruthy()
    }
    // Scale's card has Business's shape: no extra-account line, no Agency feature.
    expect(Object.keys(page.plans.scale.features).sort()).toEqual(Object.keys(page.plans.business.features).sort())
    for (const key of ['accounts', 'approvals', 'clientLinks', 'reports', 'allClients']) {
      expect(page.plans.agency.features[key]).toBeTruthy()
    }
    for (const plan of ['free', 'builder', 'business', 'scale', 'agency'] as const) {
      expect(page.plans[plan].cta).toBeTruthy()
    }
    expect(page.plans).not.toHaveProperty('pro')
    expect(page.plans).not.toHaveProperty('finePrint')
  })

  it.each(Object.keys(locales))('%s keeps the ICU placeholders that carry the numbers', (locale) => {
    // Without these the copy renders as static text and the number silently
    // stops tracking plans.json — the exact drift this file exists to catch,
    // and easy to miss in the second locale.
    const page = locales[locale as 'en' | 'es'].pricingPage as unknown as Page
    expect(page.description).toContain('{free}')
    expect(page.description).toContain('{agency}')
    expect(page.plans.free.features.accounts).toContain('{free}')
    expect(page.plans.free.features.posts).toContain('{posts}')
    expect(page.plans.builder.features.accounts).toContain('{builder}')
    expect(page.plans.business.features.accounts).toContain('{business}')
    expect(page.plans.scale.features.accounts).toContain('{scale}')
    expect(page.plans.agency.features.accounts).toContain('{agency}')
    expect(page.plans.billedYearly).toContain('{total}')
    expect((page.plans as Record<string, unknown>).firstYear).toContain('{saved}')
    expect(page.faq.q11.a).toContain('{agencyPrice}')
    expect(page.faq.q2.a).toContain('{builderPrice}')
    expect(page.faq.q2.a).toContain('{businessPrice}')
    expect(page.faq.q2.a).toContain('{scalePrice}')
    expect(page.faq.q7.a).toContain('{scaleYearly}')
    expect(page.faq.q2.a).toContain('{free}')
    expect(page.closing.sub).toContain('{trial}')
  })

  it.each(Object.keys(locales))('%s types no plan figure into the pricing copy', (locale) => {
    // Daily caps and queue sizes are written out in the FAQ (they are not plan
    // prices); every plan figure must be a placeholder.
    const text = JSON.stringify(locales[locale as 'en' | 'es'].pricingPage)
    for (const n of PLAN_FIGURES) {
      expect(text).not.toMatch(new RegExp(`\\$${n}\\b|\\b${n} \\$`))
    }
  })

  it.each(Object.keys(locales))('%s keeps the landing section copy', (locale) => {
    // The section's own copy is its heading, description and the link out; the
    // plans themselves come from the shared cards' keys, checked above.
    const landing = locales[locale as 'en' | 'es'].pricing as Record<string, string>
    for (const key of ['headline', 'description', 'fullLink']) {
      expect(landing[key]).toBeTruthy()
    }
    expect(landing.headline).toContain('{builderPrice}')
    expect(landing.description).toContain('{free}')
    expect(landing.description).not.toMatch(/outgrow|free tier/i)
  })
})

describe('the migration grace (freeGraceEndsAt)', () => {
  const now = Date.parse('2026-11-10T00:00:00Z')
  const grace = { billingModel: 'plans', freeGraceEndsAt: new Date('2026-11-30T23:59:59Z'), proTrialEndsAt: new Date('2026-10-30T09:00:00Z') }

  it("keeps the old model until it ends: Free's accounts, unlimited posts, no trial", () => {
    const e = resolvePlanEntitlements(grace, now)
    expect(e).toMatchObject({ tier: 'free', accountLimit: PLANS.free.accounts, postsPerMonth: null, trialEndsAt: null })
    expect(e.analytics).toBe(true)
  })

  it("is plain Free once it ends", () => {
    const e = resolvePlanEntitlements(grace, Date.parse('2026-12-01T00:00:00Z'))
    expect(e).toMatchObject({ tier: 'free', accountLimit: PLANS.free.accounts, postsPerMonth: PLANS.free.postsPerMonth })
  })
})
