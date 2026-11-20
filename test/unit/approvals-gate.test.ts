/**
 * The approvals gate (Agency): `commitPost` holds a send in a workspace that
 * requires approval, an approved post passes (its retries too), and no caller
 * can write `pending_approval` (or any engine status) through `updatePost`.
 *
 * Runs the real `commitPost`, `schedulePostById`, `requeueFailedPost` and
 * `updatePost` over an in-memory Firestore, so the gate is exercised through
 * every door a send takes rather than as a lone function.
 */

type Doc = Record<string, unknown>

const DELETE = { __delete: true }
let db: Record<string, Record<string, Doc>>
let nextId = 0

function apply(target: Doc, fields: Doc) {
  for (const [key, value] of Object.entries(fields)) {
    if (key.includes('.')) {
      const [head, ...rest] = key.split('.')
      const inner = { ...((target[head] as Doc | undefined) ?? {}) }
      apply(inner, { [rest.join('.')]: value })
      target[head] = inner
    } else if (value === DELETE) {
      delete target[key]
    } else {
      target[key] = value
    }
  }
}

const docRef = (collection: string, id: string) => ({
  id,
  get: async () => ({ id, exists: id in (db[collection] ?? {}), data: () => db[collection]?.[id] }),
  set: async (fields: Doc) => {
    db[collection] ??= {}
    db[collection][id] = { ...(db[collection][id] ?? {}) }
    apply(db[collection][id], fields)
  },
  update: async (fields: Doc) => {
    if (!db[collection]?.[id]) throw new Error(`no ${collection}/${id}`)
    apply(db[collection][id], fields)
  },
})

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id?: string) => docRef(name, id ?? `new-${++nextId}`),
    }),
  }),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => DELETE },
  Timestamp: { now: () => new Date(), fromDate: (d: Date) => d },
}))
jest.mock('@/lib/quota-helpers', () => ({
  getPostQuotaSnapshot: jest.fn(async () => ({ plan: 'pro', used: 0, limit: null, cycle: {} })),
  recordQuotaOutcome: jest.fn(),
}))
jest.mock('@/lib/posts/posting-guards', () => ({
  assertPostingAllowed: jest.fn(async () => ({})),
  assertNotDuplicate: jest.fn(async () => undefined),
  isPostingGuardRefusal: () => false,
}))
jest.mock('@/lib/posts/daily-cap', () => ({
  assertDailyCapRoom: jest.fn(async () => undefined),
  isDailyCapRefusal: () => false,
}))
jest.mock('@/lib/billing/agency-features', () => ({ hasFeature: jest.fn() }))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: {
    schedulePost: jest.fn(async () => 'tasks/new'),
    cancelScheduledPost: jest.fn(async () => true),
  },
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async () => true),
  workspaceBillingOwner: jest.fn(async () => 'owner-1'),
}))
jest.mock('@/lib/posts/pinterest-board-gate', () => ({ pinterestBoardBlocker: jest.fn(async () => null) }))

import { commitPost } from '@/lib/posts/commit-post'
import { requeueFailedPost } from '@/lib/posts/retry-post'
import { updatePost } from '@/lib/posts/update-post'
import { checkRequireApproval } from '@/lib/workspaces/approval-setting'
import { hasFeature } from '@/lib/billing/agency-features'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { captureServer } from '@/lib/server-analytics'
import type { DocumentSnapshot } from 'firebase-admin/firestore'

const mint = CloudTasksService.schedulePost as jest.Mock
const cancel = CloudTasksService.cancelScheduledPost as jest.Mock
const feature = hasFeature as jest.Mock
const capture = captureServer as jest.Mock

const HOUR = 60 * 60 * 1000
const later = () => new Date(Date.now() + 5 * HOUR)

function seed({ requireApproval = true, agency = true } = {}) {
  db = {
    workspaces: { 'ws-1': { ownerId: 'owner-1', members: ['owner-1', 'editor-1'], settings: { requireApproval } } },
    posts: {},
  }
  feature.mockResolvedValue(agency)
}

const commit = (over: Partial<Parameters<typeof commitPost>[0]> = {}) =>
  commitPost({
    ownerId: 'owner-1',
    workspaceId: 'ws-1',
    toStatus: 'scheduled',
    deliverAt: later(),
    surface: 'internal_schedule',
    ...over,
  })

beforeEach(() => {
  jest.clearAllMocks()
  nextId = 0
})

