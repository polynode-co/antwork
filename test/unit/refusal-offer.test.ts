/**
 * A plan-limit refusal carries the yearly offer the reader can take now
 * (founding, Black Friday, launch) as one sentence and an `offer` object with
 * a yearly checkout link; payers, comps and readers outside every window get
 * the refusal unchanged.
 */
import { billingContext } from '@/lib/billing/billing-context'
import { buildOfferFacts, offerLine } from '@/lib/billing/offer-facts'
import { addOffer } from '@/lib/billing/refusal-offer'

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }))

const OFFER_END = new Date('2026-11-30T23:59:59Z')
const BEFORE_BF = Date.parse('2026-11-19T12:00:00Z')
const IN_BF = Date.parse('2026-11-25T12:00:00Z')
const AFTER = Date.parse('2026-12-02T12:00:00Z')

const refusal = {
  error: 'post_quota_exceeded',
  userMessage: "You've used the 10 posts a month. Upgrade here: https://antwork.io/pricing?start=pro&interval=month&ref=mcp_posts.",
  upgradeUrl: 'https://antwork.io/pricing?start=pro&interval=month&ref=mcp_posts',
}

describe('active yearly offer for an AI', () => {
  it('gives a founding holder their offer now, priced from plans.json, with a yearly checkout link', () => {
    const offer = billingContext({ billingModel: 'plans', foundingOfferEndsAt: OFFER_END }, BEFORE_BF).activeOffer!
    expect(offer).toMatchObject({ kind: 'founding', percentOff: 50, plan: 'pro', yearlyPriceUsd: 180, firstYearPriceUsd: 90 })
    expect(offer.checkoutUrl).toMatch(/^https?:\/\/[^/]+\/pricing\?start=pro&interval=year&ref=mcp_account$/)
    const out = addOffer(refusal, buildOfferFacts(offer, 'builder', 'mcp_limit'))
    expect(out.userMessage).toContain('Your founding offer: Pro is $90 for your first year (instead of $180) if you start it by November 30')
    expect(out).toHaveProperty('offer.kind', 'founding')
  })

  it('gives a Free user Black Friday only inside its window', () => {
    const free = { billingModel: 'plans' }
    expect(billingContext(free, BEFORE_BF).activeOffer).toBeUndefined()
    const offer = billingContext(free, IN_BF).activeOffer!
    expect(offer.kind).toBe('black_friday')
    expect(offerLine(offer)).toMatch(/^Black Friday: Pro is \$90 for your first year/)
    expect(billingContext(free, AFTER).activeOffer).toBeUndefined()
  })

  it('gives payers and comps nothing', () => {
    const payer = { billingModel: 'plans', proSubscriptionId: 's', proStatus: 'active', proPlan: 'builder', proInterval: 'year' }
    expect(billingContext(payer, IN_BF).activeOffer).toBeUndefined()
    expect(billingContext({ billingModel: 'plans', compPlan: 'scale', foundingOfferEndsAt: OFFER_END }, IN_BF).activeOffer).toBeUndefined()
  })

  it('prices the offer for the plan the refusal recommends', () => {
    const offer = buildOfferFacts({ kind: 'black_friday', percentOff: 50, endsAt: OFFER_END.toISOString() }, 'business', 'mcp_limit')
    expect(offer).toMatchObject({ plan: 'business', yearlyPriceUsd: 276, firstYearPriceUsd: 138 })
    expect(offer.checkoutUrl).toMatch(/start=business&interval=year&ref=mcp_limit$/)
  })

  it('leaves a refusal alone without an offer, for X credits, or when the message has no upgrade link', () => {
    const offer = buildOfferFacts({ kind: 'founding', percentOff: 50, endsAt: OFFER_END.toISOString() })
    expect(addOffer(refusal, null)).toBe(refusal)
    const credits = { ...refusal, error: 'x_link_credits_needed' }
    expect(addOffer(credits, offer)).toBe(credits)
    const topPlan = { error: 'storage_limit_reached', userMessage: 'Agency is the largest plan.', upgradeUrl: 'https://antwork.io/billing' }
    expect(addOffer(topPlan, offer)).toBe(topPlan)
  })
})
