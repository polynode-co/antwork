/**
 * Reconnecting an account you are not paying for costs what adding one costs.
 *
 * Every OAuth callback matched an existing document by `accountId` and, on a
 * hit, updated it and skipped the allowance check entirely. That is right for a
 * live account being reauthed after a token expiry. It is wrong for a document
 * the user disconnected, let a checkout expire on, or never paid for: those are
 * not in the billable set, so putting one back is an addition — and it was
 * free. Disconnect a third account, reconnect it, keep it for nothing.
 *
 * The rule is one predicate: free exactly when `isBillableAccount` says the
 * account is already being paid for, which is the same predicate
 * `countBillableAccounts` applies. One question, one place.
 */

interface Row {
  id: string
  data: Record<string, unknown>
}

let accounts: Row[]
let userDoc: Record<string, unknown> | undefined
/** Makes the account query fail, the way a missing index or an outage does. */
let queriesThrow = false
let writes: Array<{ id: string; fields: Record<string, unknown>; merge: boolean }>
let deleted: string[]

const NOW = { seconds: 1 }

function socialAccountsQuery() {
  const filters: Array<[string, unknown]> = []
  const q = {
    where(field: string, _op: string, value: unknown) {
      filters.push([field, value])
      return q
    },
    async get() {
      if (queriesThrow) throw new Error('firestore unavailable')
      const docs = accounts.filter((row) =>
        filters.every(([field, value]) => row.data[field] === value)
      )
      return { empty: docs.length === 0, size: docs.length, docs: docs.map((r) => ({ id: r.id, data: () => r.data })) }
    },
  }
  return q
}

function docRef(id: string) {
  return {
    id,
    async get() {
      const row = accounts.find((r) => r.id === id)
      return { exists: Boolean(row), data: () => row?.data }
    },
    async set(fields: Record<string, unknown>, options?: { merge?: boolean }) {
      writes.push({ id, fields, merge: Boolean(options?.merge) })
      const row = accounts.find((r) => r.id === id)
      if (row) Object.assign(row.data, fields)
      else accounts.push({ id, data: { ...fields } })
    },
    async update(fields: Record<string, unknown>) {
      writes.push({ id, fields, merge: false })
      const row = accounts.find((r) => r.id === id)
      if (row) Object.assign(row.data, fields)
    },
    async delete() {
      deleted.push(id)
      accounts = accounts.filter((r) => r.id !== id)
    },
  }
}

let mintedIds = 0

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => NOW }, FieldValue: { delete: () => 'DELETE' } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => {
      if (name === 'users') {
        return { doc: () => ({ get: async () => ({ data: () => userDoc }) }) }
      }
      return {
        where: (field: string, op: string, value: unknown) =>
          socialAccountsQuery().where(field, op, value),
        doc: (id?: string) => docRef(id ?? `minted-${++mintedIds}`),
      }
    },
  })),
}))

const getLiveAccountSubscription = jest.fn()
const createAccountCheckoutSession = jest.fn()
const syncAccountQuantity = jest.fn(async () => ({ changed: false, reason: 'already_correct' }))
jest.mock('@/lib/billing/account-subscription', () => ({
  getLiveAccountSubscription: (...a: unknown[]) => getLiveAccountSubscription(...(a as [])),
  createAccountCheckoutSession: (...a: unknown[]) => createAccountCheckoutSession(...(a as [])),
  syncAccountQuantity: (...a: unknown[]) => syncAccountQuantity(...(a as [])),
}))

const captureSocialConnected = jest.fn(async (_ctx: Record<string, unknown>) => {})
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (ctx: Record<string, unknown>) => captureSocialConnected(ctx),
  captureSocialConnectFailed: jest.fn(async () => {}),
}))
jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: jest.fn(async () => {}),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => {}) }))

import { gateReconnect } from '@/lib/socials/provision-over-allowance'
import { isBillableAccount } from '@/lib/socials/account-billing'
import { countBillableAccounts } from '@/lib/quota-helpers'

const PAYLOAD = { accountId: 'acct-3', accountName: 'Antwork', isActive: true, accessToken: 'fresh' }

const gate = (existingAccountId: string) =>
  gateReconnect({
    userId: 'user-1',
    workspaceId: 'ws-1',
    platform: 'linkedin',
    accountFields: PAYLOAD,
    existingAccountId,
  })

