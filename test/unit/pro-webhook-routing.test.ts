/**
 * Free/Pro plan subscriptions never reach the legacy plan handlers, which
 * would rewrite `plan` (and have cancelled "duplicate" subscriptions before).
 */

const synced: string[] = []

jest.mock('@/lib/billing/pro-subscription', () => ({
  PRO_PLAN_FLOW: 'pro_plan',
  isProPlanSubscription: (s: { metadata?: { flow?: string } }) => s.metadata?.flow === 'pro_plan',
  syncProSubscription: async (s: { id: string }) => {
    synced.push(s.id)
  },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      throw new Error('legacy handler reached Firestore')
    },
  }),
}))

import { processWebhookEvent } from '@/lib/webhook-processing'

const event = (type: string, object: Record<string, unknown>) =>
  ({ id: 'evt_1', type, created: 1_700_000_000, data: { object } }) as never

beforeEach(() => {
  synced.length = 0
})

it.each(['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'])(
  'sends %s for a Pro subscription to the Pro handler only',
  async (type) => {
    await processWebhookEvent(event(type, { id: 'sub_pro', metadata: { flow: 'pro_plan' } }), {} as never)
    expect(synced).toEqual(['sub_pro'])
  }
)

it('lets a Pro checkout completion through without touching the legacy path', async () => {
  await expect(
    processWebhookEvent(
      event('checkout.session.completed', { id: 'cs_1', metadata: { flow: 'pro_plan', firebase_uid: 'u1' } }),
      {} as never
    )
  ).resolves.toBeUndefined()
  expect(synced).toEqual([])
})
