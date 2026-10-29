/**
 * A picker selection past the allowance must be parked whether it lands on a
 * NEW document or an old one.
 *
 * This is the prd defect, not a hypothetical. On 2026-08-31 a user with two
 * connected accounts and no `accountSubscriptionId` picked a third LinkedIn
 * page whose document already existed from an earlier connection. The limit
 * check counted it as an addition (it compares against accounts that are
 * `isActive: true`, and this one was dormant) and correctly demanded payment.
 * The write loop then took its `existingDocId` branch, which applied
 * `isActive: true` and ignored `pendingPayment` — that flag was only ever
 * spread on the `add()` branch. Checkout opened over an account that was
 * already live; the user closed it and kept the account for free.
 *
 * The invariant: the question "is this an addition?" is asked once. The limit
 * check and the write must not answer it differently.
 */

interface Row {
  id: string
  data: Record<string, unknown>
}

let accounts: Row[]
let writes: Array<{ id: string; fields: Record<string, unknown> }>
let added: Array<Record<string, unknown>>
let deleted: string[]

const SESSION = {
  platform: 'linkedin',
  userId: 'user-1',
  workspaceId: 'ws-1',
  accessToken: 'token',
  accounts: [
    { id: 'org-3', name: 'Antwork', handle: 'antworkio', type: 'organization' as const },
  ],
}

function socialAccountsQuery() {
  const filters: Array<[string, unknown]> = []
  const q = {
    where(field: string, _op: string, value: unknown) {
      filters.push([field, value])
      return q
    },
    async get() {
      const docs = accounts.filter((row) =>
        filters.every(([field, value]) => row.data[field] === value)
      )
      return { empty: docs.length === 0, size: docs.length, docs: docs.map(toDoc) }
    },
  }
  return q
}

function toDoc(row: Row) {
  return { id: row.id, data: () => row.data, ref: docRef(row.id) }
}

function docRef(id: string) {
  return {
    id,
    async get() {
      const row = accounts.find((r) => r.id === id)
      return { exists: Boolean(row), data: () => row?.data }
    },
    async update(fields: Record<string, unknown>) {
      writes.push({ id, fields })
      const row = accounts.find((r) => r.id === id)
      if (row) Object.assign(row.data, fields)
    },
    async delete() {
      deleted.push(id)
      accounts = accounts.filter((r) => r.id !== id)
    },
  }
}

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => 'NOW' }, FieldValue: { delete: () => 'DELETE' } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => {
      if (name === 'oauth_sessions') {
        return {
          doc: () => ({
            get: async () => ({ exists: true, data: () => SESSION }),
            delete: async () => {},
          }),
        }
      }
      if (name === 'workspaces') {
        return { doc: () => ({ update: async () => {} }) }
      }
      return {
        where: (field: string, op: string, value: unknown) =>
          socialAccountsQuery().where(field, op, value),
        doc: (id: string) => docRef(id),
        add: async (fields: Record<string, unknown>) => {
          added.push(fields)
          const id = `new-${added.length}`
          accounts.push({ id, data: { ...fields } })
          return docRef(id)
        },
      }
    },
  })),
}))

jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: jest.fn(async () => ({ userId: 'user-1' })),
}))

jest.mock('@/lib/quota-helpers', () => {
  const actual = jest.requireActual('@/lib/quota-helpers')
  return {
    ...actual,
    checkSocialAccountLimit: jest.fn(async (_userId: string, adding: number) => {
      throw new actual.AccountPaymentRequiredError(2, 2, adding)
    }),
  }
})

jest.mock('@/lib/socials/reauth-target', () => ({
  resolveReauthTargetDoc: jest.fn(async () => null),
}))

jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: jest.fn(async () => {}),
}))

const resolveSelectionBilling = jest.fn(async () => ({
  outcome: 'checkout' as const,
  url: 'https://checkout.stripe.test/session',
  sessionId: 'cs_test_1',
}))
const includedSlotsLeft = jest.fn(async () => 0)
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  resolveSelectionBilling: (...args: unknown[]) => resolveSelectionBilling(...(args as [])),
  includedSlotsLeft: (...args: unknown[]) => includedSlotsLeft(...(args as [])),
}))

import { POST } from '@/app/api/socials/linkedin/select/route'