/** Two paid accounts, plus the document being reconnected. */
function seed(thirdDoc: Record<string, unknown>) {
  accounts = [
    { id: 'paid-1', data: { ownerId: 'user-1', isActive: true, billingState: 'billable' } },
    { id: 'paid-2', data: { ownerId: 'user-1', isActive: true, billingState: 'billable' } },
    { id: 'target', data: { ownerId: 'user-1', accountId: 'acct-3', ...thirdDoc } },
  ]
}

beforeEach(() => {
  writes = []
  deleted = []
  mintedIds = 0
  queriesThrow = false
  jest.clearAllMocks()
  // Usage-billed, subscribed, no per-account subscription yet.
  userDoc = {
    email: 'iker@example.test',
    plan: 'pro',
    subscriptionStatus: 'active',
    billingModel: 'usage',
  }
  getLiveAccountSubscription.mockResolvedValue(null)
  createAccountCheckoutSession.mockResolvedValue({
    url: 'https://checkout.stripe.test/s',
    sessionId: 'cs_1',
  })
})

describe('isBillableAccount', () => {
  it.each([
    ['migrated and billable', { billingState: 'billable', isActive: true }, true],
    // The point of leg A: a dead token must not vacate a paid slot.
    ['billable with a dead token', { billingState: 'billable', isActive: false }, true],
    ['legacy and active', { isActive: true }, true],
    ['legacy and dormant', { isActive: false }, false],
    ['released', { billingState: 'released', isActive: false }, false],
    ['abandoned', { billingState: 'abandoned', isActive: false }, false],
    ['waiting on payment', { billingState: 'pending_payment', isActive: false }, false],
    // A released document can never be resurrected by the isActive leg.
    ['released but somehow active', { billingState: 'released', isActive: true }, false],
    ['missing', undefined, false],
  ])('%s', (_label, data, expected) => {
    expect(isBillableAccount(data as Record<string, unknown> | undefined)).toBe(expected)
  })

  it('is the predicate the counter applies', async () => {
    // If these ever diverge, a document is an addition to one and a reconnect
    // to the other — which is exactly the bug.
    accounts = [
      { id: 'a', data: { ownerId: 'user-1', billingState: 'billable', isActive: false } },
      { id: 'b', data: { ownerId: 'user-1', isActive: true } },
      { id: 'c', data: { ownerId: 'user-1', billingState: 'released', isActive: false } },
      { id: 'd', data: { ownerId: 'user-1', billingState: 'pending_payment', isActive: false } },
    ]
    const counted = await countBillableAccounts('user-1')
    const predicted = accounts.filter((r) => isBillableAccount(r.data)).length
    expect(counted).toBe(predicted)
    expect(counted).toBe(2)
  })
})

