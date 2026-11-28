/**
 * EUR alongside USD (#3411): which currency a reader is shown (and Checkout
 * charges), the prices in each, how they print, an X credits checkout in the
 * buyer's currency, and a referral credit landing in the referrer's; and
 * Adaptive Pricing for every other currency (#3550).
 * Stripe here is a test double: nothing reaches the Stripe API.
 */
process.env.STRIPE_SECRET_KEY ||= 'sk_test_dummy'

const sessions: Array<Record<string, unknown>> = []
let userDoc: Record<string, unknown> = {}

jest.mock('firebase-admin/firestore', () => ({ FieldValue: { increment: (n: number) => ({ increment: n }) } }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn() }))
jest.mock('@/lib/stripe-retry', () => ({ retryStripeCall: (fn: () => unknown) => fn() }))
jest.mock('@/services/stripe-customer-service', () => ({
  StripeCustomerService: { getOrCreateStripeCustomer: async () => 'cus_1' },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({ get: async () => ({ data: () => userDoc, createTime: { toMillis: () => Date.now() - 86_400_000 } }) }),
    }),
  }),
}))
jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    checkout: {
      sessions: {
        create: async (params: Record<string, unknown>) => {
          sessions.push(params)
          return { id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' }
        },
      },
    },
  }))
)

import fs from 'fs'
import path from 'path'
import devPlansPriceIds from '../../config/stripe/plans-price-ids.dev.json'
import {
  EUR_COUNTRIES,
  chargedCurrency,
  convertAtListParity,
  currencyForCountry,
  displayCurrency,
  isEurOffered,
  extraAccountPrice,
  money,
  planCurrencyOf,
  planPrice,
  xCreditPackPrice,
} from '@/lib/billing/currency'
import { PLANS, PAID_PLANS } from '@/lib/billing/entitlements'
import { planMoneyVars } from '@/lib/billing/plan-copy-vars'
import { planCardPrice } from '@/components/pricing/plan-prices'
import { createXCreditsCheckout } from '@/lib/billing/x-credits'
import { referralCreditIn } from '@/lib/referrals/referral-credit'

/** The price-ids file as Terraform writes it once the EUR options exist (`currencies`). */
const ids = devPlansPriceIds as { currencies?: string[] }
const committed = ids.currencies
beforeEach(() => {
  ids.currencies = ['eur', 'usd']
})
afterAll(() => {
  if (committed) ids.currencies = committed
  else delete ids.currencies
})

describe('the currency a reader sees', () => {
  it('stays USD everywhere until the Stripe prices carry EUR, so no page shows a price Checkout cannot charge', () => {
    delete ids.currencies
    expect(isEurOffered()).toBe(false)
    expect(currencyForCountry('ES')).toBe('usd')
    expect(displayCurrency({ subscriptionCurrency: null, country: 'DE' })).toBe('usd')
    ids.currencies = ['eur', 'usd']
    expect(isEurOffered()).toBe(true)
  })

  it('is EUR where the euro is the currency, USD anywhere else or unknown', () => {
    for (const country of ['ES', 'DE', 'FR', 'IT', 'NL', 'IE', 'BG', 'es']) expect(currencyForCountry(country)).toBe('eur')
    // EU but not the euro, and the rest of the world.
    for (const country of ['PL', 'SE', 'DK', 'GB', 'CH', 'US', 'MX']) expect(currencyForCountry(country)).toBe('usd')
    expect(currencyForCountry(null)).toBe('usd')
    expect(currencyForCountry('')).toBe('usd')
    expect(EUR_COUNTRIES.size).toBeGreaterThan(20)
  })

  it("is a payer's subscription currency wherever they are", () => {
    expect(displayCurrency({ subscriptionCurrency: 'usd', country: 'ES' })).toBe('usd')
    expect(displayCurrency({ subscriptionCurrency: 'eur', country: 'US' })).toBe('eur')
    expect(displayCurrency({ subscriptionCurrency: null, country: 'ES' })).toBe('eur')
    // A currency the plans are not priced in falls back to where they are.
    expect(displayCurrency({ subscriptionCurrency: 'gbp', country: 'US' })).toBe('usd')
    expect(planCurrencyOf('EUR')).toBe('eur')
  })
})

