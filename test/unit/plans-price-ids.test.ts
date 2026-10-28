/**
 * The plan price ids: every paid plan is read from the generated file, each
 * plan that bills extras has its own extra-account price, and a plan whose
 * prices Terraform has not created yet (Scale or Agency, until it is
 * applied) is refused without taking Pro and Business off sale.
 */

jest.mock('@/lib/config', () => ({ getConfig: () => ({ environment: 'dev' }) }))

const set = (name: string) => ({
  productId: `prod_${name}`,
  monthly: `price_${name}_m`,
  yearly: `price_${name}_y`,
})
const empty = { productId: null, monthly: null, yearly: null }

function load(file: Record<string, unknown>) {
  let mod: typeof import('@/lib/billing/plans-price-ids') | undefined
  jest.isolateModules(() => {
    jest.doMock('../../config/stripe/plans-price-ids.dev.json', () => file)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('@/lib/billing/plans-price-ids')
  })
  return mod!
}

const FULL = {
  builder: set('builder'),
  business: set('business'),
  scale: set('scale'),
  agency: set('agency'),
  agencyExtraAccount: set('agency_extra'),
}

describe('plansPriceKind', () => {
  const { plansPriceKind } = load(FULL)

  it.each([
    ['price_builder_m', { item: 'builder', interval: 'month' }],
    ['price_business_y', { item: 'business', interval: 'year' }],
    ['price_scale_m', { item: 'scale', interval: 'month' }],
    ['price_scale_y', { item: 'scale', interval: 'year' }],
    ['price_agency_m', { item: 'agency', interval: 'month' }],
    ['price_agency_y', { item: 'agency', interval: 'year' }],
    ['price_agency_extra_y', { item: 'extra_account', interval: 'year', plan: 'agency' }],
  ])('reads %s', (price, kind) => {
    expect(plansPriceKind(price)).toEqual(kind)
  })

  it('knows no other price', () => {
    expect(plansPriceKind('price_legacy_pro')).toBeNull()
    // Business's retired extra-account price (removed 2026-10-28) is no plans price.
    expect(load({ ...FULL, extraAccount: set('extra') }).plansPriceKind('price_extra_m')).toBeNull()
    expect(plansPriceKind(null)).toBeNull()
  })
})

describe('the getters', () => {
  const { getPlanPriceId, getExtraAccountPriceId } = load(FULL)

  it('price every paid plan', () => {
    expect(getPlanPriceId('builder', 'month')).toBe('price_builder_m')
    expect(getPlanPriceId('business', 'year')).toBe('price_business_y')
    expect(getPlanPriceId('scale', 'month')).toBe('price_scale_m')
    expect(getPlanPriceId('scale', 'year')).toBe('price_scale_y')
    expect(getPlanPriceId('agency', 'year')).toBe('price_agency_y')
  })

  it('give Agency, the one plan that bills extras, its extra-account price', () => {
    expect(getExtraAccountPriceId('agency', 'month')).toBe('price_agency_extra_m')
    expect(getExtraAccountPriceId('agency', 'year')).toBe('price_agency_extra_y')
  })
})

describe('before Terraform has created the Agency prices', () => {
  // A file written before Agency existed: no agency keys at all.
  const before = load({
    builder: set('builder'),
    business: set('business'),
  })
  const nulls = load({ ...FULL, agency: empty, agencyExtraAccount: empty })

  it('keeps Pro and Business on sale', () => {
    for (const mod of [before, nulls]) {
      expect(mod.arePlansPricesConfigured()).toBe(true)
      expect(mod.isPlanPriceConfigured('builder')).toBe(true)
      expect(mod.isPlanPriceConfigured('business')).toBe(true)
    }
  })

  it('refuses Agency rather than bill against nothing', () => {
    for (const mod of [before, nulls]) {
      expect(mod.isPlanPriceConfigured('agency')).toBe(false)
      expect(() => mod.getPlanPriceId('agency', 'month')).toThrow(/Agency price/)
      expect(() => mod.getExtraAccountPriceId('agency', 'month')).toThrow(/Agency extra account/)
      expect(mod.plansPriceKind('price_agency_m')).toBeNull()
    }
  })

  it('refuses Agency when only its extra-account price is missing', () => {
    expect(load({ ...FULL, agencyExtraAccount: empty }).isPlanPriceConfigured('agency')).toBe(false)
    expect(load(FULL).isPlanPriceConfigured('agency')).toBe(true)
  })
})

describe('before Terraform has created the Scale prices', () => {
  // The placeholder the config files carry until a targeted apply writes ids,
  // and a file written before Scale existed.
  const nulls = load({ ...FULL, scale: empty })
  const before = load({
    builder: set('builder'),
    business: set('business'),
    agency: set('agency'),
    agencyExtraAccount: set('agency_extra'),
  })

  it('refuses Scale rather than bill against nothing, keeping the rest on sale', () => {
    for (const mod of [nulls, before]) {
      expect(mod.isPlanPriceConfigured('scale')).toBe(false)
      expect(() => mod.getPlanPriceId('scale', 'month')).toThrow(/Scale price/)
      expect(mod.plansPriceKind('price_scale_m')).toBeNull()
      expect(mod.arePlansPricesConfigured()).toBe(true)
      expect(mod.isPlanPriceConfigured('agency')).toBe(true)
    }
  })

  it('sells Scale once its prices are written', () => {
    expect(load(FULL).isPlanPriceConfigured('scale')).toBe(true)
  })
})