describe('commitPost: the approvals gate', () => {
  it('holds a send: pending_approval, the intent, no task, the event', async () => {
    seed()
    const at = later()
    const result = await commit({ deliverAt: at, actorId: 'editor-1', fields: { platform: 'linkedin', accountId: 'acc-1' } })

    expect(result.status).toBe('pending_approval')
    const post = db.posts[result.postId]
    expect(post.status).toBe('pending_approval')
    expect(post.approval).toMatchObject({ state: 'pending', requestedBy: 'editor-1', intent: { kind: 'at', at: at.toISOString() } })
    expect(mint).not.toHaveBeenCalled()
    expect(capture).toHaveBeenCalledWith('owner-1', 'post_approval_requested', expect.objectContaining({ intent: 'at' }))
  })

  it('keeps "publish now" as the intent', async () => {
    seed()
    const result = await commit({ publishNow: true, deliverAt: new Date() })
    expect(db.posts[result.postId].approval).toMatchObject({ intent: { kind: 'now' } })
  })

  it('cancels the task of a scheduled post it holds', async () => {
    seed()
    db.posts['p-1'] = { workspaceId: 'ws-1', ownerId: 'owner-1', status: 'scheduled', cloudTaskName: 'tasks/old', platform: 'x' }
    const result = await commit({ postId: 'p-1' })
    expect(result.status).toBe('pending_approval')
    expect(cancel).toHaveBeenCalledWith('tasks/old')
    expect(db.posts['p-1'].cloudTaskName).toBeUndefined()
  })

  it('lets an approved post through', async () => {
    seed()
    db.posts['p-1'] = { workspaceId: 'ws-1', ownerId: 'owner-1', status: 'pending_approval', approval: { state: 'approved' } }
    const result = await commit({ postId: 'p-1' })
    expect(result.status).toBe('scheduled')
    expect(db.posts['p-1'].status).toBe('scheduled')
  })

  it('does not gate when the owner has no approvals on their plan', async () => {
    seed({ agency: false })
    const result = await commit()
    expect(result.status).toBe('scheduled')
  })

  it('does not gate, nor read the plan, when the workspace does not require approval', async () => {
    seed({ requireApproval: false })
    const result = await commit()
    expect(result.status).toBe('scheduled')
    expect(feature).not.toHaveBeenCalled()
  })

  it('does not hold a post marked published by hand', async () => {
    seed()
    const result = await commit({ toStatus: 'published' })
    expect(result.status).toBe('published')
  })
})

describe('requeueFailedPost under approvals', () => {
  const snapshot = (id: string) =>
    ({ id, data: () => db.posts[id], ref: docRef('posts', id) }) as unknown as DocumentSnapshot

  it('retries an approved post straight through', async () => {
    seed()
    db.posts['p-1'] = { workspaceId: 'ws-1', ownerId: 'owner-1', status: 'failed', platform: 'x', approval: { state: 'approved' } }
    const result = await requeueFailedPost(snapshot('p-1'), 'ws-1', 'internal_retry', 'mcp')
    expect(result.pendingApproval).toBeUndefined()
    expect(mint).toHaveBeenCalledTimes(1)
    expect(db.posts['p-1'].status).toBe('scheduled')
    // #3041: the post says it was re-queued and by whom, whatever it said before.
    expect(db.posts['p-1']).toMatchObject({ publishTrigger: 'retry', retrySurface: 'mcp' })
  })

  it('holds a never-approved failed post instead of requeueing it', async () => {
    seed()
    db.posts['p-1'] = { workspaceId: 'ws-1', ownerId: 'owner-1', status: 'failed', platform: 'x' }
    const result = await requeueFailedPost(snapshot('p-1'), 'ws-1', 'internal_retry', 'mcp')
    expect(result.pendingApproval).toBe(true)
    expect(mint).not.toHaveBeenCalled()
    expect(db.posts['p-1'].status).toBe('pending_approval')
  })
})

