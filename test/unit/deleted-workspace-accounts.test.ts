/**
 * Deleting a workspace frees its accounts' slots (#3583).
 *
 * The delete is soft (`isActive: false` on the workspace) and leaves the
 * `social_accounts` documents alone, while every owner-wide account read
 * queried by `ownerId` only. So an owner who deleted a workspace still had its
 * accounts counted against the plan's limit, offered in "Choose active
 * accounts", and could not disconnect them. Filtered on read, so a workspace
 * deleted before the fix frees its slots too, without touching account data.
 */

type Doc = Record<string, unknown>

const OWNER = 'uid-owner'
let collections: Record<string, Record<string, Doc>>

// Function declarations, because some modules ask for the db while they load,
// before any `const` here exists.
function snapshot(name: string, entries: Array<[string, Doc]>) {
  const docs = entries.map(([id, data]) => ({
    id,
    data: () => data,
    get: (field: string) => data[field],
    ref: { update: async (fields: Doc) => void Object.assign(collections[name][id], fields) },
  }))
  return { docs, size: docs.length, empty: docs.length === 0 }
}

function query(name: string, clauses: Array<[string, unknown]>): Record<string, unknown> {
  return {
    where: (field: string, _op: string, value: unknown) => query(name, [...clauses, [field, value]]),
    limit: () => query(name, clauses),
    get: async () =>
      snapshot(
        name,
        Object.entries(collections[name] ?? {}).filter(([, data]) =>
          clauses.every(([field, value]) => data[field] === value)
        )
      ),
  }
}

function fakeDb() {
  return {
    collection: (name: string) => ({
      ...query(name, []),
      doc: (id: string) => ({
        get: async () => ({ exists: id in (collections[name] ?? {}), id, data: () => collections[name]?.[id] }),
        update: async (fields: Doc) => void Object.assign(collections[name][id], fields),
      }),
    }),
  }
}

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => fakeDb() }))

import { countBillableAccounts, countPausedAccounts } from '@/lib/quota-helpers'
import { accountsByAge } from '@/lib/billing/pro-subscription'

beforeEach(() => {
  collections = {
    workspaces: {
      kept: { ownerId: OWNER, isActive: true },
      // Deleted before the fix: nothing on its accounts says so.
      gone: { ownerId: OWNER, isActive: false, deletedAt: 1 },
    },
    social_accounts: {
      'kept-li': { ownerId: OWNER, workspaceId: 'kept', billingState: 'billable', isActive: true },
      'kept-ig': { ownerId: OWNER, workspaceId: 'kept', billingState: 'paused', isActive: false },
      'gone-ig': { ownerId: OWNER, workspaceId: 'gone', billingState: 'billable', isActive: true },
      'gone-legacy': { ownerId: OWNER, workspaceId: 'gone', isActive: true },
      'gone-paused': { ownerId: OWNER, workspaceId: 'gone', billingState: 'paused', isActive: false },
      'no-workspace': { ownerId: OWNER, billingState: 'billable', isActive: true },
    },
  }
})

describe('accounts in a deleted workspace', () => {
  it('hold no slot under the account limit', async () => {
    expect(await countBillableAccounts(OWNER)).toBe(2)
  })

  it('are not counted as paused', async () => {
    expect(await countPausedAccounts(OWNER)).toBe(1)
  })

  it('are not offered in "Choose active accounts" nor kept or restored by the plan', async () => {
    const { live, paused } = await accountsByAge(OWNER)
    expect(live.map((d) => d.id).sort()).toEqual(['kept-li', 'no-workspace'])
    expect(paused.map((d) => d.id)).toEqual(['kept-ig'])
  })

  it('count again if their workspace is active', async () => {
    collections.workspaces.gone.isActive = true
    expect(await countBillableAccounts(OWNER)).toBe(4)
  })
})
