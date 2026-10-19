/**
 * Pro subscription (Free/Pro plans): pausing and restoring accounts to match
 * the tier, and mirroring the Stripe subscription onto the user.
 */

process.env.STRIPE_SECRET_KEY ||= 'sk_test_dummy'

interface FakeAccount {
  id: string
  billingState?: string
  isActive?: boolean
  workspaceId: string
  firstConnectedAt: { toMillis: () => number }
}

let userDoc: Record<string, unknown>
let userCreatedAtMs: number
let accounts: FakeAccount[]
let userUpdates: Array<Record<string, unknown>>
let events: string[]

const at = (ms: number) => ({ toMillis: () => ms })

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: () => ({ toMillis: () => Date.now() }), fromMillis: (ms: number) => ({ toMillis: () => ms }) },
  FieldValue: { delete: () => '__delete__' },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'users') {
        return {
          doc: () => ({
            get: async () => ({ data: () => userDoc, createTime: at(userCreatedAtMs) }),
            update: async (fields: Record<string, unknown>) => {
              userUpdates.push(fields)
              userDoc = { ...userDoc, ...fields }
            },
          }),
        }
      }
      if (name === 'workspaces') return { doc: () => ({ update: async () => {} }) }
      return {
        where: () => ({
          get: async () => ({
            docs: accounts.map((account) => ({
              id: account.id,
              data: () => account,
              ref: {
                update: async (fields: Record<string, unknown>) => {
                  Object.assign(account, fields)
                },
              },
            })),
          }),
        }),
      }
    },
  }),
}))
jest.mock('@/lib/billing/billing-model', () => ({ getBillingModel: async () => 'plans' }))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string) => {
    events.push(event)
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))
const stripeCalls: string[] = []
jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    subscriptions: { retrieve: async () => { stripeCalls.push('retrieve'); return { id: 'sub_1', items: { data: [] } } } },
    subscriptionItems: {
      create: async () => { stripeCalls.push('create') },
      update: async () => { stripeCalls.push('update') },
      del: async () => { stripeCalls.push('del') },
    },
  }))
)
jest.mock('@/lib/stripe-retry', () => ({ retryStripeCall: (fn: () => unknown) => fn() }))
jest.mock('@/services/stripe-customer-service', () => ({ StripeCustomerService: {} }))
jest.mock('@/lib/billing/plans-price-ids', () => ({
  getProPriceId: () => 'price_pro_m',
  getExtraAccountPriceId: () => 'price_extra_m',
  plansPriceKind: (id: string) =>
    id === 'price_pro_m'
      ? { item: 'pro', interval: 'month' }
      : id === 'price_extra_m'
        ? { item: 'extra_account', interval: 'month' }
        : null,
}))

import {
  enforcePlanAccountLimit,
  extraAccountQuantity,
  isProPlanSubscription,
  syncProSubscription,
} from '@/lib/billing/pro-subscription'

const DAY = 86_400_000

function seed(n: number, state = 'billable') {
  accounts = Array.from({ length: n }, (_, i) => ({
    id: `a${i}`,
    billingState: state,
    isActive: state === 'billable',
    workspaceId: 'ws1',
    firstConnectedAt: at(1_000 + i),
  }))
}

beforeEach(() => {
  userDoc = {}
  userCreatedAtMs = Date.now() - 30 * DAY
  userUpdates = []
  events = []
  seed(0)
})

describe('enforcePlanAccountLimit', () => {
  it('pauses the newest accounts above Free\'s 3 once the trial is over', async () => {
    seed(5)
    const moved = await enforcePlanAccountLimit('u1')
    expect(moved).toEqual({ paused: 2, restored: 0 })
    expect(accounts.map((a) => a.billingState)).toEqual([
      'billable',
      'billable',
      'billable',
      'paused',
      'paused',
    ])
    expect(events).toContain('plan_accounts_paused')
  })

  it('pauses nothing for a new sign-up still inside the derived trial', async () => {
    userCreatedAtMs = Date.now() - 2 * DAY
    seed(5)
    expect(await enforcePlanAccountLimit('u1')).toEqual({ paused: 0, restored: 0 })
  })

  it('restores paused accounts, oldest first, when there is room', async () => {
    seed(2)
    accounts.push(
      { id: 'p1', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(5_000) },
      { id: 'p2', billingState: 'paused', workspaceId: 'ws1', firstConnectedAt: at(6_000) }
    )
    expect(await enforcePlanAccountLimit('u1')).toEqual({ paused: 0, restored: 1 })
    expect(accounts.find((a) => a.id === 'p1')!.billingState).toBe('billable')
    expect(accounts.find((a) => a.id === 'p2')!.billingState).toBe('paused')
  })
})

describe('extra accounts', () => {
  it('bills only what is above Pro\'s 10', () => {
    expect(extraAccountQuantity(3)).toBe(0)
    expect(extraAccountQuantity(10)).toBe(0)
    expect(extraAccountQuantity(13)).toBe(3)
  })
})

describe('syncProSubscription', () => {
  const subscription = (status: string, id = 'sub_1') =>
    ({
      id,
      status,
      metadata: { flow: 'pro_plan', firebase_uid: 'u1' },
      items: { data: [{ price: { id: 'price_pro_m' }, current_period_end: 1_900_000_000 }] },
    }) as never

  it('recognises its own subscriptions by flow', () => {
    expect(isProPlanSubscription(subscription('active'))).toBe(true)
    expect(isProPlanSubscription({ metadata: { flow: 'account_billing' } } as never)).toBe(false)
  })

  it('mirrors an active subscription and records the conversion', async () => {
    await syncProSubscription(subscription('active'))
    expect(userUpdates[0]).toMatchObject({
      proSubscriptionId: 'sub_1',
      proStatus: 'active',
      proInterval: 'month',
    })
    expect(events).toContain('pro_subscribed')
  })

  it('records the end and pauses accounts when Pro is cancelled', async () => {
    userDoc = { proSubscriptionId: 'sub_1', proStatus: 'active' }
    seed(6)
    await syncProSubscription(subscription('canceled'))
    expect(events).toContain('pro_ended')
    expect(accounts.filter((a) => a.billingState === 'paused')).toHaveLength(3)
  })

  it('adds the extra-account item for a Pro user above 10, without refetching', async () => {
    seed(12)
    stripeCalls.length = 0
    await syncProSubscription(subscription('active'))
    expect(stripeCalls).toEqual(['create'])
  })

  it('ignores a stale event for an older subscription', async () => {
    userDoc = { proSubscriptionId: 'sub_new', proStatus: 'active' }
    await syncProSubscription(subscription('canceled', 'sub_old'))
    expect(userUpdates).toHaveLength(0)
  })
})
