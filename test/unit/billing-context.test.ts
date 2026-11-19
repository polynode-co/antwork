/**
 * `billingContext`: what an AI (MCP `account.billing`) and the REST API
 * (`GET /api/v1/usage` `billing`) are told about the user's plan beyond its
 * limits: where to change it, what is time-limited, what is scheduled.
 */
import { billingContext } from '@/lib/billing/billing-context'

const NOW = Date.parse('2026-11-10T00:00:00Z')
const OFFER_END = new Date('2026-11-30T23:59:59Z')
const RENEWS = new Date('2026-12-05T08:00:00Z')

describe('billingContext', () => {
  it("gives a migrated free user the plan page, the offer and the end of unlimited posts", () => {
    const c = billingContext({ billingModel: 'plans', freeGraceEndsAt: OFFER_END, foundingOfferEndsAt: OFFER_END, proTrialEndsAt: new Date('2026-10-30') }, NOW)
    expect(c).toEqual({
      billingUrl: expect.stringMatching(/\/billing\?ref=mcp_account$/),
      foundingOffer: { percentOff: 50, endsAt: OFFER_END.toISOString() },
      unlimitedPostsUntil: OFFER_END.toISOString(),
      postsPerMonthAfter: 10,
      activeOffer: {
        kind: 'founding',
        percentOff: 50,
        endsAt: OFFER_END.toISOString(),
        plan: 'pro',
        planName: 'Pro',
        yearlyPriceUsd: 180,
        firstYearPriceUsd: 90,
        checkoutUrl: expect.stringMatching(/\/pricing\?start=pro&interval=year&ref=mcp_account$/),
      },
    })
  })

  it('tells a monthly payer the renewal, a waiting downgrade and the offer they can still take', () => {
    const c = billingContext(
      {
        billingModel: 'plans', proSubscriptionId: 'sub', proStatus: 'active', proPlan: 'business', proInterval: 'month',
        proCurrentPeriodEnd: RENEWS, proScheduledPlan: 'builder', proScheduledInterval: 'month', foundingOfferEndsAt: OFFER_END,
      },
      NOW
    )
    expect(c).toMatchObject({
      interval: 'month',
      renewsAt: RENEWS.toISOString(),
      scheduledChange: { plan: 'pro', interval: 'month', at: RENEWS.toISOString() },
      foundingOffer: { percentOff: 50 },
    })
    expect(c.unlimitedPostsUntil).toBeUndefined()
  })

  it('offers nothing to a yearly payer, who already had their first year', () => {
    const c = billingContext(
      { billingModel: 'plans', proSubscriptionId: 'sub', proStatus: 'active', proPlan: 'builder', proInterval: 'year', proCurrentPeriodEnd: RENEWS, proCancelAtPeriodEnd: true, foundingOfferEndsAt: OFFER_END },
      NOW
    )
    expect(c.foundingOffer).toBeUndefined()
    expect(c).toMatchObject({ interval: 'year', cancelsAtPeriodEnd: true })
  })

  it('says nothing about buying to a comp', () => {
    const c = billingContext({ billingModel: 'plans', compPlan: 'scale', foundingOfferEndsAt: OFFER_END }, NOW)
    expect(Object.keys(c)).toEqual(['billingUrl'])
  })

  it('drops what has ended', () => {
    const c = billingContext({ billingModel: 'plans', freeGraceEndsAt: OFFER_END, foundingOfferEndsAt: OFFER_END }, Date.parse('2026-12-01T00:00:00Z'))
    expect(Object.keys(c)).toEqual(['billingUrl'])
  })

  describe('the Black Friday offer (23 to 30 November)', () => {
    const IN = Date.parse('2026-11-25T12:00:00Z')

    it('tells a Free user or a trial about it, with its end', () => {
      expect(billingContext({ billingModel: 'plans', proTrialEndsAt: new Date('2026-10-30') }, IN).blackFridayOffer).toEqual({
        percentOff: 50,
        endsAt: OFFER_END.toISOString(),
      })
      expect(billingContext({ billingModel: 'plans', proTrialEndsAt: new Date('2026-11-27') }, IN).blackFridayOffer).toMatchObject({ percentOff: 50 })
    })

    it('says nothing of it to a payer, a founding-offer holder, or outside the window', () => {
      const payer = { billingModel: 'plans', proSubscriptionId: 'sub', proStatus: 'active', proPlan: 'builder', proInterval: 'month' }
      expect(billingContext(payer, IN).blackFridayOffer).toBeUndefined()
      const founding = billingContext({ billingModel: 'plans', foundingOfferEndsAt: OFFER_END, proTrialEndsAt: new Date('2026-10-30') }, IN)
      expect(founding.blackFridayOffer).toBeUndefined()
      expect(founding.foundingOffer).toBeDefined()
      expect(billingContext({ billingModel: 'plans', proTrialEndsAt: new Date('2026-10-30') }, NOW).blackFridayOffer).toBeUndefined()
      expect(billingContext({ billingModel: 'plans', proTrialEndsAt: new Date('2026-10-30') }, Date.parse('2026-12-01T00:00:00Z')).blackFridayOffer).toBeUndefined()
    })
  })
})