describe('gateReconnect', () => {
  it('lets a paid account reconnect for free', async () => {
    seed({ billingState: 'billable', isActive: true })
    expect(await gate('target')).toBeNull()
    expect(writes).toEqual([])
  })

  it('lets a paid account with a dead token reauth for free', async () => {
    // `isActive` goes false from ~11 token and publisher modules. That is not a
    // disconnection and must not become a bill.
    seed({ billingState: 'billable', isActive: false, tokenHealthStatus: 'needs_reconnection' })
    expect(await gate('target')).toBeNull()
    expect(writes).toEqual([])
  })

  it('charges for a released account coming back past the allowance', async () => {
    seed({ billingState: 'released', isActive: false })

    const res = await gate('target')

    expect(res).not.toBeNull()
    expect(res!.status).toBe(307)
    // Back to the connections page and its PaywallDialog, not on to Stripe.
    expect(res!.headers.get('location')).toContain('paywall=target')

    // Written onto the SAME document — posts and metrics reference the id.
    const write = writes.find((w) => w.id === 'target')
    expect(write).toBeDefined()
    expect(deleted).toEqual([])
    expect(write!.fields.billingState).toBe('pending_payment')
    expect(write!.fields.isActive).toBe(false)
    expect(createAccountCheckoutSession).not.toHaveBeenCalled()
  })

  it('charges for a dormant legacy account coming back past the allowance', async () => {
    seed({ isActive: false })
    const res = await gate('target')
    expect(res!.headers.get('location')).toContain('paywall=target')
  })

  it('charges for an abandoned account coming back past the allowance', async () => {
    seed({ billingState: 'abandoned', isActive: false })
    const res = await gate('target')
    expect(res!.headers.get('location')).toContain('paywall=target')
  })

  it('adds it to an existing subscription instead, when a card is on file', async () => {
    seed({ billingState: 'released', isActive: false })
    getLiveAccountSubscription.mockResolvedValue({ id: 'sub_1', status: 'active' })

    const res = await gate('target')

    expect(res!.headers.get('location')).toContain('success=account_added_to_subscription')
    const write = writes.find((w) => w.id === 'target')
    expect(write!.fields.billingState).toBe('billable')
    expect(write!.fields.isActive).toBe(true)
    expect(createAccountCheckoutSession).not.toHaveBeenCalled()
    expect(syncAccountQuantity).toHaveBeenCalledWith('user-1')
  })

  // 2026-10-23: a paid connect returned before the callback's own emit, so
  // it fired no `social_account_connected` and its attempt was swept as
  // abandoned. Both branches are a connect; neither is a reauth.
  it.each([
    ['added to the subscription', { id: 'sub_1', status: 'active' }],
    ['parked at the paywall', null],
  ])('records the connect when %s', async (_label, live) => {
    seed({ billingState: 'released', isActive: false })
    getLiveAccountSubscription.mockResolvedValue(live)

    await gate('target')

    expect(captureSocialConnected).toHaveBeenCalledTimes(1)
    expect(captureSocialConnected).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', platform: 'linkedin', isReconnect: false, via: 'oauth_callback' })
    )
  })

  it('records nothing when the connect is refused', async () => {
    seed({ billingState: 'released', isActive: false })
    getLiveAccountSubscription.mockRejectedValue(new Error('stripe down'))

    await gate('target')

    expect(captureSocialConnected).not.toHaveBeenCalled()
  })

  it('keeps the date the account was FIRST connected', async () => {
    seed({ billingState: 'released', isActive: false, firstConnectedAt: 'MAY' })
    getLiveAccountSubscription.mockResolvedValue({ id: 'sub_1', status: 'active' })

    await gate('target')

    const write = writes.find((w) => w.id === 'target')
    expect(write!.fields.firstConnectedAt).toBeUndefined()
    expect(write!.merge).toBe(true)
    expect(accounts.find((r) => r.id === 'target')!.data.firstConnectedAt).toBe('MAY')
  })

  it('stamps one on a legacy document that has none', async () => {
    seed({ billingState: 'released', isActive: false })
    getLiveAccountSubscription.mockResolvedValue({ id: 'sub_1', status: 'active' })

    await gate('target')

    expect(writes.find((w) => w.id === 'target')!.fields.firstConnectedAt).toBe(NOW)
  })

  it('is free again once there is room inside the allowance', async () => {
    accounts = [
      { id: 'paid-1', data: { ownerId: 'user-1', isActive: true, billingState: 'billable' } },
      { id: 'target', data: { ownerId: 'user-1', accountId: 'acct-3', billingState: 'released', isActive: false } },
    ]
    expect(await gate('target')).toBeNull()
    expect(writes).toEqual([])
  })

  it('parks it without touching Stripe, so an outage cannot fail the connect', async () => {
    seed({ billingState: 'released', isActive: false })
    createAccountCheckoutSession.mockRejectedValue(new Error('stripe down'))

    const res = await gate('target')

    expect(res!.headers.get('location')).toContain('paywall=target')
    expect(deleted).toEqual([])
    const row = accounts.find((r) => r.id === 'target')!
    expect(row.data.billingState).toBe('pending_payment')
    expect(row.data.isActive).toBe(false)
  })

  it('fails closed when the limit check itself breaks', async () => {
    seed({ billingState: 'released', isActive: false })
    // An unreadable account count is not permission to connect. Letting the
    // reconnect through here is the exact bug, wearing an outage as a disguise.
    queriesThrow = true

    const res = await gate('target')

    expect(res).not.toBeNull()
    expect(res!.headers.get('location')).toContain('error=account_billing_unavailable')
    expect(accounts.find((r) => r.id === 'target')!.data.isActive).toBe(false)
    expect(writes).toEqual([])
  })
})
