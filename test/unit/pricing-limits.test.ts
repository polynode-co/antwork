import { readFileSync } from 'fs'
import { join } from 'path'

import {
  PLAN_LIMITS,
  FREE_ACCOUNT_ALLOWANCE,
  SELF_SERVE_ACCOUNT_CEILING,
  type PlanType,
} from '@/lib/plan-limits'
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * The pricing page must state what the product actually does.
 *
 * The original version of this file guarded a two-tier page whose free limits
 * were hand-written sentences in two languages — change the tier, forget a
 * locale, and the site advertised a quota the product would refuse.
 *
 * The page is now a per-account calculator, so the drift risk moved rather than
 * disappeared, and it moved somewhere worse: the number on the page is a PRICE.
 * Two things must not drift.
 *
 *   1. The free allowance shown must be the one the server enforces.
 *   2. The dollar figure shown must be the one Stripe actually charges.
 *
 * (2) is the one with teeth. `ACCOUNT_PRICE_USD` is a literal in the marketing
 * layer; the real price is `unit_amount` in `terraform/app/stripe.tf`. Someone
 * repricing in Terraform and not here would leave the site quoting a number no
 * customer is billed.
 */
const PAGE = readFileSync(
  join(process.cwd(), 'src/app/[locale]/(public)/pricing/page.tsx'),
  'utf8'
)
const CALCULATOR = readFileSync(
  join(process.cwd(), 'src/components/pricing/pricing-calculator.tsx'),
  'utf8'
)
const LANDING = readFileSync(
  join(process.cwd(), 'src/components/landing/ai-native/pricing.tsx'),
  'utf8'
)
const TERRAFORM = readFileSync(join(process.cwd(), 'terraform/app/stripe.tf'), 'utf8')

describe('the Free/Pro plan prices are the ones Stripe charges', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PLANS } = require('@/lib/billing/entitlements') as typeof import('@/lib/billing/entitlements')
  const cents = (resource: string) => {
    const block = TERRAFORM.slice(TERRAFORM.indexOf(`resource "stripe_price" "${resource}"`))
    return Number(block.match(/unit_amount\s*=\s*(\d+)/)![1])
  }

  it.each([
    ['plans_pro_monthly', PLANS.pro.monthlyUsd],
    ['plans_pro_yearly', PLANS.pro.yearlyUsd],
    ['plans_extra_account_monthly', PLANS.pro.extraAccountMonthlyUsd],
    ['plans_extra_account_yearly', PLANS.pro.extraAccountYearlyUsd],
  ])('%s matches plans.json', (resource, usd) => {
    expect(cents(resource)).toBe(usd * 100)
  })
})

describe('the advertised price is the charged price', () => {
  it('matches the Stripe unit_amount in Terraform', () => {
    const block = TERRAFORM.slice(TERRAFORM.indexOf('resource "stripe_price" "account_monthly"'))
    const match = block.match(/unit_amount\s*=\s*(\d+)/)
    expect(match).not.toBeNull()
    const cents = Number(match![1])
    expect(cents % 100).toBe(0) // a non-round price would render wrong as `$5`
    expect(cents / 100).toBe(ACCOUNT_PRICE_USD)
  })

  it('is rendered from the constant, never typed into the page', () => {
    expect(CALCULATOR).toContain('ACCOUNT_PRICE_USD')
    for (const [name, source] of [
      ['calculator', CALCULATOR],
      ['landing', LANDING],
    ] as const) {
      expect(`${name}: ${/\$\{?5\}?\s*\/?\s*(month|mo\b)/.test(source)}`).toBe(`${name}: false`)
    }
  })

  it('is stated once, by the landing rendering the same calculator', () => {
    // The landing previously restated the price in its own markup, and twice it
    // drifted: the Free/Pro tier cards outlived the tiers, and the card that
    // replaced them still offered an upgrade "when you outgrow the free tier"
    // months after the tiers were deleted. Rendering the real component is what
    // stops that recurring, so it is the thing pinned here.
    expect(LANDING).toContain('PricingCalculator')
    expect(LANDING).toContain('usePricingCalculatorLabels')
  })
})

describe('the advertised allowance is the enforced allowance', () => {
  it('comes from plan-limits on every surface that shows it', () => {
    // The landing is absent on purpose: it renders the calculator rather than
    // its own copy of the number, which the test above pins.
    for (const source of [PAGE, CALCULATOR]) {
      expect(source).toContain('FREE_ACCOUNT_ALLOWANCE')
    }
  })

  it('is what the usage plan actually enforces', () => {
    expect(PLAN_LIMITS.usage.socialAccounts).toBe(FREE_ACCOUNT_ALLOWANCE)
  })

  it('does not claim unlimited accounts', () => {
    // The page sells a per-account price; if the allowance were ever null the
    // limit check would return early and accounts would be free — the page
    // would then be charging for something the product gives away.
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

  it('is what the price list offers a person for', () => {
    expect(CALCULATOR).toContain('SELF_SERVE_ACCOUNT_CEILING')
    expect(CALCULATOR).toContain('listCeiling')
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

  it.each(Object.keys(locales))('%s has the calculator block', (locale) => {
    const page = locales[locale as 'en' | 'es'].pricingPage as {
      calculator: Record<string, unknown>
      priceList: Record<string, unknown>
    }
    for (const key of [
      'label', 'unit', 'hint', 'free', 'priceEyebrow', 'perMonth',
      'formulaPaid', 'formulaTotal', 'total', 'freeNote', 'cta', 'reassure', 'decrease', 'increase',
    ]) {
      expect(page.calculator[key]).toBeTruthy()
    }
    for (const key of ['eyebrow', 'accounts', 'free', 'note']) {
      expect(page.priceList[key]).toBeTruthy()
    }
  })

  it.each(Object.keys(locales))('%s keeps the ICU placeholders that carry the numbers', (locale) => {
    // Without these the copy renders as static text and the number silently
    // stops tracking FREE_ACCOUNT_ALLOWANCE / ACCOUNT_PRICE_USD — the exact
    // drift this file exists to catch, and invisible in the locale nobody
    // reads. The calculator states the arithmetic in full, so every operand
    // in it is a placeholder and none may be hardcoded.
    const page = locales[locale as 'en' | 'es'].pricingPage as {
      calculator: { hint: string; formulaPaid: string; formulaTotal: string; freeNote: string }
      priceList: { accounts: string; note: string }
      closing: { sub: string }
      trust: string
    }
    expect(page.calculator.hint).toContain('{free}')
    expect(page.calculator.formulaPaid).toContain('{count')
    expect(page.calculator.formulaPaid).toContain('{price')
    expect(page.calculator.formulaTotal).toContain('{total')
    expect(page.calculator.freeNote).toContain('{count')
    expect(page.priceList.accounts).toContain('{count')
    expect(page.priceList.note).toContain('{price')
    expect(page.trust).toContain('{free}')
    expect(page.closing.sub).toContain('{free}')
  })

  it.each(Object.keys(locales))('%s keeps the landing section copy', (locale) => {
    // The section's own copy is now just its heading and the link out; the
    // price itself comes from the shared calculator's keys, checked above.
    const landing = locales[locale as 'en' | 'es'].pricing as Record<string, string>
    for (const key of ['headline', 'description', 'fullLink']) {
      expect(landing[key]).toBeTruthy()
    }
    expect(landing.description).not.toMatch(/outgrow|free tier/i)
  })
})
