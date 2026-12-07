/**
 * `trial-price-copy`: the trial banner names the plan's monthly price and
 * what stops on Free, and Plan & billing says what yearly saves in money,
 * per plan. Off is the copy from before. Every figure comes from plans.json.
 */
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { createTranslator, type getMessages } from '@/lib/translations'
import { PLANS } from '@/lib/billing/entitlements'
import { money, usd } from '@/lib/billing/plan-copy-vars'
import { planPrice } from '@/lib/billing/currency'
import { trialPriceCopyOn, yearlySaving } from '@/lib/billing/trial-price-copy'
import { EVENTS } from '@/lib/events'

jest.mock('@/lib/posthog-ready', () => ({ whenPostHogReady: () => () => {} }))

type Catalog = typeof en
const format = (catalog: Catalog, path: string, values: Record<string, string | number | null>, _locale: string) => {
  const dot = path.lastIndexOf('.')
  const t = createTranslator(catalog as unknown as ReturnType<typeof getMessages>, path.slice(0, dot))
  return t(path.slice(dot + 1), values as Record<string, string | number>)
}

describe('trial-price-copy flag value', () => {
  it('is on for a boolean rollout or the test variant, off otherwise', () => {
    expect(trialPriceCopyOn(true)).toBe(true)
    expect(trialPriceCopyOn('test')).toBe(true)
    expect(trialPriceCopyOn('control')).toBe(false)
    expect(trialPriceCopyOn(false)).toBe(false)
    expect(trialPriceCopyOn(undefined)).toBe(false)
    expect(trialPriceCopyOn(null)).toBe(false)
  })
})

describe('yearlySaving', () => {
  it('is twelve monthly payments less the yearly price, per plan and currency', () => {
    for (const plan of ['builder', 'business', 'scale', 'agency'] as const) {
      for (const currency of ['usd', 'eur'] as const) {
        const expected = planPrice(plan, 'month', currency) * 12 - planPrice(plan, 'year', currency)
        expect(yearlySaving(plan, currency)).toBe(Math.max(0, expected))
      }
    }
  })

  it('reads the plans file, not a typed-in figure', () => {
    expect(yearlySaving('builder', 'usd')).toBe(PLANS.builder.monthlyUsd * 12 - PLANS.builder.yearlyUsd)
  })
})

describe('copy', () => {
  const builderMonthly = (locale: string) => money(usd(planPrice('builder', 'month', 'usd')), locale, 'usd')
  const saving = (locale: string) => money(usd(yearlySaving('builder', 'usd')), locale, 'usd')
  const free = { accounts: PLANS.free.accounts, posts: PLANS.free.postsPerMonth }

  it('says what stops on Free and puts the price on the button, in en', () => {
    expect(format(en, 'plans.trialBanner.freeNoAnalytics', free, 'en')).toBe(
      `Then you move to Free: ${free.accounts} accounts, ${free.posts} posts a month, no analytics.`
    )
    expect(format(en, 'plans.trialBanner.ctaPrice', { plan: 'Pro', price: builderMonthly('en') }, 'en')).toBe(
      `Keep Pro · ${builderMonthly('en')}/mo`
    )
    expect(format(en, 'plans.billing.change.yearlySavesPlan', { amount: saving('en') }, 'en')).toBe(
      `Yearly saves ${saving('en')}`
    )
  })

  it('and in es, with the sign after the amount', () => {
    expect(format(es as Catalog, 'plans.trialBanner.freeNoAnalytics', free, 'es')).toBe(
      `Entonces pasas al plan Free: ${free.accounts} cuentas, ${free.posts} posts al mes, sin analíticas.`
    )
    expect(builderMonthly('es')).toMatch(/^\d+(,\d+)? \$$/)
    expect(format(es as Catalog, 'plans.trialBanner.ctaPrice', { plan: 'Pro', price: builderMonthly('es') }, 'es')).toBe(
      `Mantener Pro · ${builderMonthly('es')}/mes`
    )
    expect(format(es as Catalog, 'plans.billing.change.yearlySavesPlan', { amount: saving('es') }, 'es')).toBe(
      `El anual ahorra ${saving('es')}`
    )
  })

  it('keeps the copy from before for the flag off', () => {
    expect(en.plans.trialBanner.cta).toBe('Keep {plan}')
    expect(en.plans.trialBanner.free).toBe('Then you move to Free: {accounts} accounts and {posts} posts a month.')
    expect(en.plans.billing.change.yearlySave).toBe('-{percent}%')
  })
})

it('names the banner view event', () => {
  expect(EVENTS.TRIAL_BANNER_VIEWED).toBe('trial_banner_viewed')
})