describe('updatePost: status allowlist and approvals', () => {
  it.each(['pending_approval', 'failed', 'published-ish'])('refuses status %s from a caller', async (status) => {
    seed()
    db.posts['p-1'] = { workspaceId: 'ws-1', ownerId: 'owner-1', status: 'draft' }
    const outcome = await updatePost({ postId: 'p-1', actorId: 'editor-1', status, surface: 'web' })
    expect(outcome).toEqual({ ok: false, refusal: { kind: 'invalid_status', status } })
    expect(db.posts['p-1'].status).toBe('draft')
  })

  it('schedules through the gate: a draft sent from the composer is held', async () => {
    seed()
    db.posts['p-1'] = { workspaceId: 'ws-1', ownerId: 'owner-1', status: 'draft', platform: 'x', accountId: 'acc-1' }
    const outcome = await updatePost({ postId: 'p-1', actorId: 'editor-1', status: 'scheduled', scheduledFor: later(), surface: 'web' })
    expect(outcome).toMatchObject({ ok: true, committed: false, pendingApproval: true })
    expect(db.posts['p-1'].status).toBe('pending_approval')
    expect(mint).not.toHaveBeenCalled()
  })

  it('editing an approved scheduled post takes the approval away and holds it again', async () => {
    seed()
    db.posts['p-1'] = {
      workspaceId: 'ws-1',
      ownerId: 'owner-1',
      status: 'scheduled',
      platform: 'x',
      accountId: 'acc-1',
      scheduledFor: later(),
      cloudTaskName: 'tasks/approved',
      content: { text: 'approved copy' },
      approval: { state: 'approved', intent: { kind: 'now' } },
    }
    const outcome = await updatePost({ postId: 'p-1', actorId: 'editor-1', content: { set: { text: 'new copy' } }, surface: 'mcp' })
    expect(outcome).toMatchObject({ ok: true, pendingApproval: true })
    expect(db.posts['p-1'].status).toBe('pending_approval')
    expect(db.posts['p-1'].approval).toMatchObject({ state: 'pending' })
    expect(cancel).toHaveBeenCalledWith('tasks/approved')
  })

  it('a time-only change keeps the approval', async () => {
    seed()
    db.posts['p-1'] = {
      workspaceId: 'ws-1',
      ownerId: 'owner-1',
      status: 'scheduled',
      platform: 'x',
      scheduledFor: later(),
      cloudTaskName: 'tasks/approved',
      content: { text: 'approved copy' },
      approval: { state: 'approved' },
    }
    const outcome = await updatePost({ postId: 'p-1', actorId: 'editor-1', scheduledFor: new Date(Date.now() + 9 * HOUR), surface: 'web' })
    expect(outcome).toMatchObject({ ok: true, committed: true })
    expect(db.posts['p-1'].status).toBe('scheduled')
    expect(db.posts['p-1'].approval).toMatchObject({ state: 'approved' })
  })

  it('moving a held post to draft withdraws it', async () => {
    seed()
    db.posts['p-1'] = { workspaceId: 'ws-1', ownerId: 'owner-1', status: 'pending_approval', approval: { state: 'pending' } }
    const outcome = await updatePost({ postId: 'p-1', actorId: 'editor-1', status: 'draft', surface: 'web' })
    expect(outcome).toMatchObject({ ok: true })
    expect(db.posts['p-1'].status).toBe('draft')
    expect(db.posts['p-1'].approval).toBeUndefined()
  })

  it('a new time on a held post becomes the time its approval sends it at', async () => {
    seed()
    db.posts['p-1'] = {
      workspaceId: 'ws-1',
      ownerId: 'owner-1',
      status: 'pending_approval',
      approval: { state: 'pending', intent: { kind: 'now' } },
    }
    const at = new Date(Date.now() + 7 * HOUR)
    await updatePost({ postId: 'p-1', actorId: 'editor-1', scheduledFor: at, surface: 'web' })
    expect(db.posts['p-1'].status).toBe('pending_approval')
    expect(db.posts['p-1'].approval).toMatchObject({ state: 'pending', intent: { kind: 'at', at: at.toISOString() } })
  })
})

describe('checkRequireApproval: the workspace setting', () => {
  it("turns on only with approvals on the owner's plan", async () => {
    seed({ agency: true })
    expect(await checkRequireApproval('ws-1', true)).toEqual({
      ok: true,
      updates: { 'settings.requireApproval': true },
      updatedFields: ['requireApproval'],
    })
    expect(feature).toHaveBeenCalledWith('owner-1', 'approvals')

    seed({ agency: false })
    expect(await checkRequireApproval('ws-1', true)).toMatchObject({ ok: false, code: 'approvals_not_on_plan' })
  })

  it('always turns off, and refuses a non-boolean', async () => {
    seed({ agency: false })
    expect(await checkRequireApproval('ws-1', false)).toMatchObject({ ok: true, updates: { 'settings.requireApproval': false } })
    expect(await checkRequireApproval('ws-1', 'yes')).toMatchObject({ ok: false, code: 'invalid_require_approval' })
    expect(await checkRequireApproval('ws-1', undefined)).toEqual({ ok: true, updates: {}, updatedFields: [] })
  })
})
