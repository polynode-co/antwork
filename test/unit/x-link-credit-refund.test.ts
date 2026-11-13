/**
 * A prepaid X link credit spent on a post that never went out comes back when
 * the post is deleted: X billed nothing for it.
 */
import { deletePostWithCascade } from '@/lib/posts/delete-post'

const txDeletes: unknown[] = []
const txUpdates: Array<{ ref: unknown; data: Record<string, unknown> }> = []
let stored: Record<string, unknown>

const postRef = {
  id: 'p1',
  get: async () => ({ exists: true, id: 'p1', data: () => stored }),
  update: jest.fn().mockResolvedValue(undefined),
  delete: jest.fn().mockResolvedValue(undefined),
}
const userRef = { id: 'owner-1' }

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: () => 'ts' },
  FieldValue: { delete: () => 'del', increment: (n: number) => ({ increment: n }) },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) =>
      name === 'posts'
        ? { doc: () => postRef }
        : name === 'users'
        ? { doc: () => userRef }
        : { where: () => ({ limit: () => ({ get: async () => ({ empty: true, size: 0, docs: [] }) }) }) },
    batch: () => ({ delete: jest.fn(), commit: jest.fn() }),
    runTransaction: async (fn: (tx: unknown) => Promise<void>) =>
      fn({
        delete: (ref: unknown) => txDeletes.push(ref),
        update: (ref: unknown, data: Record<string, unknown>) => txUpdates.push({ ref, data }),
      }),
  }),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { cancelScheduledPost: jest.fn(), schedulePostDeletion: jest.fn() },
}))

beforeEach(() => {
  txDeletes.length = 0
  txUpdates.length = 0
  postRef.delete.mockClear()
})

it('refunds the credit with the delete of an unpublished credit-paid post', async () => {
  stored = { status: 'scheduled', platform: 'x', ownerId: 'owner-1', workspaceId: 'w1', xLink: true, xLinkCredit: true }
  await deletePostWithCascade('p1')
  expect(txDeletes).toEqual([postRef])
  expect(txUpdates).toEqual([{ ref: userRef, data: { xLinkCredits: { increment: 1 } } }])
  expect(postRef.delete).not.toHaveBeenCalled()
})

it('refunds nothing for a post that paid no credit', async () => {
  stored = { status: 'scheduled', platform: 'x', ownerId: 'owner-1', workspaceId: 'w1', xLink: true }
  await deletePostWithCascade('p1')
  expect(txUpdates).toEqual([])
  expect(postRef.delete).toHaveBeenCalled()
})

it('refunds X post credits too, both kinds at once (#2877)', async () => {
  stored = { status: 'scheduled', platform: 'x', ownerId: 'owner-1', workspaceId: 'w1', xLink: true, xLinkCredit: true, xPostCredits: 2 }
  await deletePostWithCascade('p1')
  expect(txUpdates).toEqual([{ ref: userRef, data: { xLinkCredits: { increment: 1 }, xPostCredits: { increment: 2 } } }])
})

it('refunds nothing once the post went out: X billed it', async () => {
  stored = { status: 'published', platform: 'x', ownerId: 'owner-1', workspaceId: 'w1', xPostCredits: 1 }
  await deletePostWithCascade('p1', { preserveAnalytics: false })
  expect(txUpdates).toEqual([])
})
