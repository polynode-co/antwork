/**
 * X credits (#2877): sold at cost, Stripe's fee on top, never under $5 a
 * checkout. Added once per paid checkout, however many times Stripe delivers
 * the webhook, never for an unpaid one, and a checkout started before the
 * at-cost packs still adds what it paid for.
 */
const purchases = new Set<string>()
let credits = 0
let postCredits = 0

jest.mock('firebase-admin/firestore', () => ({ FieldValue: { increment: (n: number) => ({ increment: n }) } }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn() }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        collection: () => ({ doc: (id: string) => ({ id }) }),
      }),
    }),
    runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>) => {
      const writes: Array<() => void> = []
      const result = await fn({
        get: async (ref: { id: string }) => ({ exists: purchases.has(ref.id) }),
        set: (ref: { id?: string }, data: { xLinkCredits?: { increment: number }; xPostCredits?: { increment: number } }) => {
          writes.push(() => {
            if (ref.id) purchases.add(ref.id)
            if (data.xLinkCredits) credits += data.xLinkCredits.increment
            if (data.xPostCredits) postCredits += data.xPostCredits.increment
          })
        },
      })
      writes.forEach((w) => w())
      return result
    },
  }),
}))

import type Stripe from 'stripe'
import { atCostUsd, creditXCredits, X_CREDITS_FLOW, xCreditPack } from '@/lib/billing/x-credits'
import { PLANS } from '@/lib/billing/entitlements'

const session = (over: Partial<Stripe.Checkout.Session> = {}) =>
  ({
    id: 'cs_1',
    payment_status: 'paid',
    amount_total: 300,
    metadata: { firebase_uid: 'u1', flow: X_CREDITS_FLOW, kind: 'link', packs: '2', credits: String(2 * PLANS.xCredits.link.pack) },
    ...over,
  }) as Stripe.Checkout.Session

beforeEach(() => {
  purchases.clear()
  credits = 0
  postCredits = 0
})

it('adds the packs bought, once per session', async () => {
  expect(await creditXCredits(session())).toBe(2 * PLANS.xCredits.link.pack)
  expect(await creditXCredits(session())).toBe(0)
  expect(credits).toBe(2 * PLANS.xCredits.link.pack)
})

it('adds X post credits to their own balance', async () => {
  const s = session({ id: 'cs_post', metadata: { firebase_uid: 'u1', flow: X_CREDITS_FLOW, kind: 'post', packs: '1', credits: '250' } })
  expect(await creditXCredits(s)).toBe(250)
  expect(postCredits).toBe(250)
  expect(credits).toBe(0)
})

it('a checkout started before the at-cost packs adds 10 link credits a pack, what it paid for', async () => {
  const old = session({ id: 'cs_old', metadata: { firebase_uid: 'u1', flow: X_CREDITS_FLOW, packs: '2' } })
  expect(await creditXCredits(old)).toBe(20)
  expect(credits).toBe(20)
})

it('adds nothing for a payment still pending', async () => {
  expect(await creditXCredits(session({ payment_status: 'unpaid' }))).toBe(0)
  expect(credits).toBe(0)
})

it('ignores any other checkout', async () => {
  expect(await creditXCredits(session({ metadata: { firebase_uid: 'u1', flow: 'pro_plan' } }))).toBe(0)
})

describe('the at-cost packs (Iker, 2026-11-13)', () => {
  it('are priced at what X charges plus the Stripe fee, rounded up to the cent', () => {
    expect(atCostUsd('post', 250)).toBe(5.59)
    expect(atCostUsd('link', 22)).toBe(5.07)
    for (const kind of ['post', 'link'] as const) {
      const pack = xCreditPack(kind)
      expect(pack.usd).toBe(atCostUsd(kind, pack.credits))
    }
  })

  it('each cost at least the $5 checkout minimum, the link pack the smallest that does', () => {
    expect(PLANS.xCredits.minCheckoutUsd).toBe(5)
    expect(xCreditPack('post').usd).toBeGreaterThanOrEqual(5)
    expect(xCreditPack('link').usd).toBeGreaterThanOrEqual(5)
    expect(atCostUsd('link', xCreditPack('link').credits - 1)).toBeLessThan(5)
  })

  it('never sell below cost after the fee', () => {
    const { rate, fixedUsd } = PLANS.xCredits.stripeFee
    for (const kind of ['post', 'link'] as const) {
      const pack = xCreditPack(kind)
      expect(pack.usd * (1 - rate) - fixedUsd).toBeGreaterThanOrEqual(pack.credits * pack.costUsd - 1e-9)
    }
  })
})
