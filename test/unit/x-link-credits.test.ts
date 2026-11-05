/**
 * X link credits are added once per paid checkout, however many times Stripe
 * delivers the webhook, and never for an unpaid one.
 */
const purchases = new Set<string>()
let credits = 0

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
        set: (ref: { id?: string }, data: { xLinkCredits?: { increment: number } }) => {
          writes.push(() => {
            if (ref.id) purchases.add(ref.id)
            if (data.xLinkCredits) credits += data.xLinkCredits.increment
          })
        },
      })
      writes.forEach((w) => w())
      return result
    },
  }),
}))

import type Stripe from 'stripe'
import { creditXLinkCredits, X_LINK_CREDITS_FLOW } from '@/lib/billing/x-link-credits'
import { PLANS } from '@/lib/billing/entitlements'

const session = (over: Partial<Stripe.Checkout.Session> = {}) =>
  ({
    id: 'cs_1',
    payment_status: 'paid',
    amount_total: 250,
    metadata: { firebase_uid: 'u1', flow: X_LINK_CREDITS_FLOW, packs: '2' },
    ...over,
  }) as Stripe.Checkout.Session

beforeEach(() => {
  purchases.clear()
  credits = 0
})

it('adds the packs bought, once per session', async () => {
  expect(await creditXLinkCredits(session())).toBe(2 * PLANS.xLinkCredits.pack)
  expect(await creditXLinkCredits(session())).toBe(0)
  expect(credits).toBe(2 * PLANS.xLinkCredits.pack)
})

it('adds nothing for a payment still pending', async () => {
  expect(await creditXLinkCredits(session({ payment_status: 'unpaid' }))).toBe(0)
  expect(credits).toBe(0)
})

it('ignores any other checkout', async () => {
  expect(await creditXLinkCredits(session({ metadata: { firebase_uid: 'u1', flow: 'pro_plan' } }))).toBe(0)
})
