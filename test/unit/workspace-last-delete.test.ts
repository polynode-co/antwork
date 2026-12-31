/**
 * An account must always keep one workspace.
 *
 * Deleting the last one reported success and then looked like a no-op: `/home`
 * sees an empty workspace list, sends the user to `/workspace/new`, and that
 * page provisions a fresh empty workspace named "My brand". Meanwhile the real
 * workspace, with every post, connected account and media item behind it, had
 * been soft-deleted with a 30-day purge. So the destructive half happened and
 * the visible half undid itself.
 *
 * The modal disables the button, but the route is the boundary that actually
 * holds — a stale client, two tabs racing, or a direct call all arrive here.
 * The count must be of ACTIVE workspaces: a soft-deleted one still exists as a
 * document, so counting documents would keep the last real workspace
 * deletable forever.
 */

import { DELETE } from '@/app/api/workspace/[workspaceId]/route'
import { LAST_WORKSPACE } from '@/lib/workspace-errors'

const OWNER = 'uid-owner'
const WORKSPACE_ID = 'ws-1'

/** Active workspaces the owner holds, including the one under deletion. */
let activeOwnedCount = 1
const update = jest.fn(async () => undefined)

const workspaceDoc = {
  exists: true,
  data: () => ({ ownerId: OWNER, isActive: true }),
}

/**
 * A query builder that records its `where` clauses so the assertions can prove
 * the count was scoped to active workspaces rather than every document.
 */
const recordedWheres: Array<Array<[string, string, unknown]>> = []
const makeQuery = (clauses: Array<[string, string, unknown]>, result: unknown) => {
  const q: Record<string, unknown> = {}
  q.where = (field: string, op: string, value: unknown) =>
    makeQuery([...clauses, [field, op, value]], result)
  q.limit = () => q
  q.get = async () => {
    recordedWheres.push(clauses)
    return result
  }
  return q
}

const collection = jest.fn((name: string) => {
  if (name === 'workspaces') {
    return {
      doc: () => ({ get: async () => workspaceDoc, update }),
      where: (field: string, op: string, value: unknown) =>
        makeQuery([[field, op, value]], {
          size: activeOwnedCount,
          docs: [],
        }),
    }
  }
  if (name === 'posts' || name === 'social_accounts') {
    return {
      where: (field: string, op: string, value: unknown) =>
        makeQuery([[field, op, value]], { docs: [] }),
    }
  }
  // users — best-effort pointer cleanup after a successful delete
  return {
    doc: () => ({ get: async () => ({ data: () => ({}) }), update: jest.fn() }),
  }
})

jest.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: (name: string) => collection(name),
    batch: () => ({
      update: (ref: { update: (fields: unknown) => unknown }, fields: unknown) => ref.update(fields),
      commit: async () => undefined,
    }),
  },
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuth: jest.fn(async () => ({ userId: 'uid-owner' })),
  verifyAuthOrRespond: jest.fn(async () => ({ userId: 'uid-owner' })),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { cancelScheduledPost: jest.fn(async () => undefined) },
}))
const enforcePlanAccountLimit = jest.fn(async (_userId: string) => ({ paused: 0, restored: 1 }))
const syncAccountQuantity = jest.fn(async (_userId: string) => ({ changed: false }))
jest.mock('@/lib/billing/pro-subscription', () => ({
  enforcePlanAccountLimit: (userId: string) => enforcePlanAccountLimit(userId),
}))
jest.mock('@/lib/billing/account-subscription', () => ({
  syncAccountQuantity: (userId: string) => syncAccountQuantity(userId),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

const del = () =>
  DELETE({} as never, { params: Promise.resolve({ workspaceId: WORKSPACE_ID }) })

describe('DELETE /api/workspace/[workspaceId] — the last workspace', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    recordedWheres.length = 0
    activeOwnedCount = 1
  })

  it('refuses when it is the only active workspace, and writes nothing', async () => {
    const res = await del()
    const body = await res.json()

    expect(res.status).toBe(409)
    expect(body.code).toBe(LAST_WORKSPACE)
    // The refusal is only worth anything if the soft delete did not happen.
    expect(update).not.toHaveBeenCalled()
    expect(enforcePlanAccountLimit).not.toHaveBeenCalled()
  })

  it('counts active workspaces, not every document the owner ever made', async () => {
    await del()

    // A soft-deleted workspace keeps its document. Counting documents would
    // mean an account that deleted two workspaces could delete its last one.
    const ownerQuery = recordedWheres.find((clauses) =>
      clauses.some(([field]) => field === 'ownerId')
    )
    expect(ownerQuery).toEqual(
      expect.arrayContaining([
        ['ownerId', '==', OWNER],
        ['isActive', '==', true],
      ])
    )
  })

  it('allows the delete once a second workspace exists', async () => {
    activeOwnedCount = 2

    const res = await del()

    expect(res.status).toBe(200)
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ isActive: false })
    )
    // Its accounts stop counting (#3583), so the freed room is given back at
    // once: a paused account elsewhere returns, the quantity drops.
    expect(enforcePlanAccountLimit).toHaveBeenCalledWith(OWNER)
    expect(syncAccountQuantity).toHaveBeenCalledWith(OWNER)
  })

  it('still answers 200 when giving the room back fails', async () => {
    activeOwnedCount = 2
    enforcePlanAccountLimit.mockRejectedValueOnce(new Error('stripe down'))
    syncAccountQuantity.mockRejectedValueOnce(new Error('stripe down'))

    const res = await del()

    expect(res.status).toBe(200)
  })
})
