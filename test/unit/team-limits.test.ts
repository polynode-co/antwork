/**
 * Free under the plans model: one workspace, no teammates. Every other model
 * and tier is unlimited, and a failed read lets the action through.
 */

let userDoc: Record<string, unknown> | undefined
let createdAtMs: number
let readFails = false
let owned: Array<Record<string, unknown>> = []
let workspaces: Record<string, Record<string, unknown>> = {}
const reported: string[] = []

jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: async (_e: unknown, scope: string) => {
    reported.push(scope)
  },
}))
jest.mock('@/lib/signup-gate', () => ({
  checkNewSignup: async () => ({ held: false }),
  SignupHeldError: class extends Error {},
}))
jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => '<now>' } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'users') {
        return {
          doc: () => ({
            get: async () => {
              if (readFails) throw new Error('read failed')
              return { data: () => userDoc, createTime: { toMillis: () => createdAtMs } }
            },
          }),
        }
      }
      return {
        where: (field: string, _op: string, value: unknown) => ({
          get: async () => ({
            docs: (field === 'ownerId' ? owned : Object.entries(workspaces).filter(([, w]) => (w.members as string[]).includes(value as string)).map(([id, w]) => ({ id, ...w }))).map((w: Record<string, unknown>) => ({
              id: String(w.id ?? 'ws'),
              get: (f: string) => w[f],
            })),
          }),
        }),
        add: async () => ({ id: 'new-ws' }),
      }
    },
  }),
}))

import { ownerTeamLimits, isWorkspaceLimitError } from '@/lib/billing/team-limits'
import { createWorkspaceForUser } from '@/lib/workspace-provisioning'

const DAY = 86_400_000

beforeEach(() => {
  userDoc = { billingModel: 'plans' }
  createdAtMs = Date.now() - 30 * DAY
  readFails = false
  owned = []
  workspaces = {}
  reported.length = 0
})

describe('ownerTeamLimits', () => {
  it('holds Free on the plans model to one workspace and no teammates', async () => {
    expect(await ownerTeamLimits('u1')).toEqual({ workspaceLimit: 1, teammates: false })
  })

  it('opens both on the trial and on a paid plan', async () => {
    userDoc = { billingModel: 'plans', proTrialEndsAt: new Date(Date.now() + DAY) }
    expect(await ownerTeamLimits('u1')).toEqual({ workspaceLimit: null, teammates: true })
    userDoc = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }
    expect(await ownerTeamLimits('u1')).toEqual({ workspaceLimit: null, teammates: true })
  })

  it('leaves users outside the plans model as they were', async () => {
    userDoc = { billingModel: 'usage' }
    expect(await ownerTeamLimits('u1')).toEqual({ workspaceLimit: null, teammates: true })
  })

  it('fails open, and says so', async () => {
    readFails = true
    expect(await ownerTeamLimits('u1')).toEqual({ workspaceLimit: null, teammates: true })
    expect(reported).toEqual(['billing.team_limits'])
  })
})

describe('createWorkspaceForUser and the workspace limit', () => {
  it('lets a Free user create their first workspace', async () => {
    expect((await createWorkspaceForUser({ userId: 'u1', name: 'Mine' })).workspaceId).toBe('new-ws')
  })

  it('refuses a second one on Free, with a code the routes recognise', async () => {
    owned = [{ id: 'w1', isActive: true }]
    const error = await createWorkspaceForUser({ userId: 'u1', name: 'Second' }).catch((e) => e)
    expect(isWorkspaceLimitError(error)).toBe(true)
    expect(error.limit).toBe(1)
  })

  it('does not count deleted or inactive workspaces', async () => {
    owned = [{ id: 'w1', isActive: false }, { id: 'w2', isActive: true, deletedAt: '<then>' }]
    expect((await createWorkspaceForUser({ userId: 'u1', name: 'Fresh' })).workspaceId).toBe('new-ws')
  })

  it('never refuses the provision path that adopts an existing workspace', async () => {
    owned = [{ id: 'w1', isActive: true }]
    workspaces = { w1: { members: ['u1'], isActive: true, name: 'Mine' } }
    const result = await createWorkspaceForUser({ userId: 'u1', provision: true })
    expect(result).toMatchObject({ workspaceId: 'w1', adopted: true })
  })

  it('lets a paying user create as many as they like', async () => {
    userDoc = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }
    owned = [{ id: 'w1', isActive: true }, { id: 'w2', isActive: true }]
    expect((await createWorkspaceForUser({ userId: 'u1', name: 'Third' })).workspaceId).toBe('new-ws')
  })
})
