/**
 * `getWorkspaceQuota` feeds MCP `list_workspaces` and `GET /api/v1/usage`. It
 * reported Free as unlimited while `createWorkspaceForUser` refused a second
 * workspace; the limit now comes from `ownerTeamLimits`, the one the create
 * enforces.
 */

let userDoc: Record<string, unknown> | undefined
let ownedActive = 0

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: jest.fn() } }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'users') {
        return {
          doc: () => ({
            get: async () => ({
              data: () => userDoc,
              createTime: { toMillis: () => Date.now() - 30 * 86_400_000 },
            }),
          }),
        }
      }
      const query = {
        where: () => query,
        limit: (n: number) => ({ get: async () => ({ size: Math.min(ownedActive, n) }) }),
      }
      return query
    },
  }),
}))

import { getWorkspaceQuota } from '@/lib/quota-helpers'

beforeEach(() => {
  ownedActive = 1
})

it('gives Free on the plans one workspace, counting the owned active ones', async () => {
  userDoc = { billingModel: 'plans' }
  const quota = await getWorkspaceQuota('u1')
  expect(quota.limit).toBe(1)
  expect(quota.used).toBe(1)
  expect(quota.remaining).toBe(0)
})

it('leaves a paying plans user unlimited', async () => {
  userDoc = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }
  const quota = await getWorkspaceQuota('u1')
  expect(quota.limit).toBeNull()
  expect(quota.remaining).toBeNull()
})

it('leaves the per-account model unlimited', async () => {
  userDoc = { billingModel: 'usage' }
  expect((await getWorkspaceQuota('u1')).limit).toBeNull()
})