const post = (selectedAccountIds: string[] = ['org-3']) =>
  POST({
    json: async () => ({ sessionId: 'sess-1', selectedAccountIds }),
    headers: new Headers(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any)

/** Two live accounts, plus the dormant document the user is re-picking. */
function seedWithDormantThird() {
  accounts = [
    {
      id: 'live-1',
      data: {
        workspaceId: 'ws-1',
        ownerId: 'user-1',
        platform: 'linkedin',
        accountId: 'person-1',
        isActive: true,
      },
    },
    {
      id: 'dormant-3',
      data: {
        workspaceId: 'ws-1',
        ownerId: 'user-1',
        platform: 'linkedin',
        accountId: 'org-3',
        isActive: false,
      },
    },
  ]
}

describe('picker selection past the allowance', () => {
  beforeEach(() => {
    writes = []
    added = []
    deleted = []
    jest.clearAllMocks()
    includedSlotsLeft.mockResolvedValue(0)
    SESSION.accounts = [
      { id: 'org-3', name: 'Antwork', handle: 'antworkio', type: 'organization' as const },
    ]
    resolveSelectionBilling.mockResolvedValue({
      outcome: 'checkout',
      url: 'https://checkout.stripe.test/session',
      sessionId: 'cs_test_1',
    })
  })

  it('parks an existing document instead of activating it', async () => {
    seedWithDormantThird()

    const res = await post()

    expect(res.status).toBe(402)
    expect(await res.json()).toEqual(
      expect.objectContaining({ checkoutUrl: 'https://checkout.stripe.test/session' })
    )

    // THE REGRESSION. The update carried `isActive: true` from the platform
    // payload and nothing put it back.
    const update = writes.find((w) => w.id === 'dormant-3')
    expect(update).toBeDefined()
    expect(update!.fields.isActive).toBe(false)
    expect(update!.fields.billingState).toBe('pending_payment')
    expect(added).toHaveLength(0)
  })

  it('hands the parked document to the checkout it opens', async () => {
    seedWithDormantThird()

    await post()

    expect(resolveSelectionBilling).toHaveBeenCalledWith(
      expect.objectContaining({ pendingAccountIds: ['dormant-3'] })
    )
  })

  it('leaves a pre-existing document alone when checkout cannot be created', async () => {
    seedWithDormantThird()
    resolveSelectionBilling.mockResolvedValue({
      outcome: 'failed',
    } as unknown as { outcome: 'checkout'; url: string; sessionId: string })

    const res = await post()

    expect(res.status).toBe(503)
    // Deleting it would orphan every post and metric that references the id.
    // It stays parked; `cron/billing-reconcile` drains it to `abandoned`.
    expect(deleted).toEqual([])
    expect(accounts.find((r) => r.id === 'dormant-3')).toBeDefined()
  })

  it('drops a document this request created when checkout cannot be created', async () => {
    accounts = [
      {
        id: 'live-1',
        data: {
          workspaceId: 'ws-1',
          ownerId: 'user-1',
          platform: 'linkedin',
          accountId: 'person-1',
          isActive: true,
        },
      },
    ]
    resolveSelectionBilling.mockResolvedValue({
      outcome: 'failed',
    } as unknown as { outcome: 'checkout'; url: string; sessionId: string })

    const res = await post()

    expect(res.status).toBe(503)
    expect(added).toHaveLength(1)
    expect(deleted).toEqual(['new-1'])
  })

  it('still reconnects a live account for free', async () => {
    accounts = [
      {
        id: 'live-1',
        data: {
          workspaceId: 'ws-1',
          ownerId: 'user-1',
          platform: 'linkedin',
          accountId: 'person-1',
          isActive: true,
        },
      },
      {
        id: 'live-3',
        data: {
          workspaceId: 'ws-1',
          ownerId: 'user-1',
          platform: 'linkedin',
          accountId: 'org-3',
          isActive: true,
        },
      },
    ]

    const res = await post()

    // Nothing was added, so the limit check never ran and no checkout opened.
    expect(res.status).toBe(200)
    expect(resolveSelectionBilling).not.toHaveBeenCalled()
    const update = writes.find((w) => w.id === 'live-3')
    expect(update!.fields.isActive).toBe(true)
    // Re-stamped, not left alone: an `abandoned` or `released` document
    // reconnected inside the allowance must come back billable.
    expect(update!.fields.billingState).toBe('billable')
  })

  // A batch connect could open a checkout seconds later, even with zero
  // accounts live, because every addition was parked the moment the batch
  // crossed the allowance. The free slots go first now.
  it('fills the free slots first and parks only the overflow', async () => {
    accounts = []
    SESSION.accounts = [
      { id: 'person-1', name: 'Iker', handle: 'iker', type: 'personal' as unknown as 'organization' },
      { id: 'org-3', name: 'Antwork', handle: 'antworkio', type: 'organization' as const },
    ]
    includedSlotsLeft.mockResolvedValue(1)
    resolveSelectionBilling.mockResolvedValue({ outcome: 'paywall' } as unknown as {
      outcome: 'checkout'
      url: string
      sessionId: string
    })

    const res = await post(['person-1', 'org-3'])

    expect(added).toHaveLength(2)
    expect(added[0].billingState).toBe('billable')
    expect(added[1].billingState).toBe('pending_payment')
    expect(added[1].isActive).toBe(false)
    expect(resolveSelectionBilling).toHaveBeenCalledWith(
      expect.objectContaining({ pendingAccountIds: ['new-2'], deferCheckout: true })
    )
    // To the paywall dialog, not to Stripe.
    expect(res.status).toBe(402)
    expect(await res.json()).toEqual(
      expect.objectContaining({
        paywallUrl: '/workspace/ws-1/connections?paywall=new-2&platform=linkedin',
      })
    )
  })

  it('opens no checkout when the free slots cover the whole selection', async () => {
    accounts = []
    includedSlotsLeft.mockResolvedValue(2)

    const res = await post()

    expect(res.status).toBe(200)
    expect(added[0].billingState).toBe('billable')
    expect(resolveSelectionBilling).not.toHaveBeenCalled()
  })
})
