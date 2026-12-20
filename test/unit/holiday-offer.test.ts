/**
 * The holiday sale (`billing/holiday-offer.ts`): its schedule from plans.json
 * and the `HOLIDAY_OFFER` override, who gets it (anyone not paying and not
 * comped), where it ranks among the yearly offers, what an AI and the API are
 * told, and the email that announces it. Windows and coupons here are invented.
 */
import { DEFAULT_HOLIDAY_OFFER, HOLIDAY_OFFER_KIND, activeHolidayOfferEnd, holidayOffer, holidaySaleNow } from '@/lib/billing/holiday-offer'
import { PLANS, activeYearlyOffer } from '@/lib/billing/entitlements'
import { billingContext } from '@/lib/billing/billing-context'
import { holidaySale } from '@/lib/emails/lifecycle/holiday-sale'

const BASE = {
  enabled: true,
  couponId: 'test-holiday-coupon',
  percentOff: 50,
  startsAt: '2031-12-20T00:00:00+01:00',
  endsAt: '2031-12-31T23:59:59+01:00',
}
const INSIDE = Date.parse('2031-12-24T12:00:00Z')
const END = Date.parse('2031-12-31T22:59:59Z')

const off = process.env.HOLIDAY_OFFER
afterEach(() => {
  process.env.HOLIDAY_OFFER = off
})

describe('holidayOffer', () => {
  it('ships in plans.json on the founding coupon, ending 31 December 23:59 Madrid time', () => {
    expect(DEFAULT_HOLIDAY_OFFER).toMatchObject({ enabled: true, couponId: PLANS.foundingOffer.couponId, percentOff: 50 })
    expect(new Date(String(DEFAULT_HOLIDAY_OFFER.endsAt)).toISOString()).toBe('2026-12-31T22:59:59.000Z')
    expect(holidayOffer('', DEFAULT_HOLIDAY_OFFER)).toMatchObject({ couponId: 'founding-50-first-year', percentOff: 50 })
  })

  it('reads the base schedule, and the setting switches it off or moves its end without a deploy', () => {
    expect(holidayOffer("", BASE)).toEqual({
      couponId: 'test-holiday-coupon',
      percentOff: 50,
      startsAt: Date.parse(BASE.startsAt),
      endsAt: END,
    })
    expect(holidayOffer('{"enabled": false}', BASE)).toBeNull()
    expect(holidayOffer('{"endsAt": "2032-01-06T22:59:59Z"}', BASE)?.endsAt).toBe(Date.parse('2032-01-06T22:59:59Z'))
  })

  it('a malformed setting or schedule means no sale', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(holidayOffer('not json', BASE)).toBeNull()
      expect(holidayOffer('[1]', BASE)).toBeNull()
      expect(holidayOffer('{"enabled": "yes"}', BASE)).toBeNull()
      expect(holidayOffer('{"percentOff": 100}', BASE)).toBeNull()
      expect(holidayOffer('{"endsAt": "2031-12-01T00:00:00Z"}', BASE)).toBeNull()
    } finally {
      warn.mockRestore()
    }
  })

  it('is open from its start until its end, then switches off by itself', () => {
    const offer = holidayOffer("", BASE)
    expect(activeHolidayOfferEnd(Date.parse('2031-12-19T22:59:59Z'), offer)).toBeNull()
    expect(activeHolidayOfferEnd(INSIDE, offer)).toBe(END)
    expect(activeHolidayOfferEnd(END, offer)).toBeNull()
  })
})

describe('holidaySaleNow (what the top bar is rendered from)', () => {
  it('gives the percentage and the ISO end while open, and nothing before, after or switched off', () => {
    process.env.HOLIDAY_OFFER = JSON.stringify(BASE)
    expect(holidaySaleNow(INSIDE)).toEqual({ percentOff: 50, endsAt: new Date(END).toISOString() })
    expect(holidaySaleNow(END)).toBeNull()
    expect(holidaySaleNow(Date.parse('2031-12-01T00:00:00Z'))).toBeNull()
    process.env.HOLIDAY_OFFER = JSON.stringify({ ...BASE, enabled: false })
    expect(holidaySaleNow(INSIDE)).toBeNull()
  })
})