describe('the prices in each currency', () => {
  it('reads every plan and the extra account from plans.json', () => {
    for (const plan of PAID_PLANS) {
      expect(planPrice(plan, 'month', 'usd')).toBe(PLANS[plan].monthlyUsd)
      expect(planPrice(plan, 'year', 'usd')).toBe(PLANS[plan].yearlyUsd)
      expect(planPrice(plan, 'month', 'eur')).toBe(PLANS[plan].monthlyEur)
      expect(planPrice(plan, 'year', 'eur')).toBe(PLANS[plan].yearlyEur)
      expect(PLANS[plan].monthlyEur).toBeGreaterThan(0)
    }
    expect(extraAccountPrice('agency', 'month', 'eur')).toBe(PLANS.agency.extraAccountMonthlyEur)
    expect(extraAccountPrice('agency', 'year', 'usd')).toBe(PLANS.agency.extraAccountYearlyUsd)
    expect(xCreditPackPrice('link', 'eur')).toBe(PLANS.xCredits.link.eur)
    expect(xCreditPackPrice('post', 'usd')).toBe(PLANS.xCredits.post.usd)
  })

  it('draws the cards in the reader currency, the offer applied to the EUR price', () => {
    const offer = PLANS.foundingOffer.percentOff
    expect(planCardPrice('builder', 'month', null, 'eur').price).toBe(String(PLANS.builder.monthlyEur))
    const yearly = planCardPrice('builder', 'year', offer, 'eur')
    expect(yearly.yearTotal).toBe(String(PLANS.builder.yearlyEur))
    expect(yearly.firstYear).toBe(String((PLANS.builder.yearlyEur * (100 - offer)) / 100))
    // No currency is USD, as every caller before EUR existed.
    expect(planCardPrice('business', 'month', null).price).toBe(String(PLANS.business.monthlyUsd))
  })

  it('prints each with its sign where each locale puts it', () => {
    expect(money('19', 'en', 'usd')).toBe('$19')
    expect(money('19', 'en', 'eur')).toBe('€19')
    expect(money('5.07', 'es', 'eur')).toBe('5,07 €')
    expect(money('19', 'es')).toBe('19 $')
  })

  it('fills the FAQ prices with the sign, so its copy never types one', () => {
    const eur = planMoneyVars('eur', 'en')
    expect(eur.builderPrice).toBe(`€${PLANS.builder.monthlyEur}`)
    expect(eur.agencyExtra).toBe(`€${PLANS.agency.extraAccountMonthlyEur}`)
    expect(eur.freePrice).toBe('€0')
    expect(planMoneyVars('usd', 'es').builderYearly).toBe(`${PLANS.builder.yearlyUsd} $`)
    // Everything else is PLAN_COPY_VARS.
    expect(eur.free).toBe(PLANS.free.accounts)
  })

  it('ships no literal $ beside a price placeholder in the messages that now take money', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    for (const messages of [require('@/messages/en.json'), require('@/messages/es.json')]) {
      const page = messages.aiNative.pricingPage
      const strings = [
        page.faq.q2.a,
        page.faq.q7.a,
        page.faq.q11.a,
        page.plans.billedYearly,
        page.plans.orYearly,
        page.plans.firstYear,
        page.plans.agency.thenEach,
        page.compare.values.xLinks,
        messages.plans.switch.then,
        messages.plans.switch.thenNoDate,
        messages.plans.switch.thenFrom,
        messages.plans.billing.plan.upgradeTo,
        messages.plans.billing.plan.keepTo,
        messages.plans.billing.offer.plan,
        messages.plans.billing.change.firstYearThen,
        messages.plans.upgrade.reason.scale_account_limit,
      ] as string[]
      for (const s of strings) expect(s).not.toMatch(/\$\{|\} \$|\$\d/)
    }
  })
})

describe('an X credits checkout', () => {
  beforeEach(() => {
    sessions.length = 0
    userDoc = { proPlan: 'builder', proStatus: 'active', proSubscriptionId: 'sub_1', billingModel: 'plans' }
  })

  const lineItem = () => (sessions[0].line_items as Array<{ price_data: { currency: string; unit_amount: number } }>)[0].price_data

  it("charges a buyer in a euro country in EUR, at plans.json's EUR pack price", async () => {
    await createXCreditsCheckout({ userId: 'u1', userEmail: 'u1@example.com', kind: 'link', packs: 1, country: 'ES' })
    expect(lineItem()).toMatchObject({ currency: 'eur', unit_amount: Math.round(PLANS.xCredits.link.eur * 100) })
  })

  it('charges a USD subscriber in USD even from a euro country', async () => {
    userDoc = { ...userDoc, proCurrency: 'usd' }
    await createXCreditsCheckout({ userId: 'u1', userEmail: 'u1@example.com', kind: 'link', packs: 1, country: 'ES' })
    expect(lineItem()).toMatchObject({ currency: 'usd', unit_amount: Math.round(PLANS.xCredits.link.usd * 100) })
  })

  it('charges USD elsewhere', async () => {
    await createXCreditsCheckout({ userId: 'u1', userEmail: 'u1@example.com', kind: 'link', packs: 1, country: 'US' })
    expect(lineItem()).toMatchObject({ currency: 'usd' })
  })
})

