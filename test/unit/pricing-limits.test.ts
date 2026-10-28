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

/**
 * The pricing page must state what the product actually does.
 *
 * The original version of this file guarded a two-tier page whose free limits
 * were hand-written sentences in two languages — change the tier, forget a
 * locale, and the site advertised a quota the product would refuse. Then it
 * guarded a per-account calculator. Now it guards the Free, Pro and
 * Business plan cards, and the same two things must not drift.
 *
 *   1. The limits shown must be the ones the server enforces.
 *   2. The dollar figures shown must be the ones Stripe actually charges.
 *
 * (2) is the one with teeth. The figures live in `plans.json` (`PLANS`); the
 * real prices are `unit_amount` in `terraform/app/stripe.tf`. Someone repricing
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
const TERRAFORM = readFileSync(join(process.cwd(), 'terraform/app/stripe.tf'), 'utf8')

/** Every dollar figure the plans quote. None may be typed into the copy. */
const PLAN_FIGURES = [
  PLANS.builder.monthlyUsd,
  PLANS.builder.yearlyUsd,
  PLANS.builder.yearlyUsd / 12,
  PLANS.business.monthlyUsd,
  PLANS.business.yearlyUsd,
  PLANS.business.yearlyUsd / 12,
  PLANS.business.extraAccountMonthlyUsd,
  PLANS.business.extraAccountYearlyUsd,
  PLANS.agency.monthlyUsd,
  PLANS.agency.yearlyUsd,
  PLANS.agency.yearlyUsd / 12,
  PLANS.agency.extraAccountMonthlyUsd,
  PLANS.agency.extraAccountYearlyUsd,
]

describe('the Pro, Business and Agency prices are the ones Stripe charges', () => {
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
    ['plans_extra_account_monthly', PLANS.business.extraAccountMonthlyUsd],
    ['plans_extra_account_yearly', PLANS.business.extraAccountYearlyUsd],
    ['plans_agency_monthly', PLANS.agency.monthlyUsd],
    ['plans_agency_yearly', PLANS.agency.yearlyUsd],
    ['plans_agency_extra_account_monthly', PLANS.agency.extraAccountMonthlyUsd],
    ['plans_agency_extra_account_yearly', PLANS.agency.extraAccountYearlyUsd],
  ])('%s matches plans.json', (resource, usd) => {
    expect(cents(resource)).toBe(Math.round(usd * 100))
  })

  it('makes every yearly price the stated discount, in whole dollars', () => {
    // A plan's yearly price is twelve whole-dollar months at the discount, so
    // the card can lead with a round monthly figure; the extra account, which
    // is quoted per year, rounds the year instead.
    const off = 1 - PLANS.yearlyDiscountPercent / 100
    expect(PLANS.yearlyDiscountPercent).toBe(20)
    for (const plan of [PLANS.builder, PLANS.business, PLANS.agency]) {
      expect(plan.yearlyUsd).toBe(Math.round(plan.monthlyUsd * off) * 12)
    }
    for (const plan of [PLANS.business, PLANS.agency]) {
      expect(plan.extraAccountYearlyUsd).toBe(Math.round(plan.extraAccountMonthlyUsd * 12 * off))
    }
  })

  it("writes Agency's prices, and its own extra-account prices, to the price-ids file", () => {
    // The app reads `agency` and `agencyExtraAccount` (`plans-price-ids.ts`);
    // Business's extras keep their original `extraAccount` key.
    const file = TERRAFORM.slice(TERRAFORM.indexOf('resource "local_file" "stripe_plans_price_ids_json"'))
    expect(file).toMatch(/agency = \{\s*productId = stripe_product\.plans_agency\.id/)
    expect(file).toContain('monthly   = stripe_price.plans_agency_monthly.id')
    expect(file).toContain('yearly    = stripe_price.plans_agency_yearly.id')
    expect(file).toMatch(/agencyExtraAccount = \{\s*productId = stripe_product\.plans_agency_extra_account\.id/)
    expect(file).toContain('monthly   = stripe_price.plans_agency_extra_account_monthly.id')
    expect(file).toContain('yearly    = stripe_price.plans_agency_extra_account_yearly.id')
    expect(file).toMatch(/extraAccount = \{\s*productId = stripe_product\.plans_extra_account\.id/)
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
      extra: '3',
      extraYearly: '29',
      agency: PLANS.agency.accounts,
      agencyPrice: '79',
      agencyYearly: '756',
      agencyYearlyMonthly: '63',
      agencyExtra: '2',
      agencyExtraYearly: '19',
      yearlySave: 20,
      trial: PLANS.trialDays,
    })
  })

  it('is rendered from the constant, never typed into the page', () => {
    expect(CARDS).toContain('PLAN_COPY_VARS')
    expect(PAGE).toContain('PLAN_COPY_VARS')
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

  it('is stated once, by the landing rendering the same cards', () => {
    // The landing previously restated the price in its own markup, and twice it
    // drifted: the Free/Pro tier cards outlived the tiers, and the card that
    // replaced them still offered an upgrade "when you outgrow the free tier"
    // months after the tiers were deleted. Rendering the real component is what
    // stops that recurring, so it is the thing pinned here.
    expect(LANDING).toContain('PlanCards')
  })

  it('sends the paid plans to the checkout starter the page mounts', () => {
    // The cards build `/pricing?start=${plan}&interval=…` for each paid plan,
    // Agency included, and render every plan in CARD_PLANS.
    expect(CARDS).toContain('/pricing?start=${plan}&interval=${interval}')
    expect(CARDS).toContain('CARD_PLANS.map')
    expect(COPY).toContain("['free', 'builder', 'business', 'agency']")
    expect(PAGE).toContain('<ProCheckoutStarter />')
  })

  it('keeps the Agency demand event on the Agency button', () => {
    expect(CARDS).toContain('EVENTS.AGENCY_PLAN_CLICKED')
    expect(CARDS).not.toContain('/contact?topic=sales')
  })

  it('still matches Stripe for the per-account price existing users pay', () => {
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
    for (const key of ['accounts', 'posts', 'analytics', 'caps', 'extraMonthly', 'extraYearly']) {
      expect(page.plans.business.features[key]).toBeTruthy()
    }
    for (const key of ['accounts', 'extraMonthly', 'extraYearly', 'approvals', 'clientLinks', 'reports', 'allClients']) {
      expect(page.plans.agency.features[key]).toBeTruthy()
    }
    for (const plan of ['free', 'builder', 'business', 'agency'] as const) {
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
    expect(page.description).toContain('{trial}')
    expect(page.plans.free.features.accounts).toContain('{free}')
    expect(page.plans.free.features.posts).toContain('{posts}')
    expect(page.plans.builder.features.accounts).toContain('{builder}')
    expect(page.plans.business.features.accounts).toContain('{business}')
    expect(page.plans.business.features.extraMonthly).toContain('{extra}')
    expect(page.plans.business.features.extraYearly).toContain('{extraYearly}')
    expect(page.plans.agency.features.accounts).toContain('{agency}')
    expect(page.plans.agency.features.extraMonthly).toContain('{agencyExtra}')
    expect(page.plans.agency.features.extraYearly).toContain('{agencyExtraYearly}')
    expect(page.plans.billedYearly).toContain('{total}')
    expect((page.plans as Record<string, unknown>).firstYear).toContain('{first}')
    expect(page.faq.q11.a).toContain('{agencyPrice}')
    expect(page.faq.q2.a).toContain('{builderPrice}')
    expect(page.faq.q2.a).toContain('{businessPrice}')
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