describe('who gets the holiday sale', () => {
  beforeEach(() => {
    process.env.HOLIDAY_OFFER = JSON.stringify(BASE)
  })

  it('Free, a trial and a visitor get it on a yearly checkout', () => {
    for (const user of [undefined, {}, { proTrialEndsAt: new Date(INSIDE + 86_400_000) }]) {
      expect(activeYearlyOffer(user, INSIDE)).toEqual({ kind: 'holiday', couponId: 'test-holiday-coupon', percentOff: 50, endsAt: END })
    }
  })

  it('a payer (monthly included) or a comp never does', () => {
    expect(activeYearlyOffer({ proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder', proInterval: 'month' }, INSIDE)).toBeNull()
    expect(activeYearlyOffer({ compPlan: 'business' }, INSIDE)).toBeNull()
  })

  it("a founding-offer holder keeps their own, which ranks first", () => {
    const own = new Date(INSIDE + 2 * 86_400_000)
    expect(activeYearlyOffer({ foundingOfferEndsAt: own }, INSIDE)?.kind).toBe('founding')
  })

  it('an AI and the API are told the sale and its Pro price, a payer nothing', () => {
    const free = billingContext({ billingModel: 'plans', proTrialEndsAt: new Date('2031-11-01') }, INSIDE)
    expect(free.holidayOffer).toEqual({ percentOff: 50, endsAt: new Date(END).toISOString() })
    expect(free.activeOffer).toMatchObject({ kind: 'holiday', firstYearPriceUsd: PLANS.builder.yearlyUsd / 2 })
    const payer = billingContext(
      { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder', proInterval: 'month' },
      INSIDE
    )
    expect(payer.holidayOffer).toBeUndefined()
    expect(payer.activeOffer).toBeUndefined()
  })

  it('the tag every event carries is holiday_yearly', () => {
    expect(HOLIDAY_OFFER_KIND).toBe('holiday_yearly')
  })
})

describe('the holiday sale email', () => {
  it('is written in both languages, with the struck-through price from plans.json and one button to the pricing page', () => {
    const full = `$${PLANS.builder.yearlyUsd}`
    const half = `$${PLANS.builder.yearlyUsd / 2}`
    expect(holidaySale.subject).toContain('A holiday present from Antwork')
    expect(holidaySale.subject).toContain('Un regalo de Navidad de Antwork')
    expect(holidaySale.html).toContain(`text-decoration:line-through;">${full}`)
    expect(holidaySale.html).toContain(half)
    expect(holidaySale.html).toContain(`${PLANS.builder.yearlyUsd} $`)
    expect(holidaySale.html).toMatch(/https:\/\/antwork\.io\/pricing\?utm_source=[^"]*utm_campaign=holiday-sale/)
    expect(holidaySale.html).toMatch(/https:\/\/antwork\.io\/es\/pricing\?/)
    expect(holidaySale.html.match(/Open my present/g)).toHaveLength(1)
    expect(holidaySale.html.match(/Abrir mi regalo/g)).toHaveLength(1)
    expect(holidaySale.html).toContain('Ends 31 December')
    expect(holidaySale.html).toContain('Termina el 31 de diciembre')
    expect(holidaySale.html).toContain('email/heroes/holiday-sale.png')
    expect(holidaySale.target).toEqual({ kind: 'unpublished' })
    expect(holidaySale.sender).toBe('iker')
  })

  it('greets by first name only when it looks real, as every lifecycle email does', () => {
    expect(holidaySale.html).toContain('{% if first_name != blank %}Hi {{ first_name }},{% else %}Hi,{% endif %}')
  })
})
