import { readFileSync } from 'fs'
import { join } from 'path'

import { PLAN_LIMITS } from '@/lib/plan-limits'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * The pricing page must show the limits the server actually enforces.
 *
 * The previous page rendered "2 social accounts" / "20 posts / month" /
 * "1 workspace" as translated sentences in `landing.pricing.freeTier.features`
 * — two hand-maintained copies, in two languages, of numbers that live in
 * `src/lib/plan-limits.ts` and are enforced in `quota-helpers.ts`. Changing the
 * free tier meant editing three places, and forgetting one of them advertised a
 * quota the product would then refuse, in one locale only, with no test to say so.
 *
 * The redesigned page reads `PLAN_LIMITS` directly. These tests keep it that way.
 */
const PAGE = join(process.cwd(), 'src/app/[locale]/(public)/pricing/page.tsx')
const source = readFileSync(PAGE, 'utf8')

/** The three limits the page draws as capacity meters. */
const METERED_KEYS = ['socialAccounts', 'postsPerCycle', 'workspaces'] as const

describe('pricing page limits come from PLAN_LIMITS', () => {
  it('reads the limits from the enforcement constant, not a literal', () => {
    expect(source).toContain("from '@/lib/plan-limits'")
    expect(source).toContain('PLAN_LIMITS.free[row.limitKey]')
  })

  it.each(METERED_KEYS)('%s is a real key on the free plan', (key) => {
    // A typo'd limitKey would render `0` on the page rather than fail to
    // compile, because `PLAN_LIMITS.free[...] ?? 0` swallows undefined.
    expect(PLAN_LIMITS.free).toHaveProperty(key)
    expect(typeof PLAN_LIMITS.free[key]).toBe('number')
  })

  it.each(METERED_KEYS)('%s is unlimited on pro, which is what the meter claims', (key) => {
    // The Pro meter renders "Unlimited" and an infinity glyph unconditionally.
    // If a ceiling were ever introduced on Pro, that would become a lie.
    expect(PLAN_LIMITS.pro[key]).toBeNull()
  })

  it('does not hardcode the free numbers anywhere in the page', () => {
    // Catches a well-meaning revert to literal copy. Scoped to the meter block
    // so unrelated numbers (font sizes, spacing) do not trip it.
    const meterBlock = source.slice(source.indexOf('METER_ROWS'), source.indexOf('EVERY_PLAN_ITEMS'))
    for (const value of Object.values(PLAN_LIMITS.free)) {
      expect(meterBlock).not.toContain(`${value} social`)
      expect(meterBlock).not.toContain(`${value} post`)
      expect(meterBlock).not.toContain(`${value} workspace`)
    }
  })
})

describe('pricing copy ships in both locales', () => {
  const enPricing = en.aiNative.pricingPage as Record<string, unknown>
  const esPricing = es.aiNative.pricingPage as Record<string, unknown>

  it('has the new meter and CTA blocks in en and es', () => {
    for (const block of ['meters', 'everyPlan', 'cta']) {
      expect(enPricing).toHaveProperty(block)
      expect(esPricing).toHaveProperty(block)
    }
  })

  it.each(['en', 'es'])('%s keeps the {limit} placeholder in freeStopsAt', (locale) => {
    // Without the ICU placeholder the caption renders as static text and the
    // number silently stops tracking PLAN_LIMITS — the exact drift this page
    // was rebuilt to prevent, and invisible in the locale nobody reads.
    const pricing = (locale === 'en' ? enPricing : esPricing) as {
      meters: { freeStopsAt: string }
    }
    expect(pricing.meters.freeStopsAt).toContain('{limit}')
  })

  it.each(['en', 'es'])('%s names every metered row', (locale) => {
    const pricing = (locale === 'en' ? enPricing : esPricing) as {
      meters: { rows: Record<string, string> }
    }
    // These ids are the `row.id` values the page interpolates into
    // `meters.rows.${row.id}`; a missing one renders the literal key path.
    for (const id of ['socialAccounts', 'posts', 'workspaces']) {
      expect(pricing.meters.rows[id]).toBeTruthy()
    }
  })
})