describe('a referral credit', () => {
  it('lands in the referrer subscription currency, at list parity', () => {
    expect(referralCreditIn(725, 'usd', 'usd')).toEqual({ creditCurrency: 'usd', credit: 725 })
    expect(referralCreditIn(725, 'eur', 'eur')).toEqual({ creditCurrency: 'eur', credit: 725 })
    const toUsd = referralCreditIn(725, 'eur', 'usd')
    expect(toUsd).toEqual({ creditCurrency: 'usd', credit: convertAtListParity(725, 'eur', 'usd') })
    // A referrer synced before EUR existed pays in USD.
    expect(referralCreditIn(725, 'eur', undefined).creditCurrency).toBe('usd')
    // A currency the plans are not priced in is credited as it was paid.
    expect(referralCreditIn(500, 'gbp', 'usd')).toEqual({ creditCurrency: 'gbp', credit: 500 })
  })

  it('converts at the ratio of the Pro prices, rounding down', () => {
    const ratio = PLANS.builder.monthlyUsd / PLANS.builder.monthlyEur
    expect(convertAtListParity(1000, 'eur', 'usd')).toBe(Math.floor(1000 * ratio))
    expect(convertAtListParity(1000, 'usd', 'usd')).toBe(1000)
  })
})

describe('Adaptive Pricing outside EUR (#3550)', () => {
  it('names the currency the card was charged in: the presentment one when Checkout converted', () => {
    // A USD price converted for a buyer in the UK.
    expect(chargedCurrency({ currency: 'usd', presentment_details: { presentment_currency: 'gbp' } })).toBe('gbp')
    // A EUR `currency_options` price is no conversion: the session is already in EUR.
    expect(chargedCurrency({ currency: 'eur', presentment_details: null })).toBe('eur')
    expect(chargedCurrency({ currency: 'USD' })).toBe('usd')
    expect(chargedCurrency({ currency: null })).toBeNull()
  })

  it('is on in every Checkout Session we create, not left to the account default', () => {
    const root = path.join(__dirname, '../../src')
    const files: string[] = []
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (/\.tsx?$/.test(entry.name)) files.push(full)
      }
    }
    walk(root)
    const creators = files.filter((file) => fs.readFileSync(file, 'utf8').includes('checkout.sessions.create('))
    expect(creators.length).toBeGreaterThanOrEqual(4)
    for (const file of creators) {
      const source = fs.readFileSync(file, 'utf8')
      const creates = source.split('checkout.sessions.create(').length - 1
      const adaptive = source.split('adaptive_pricing: { enabled: true }').length - 1
      expect({ file: path.relative(root, file), adaptive }).toEqual({ file: path.relative(root, file), adaptive: creates })
    }
  })

  it('pricing notes name the currency the cards are in, and say checkout shows USD in the local currency', () => {
    for (const locale of ['en', 'es'] as const) {
      const messages = JSON.parse(fs.readFileSync(path.join(__dirname, `../../src/messages/${locale}.json`), 'utf8'))
      // The two branches of `{currency, select, eur {…} other {…}}`, as next-intl picks them on the page.
      const branches = (message: string) => {
        const match = message.match(/\{currency, select, eur \{([^{}]*)\} other \{([^{}]*)\}\}/)
        expect(match).not.toBeNull()
        return { eur: match![1], usd: match![2] }
      }
      for (const message of [messages.aiNative.pricingPage.plans.taxNote, messages.plans.billing.change.footnote]) {
        const { eur, usd } = branches(message)
        expect(usd).toMatch(locale === 'en' ? /US dollars.*local currency/ : /dólares.*moneda local/)
        expect(eur).toMatch(/euros/)
        expect(eur).not.toMatch(/dollars|dólares|local/)
      }
    }
  })
})
