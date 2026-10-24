/**
 * `/api/posts/draft`: the composer's single-account draft saves, which used to
 * write `posts` from the browser. POST creates through `createPosts` with a
 * `docIdFor` keyed on the browser's request id; PUT replaces through
 * `updatePost`. Both run against an in-memory Firestore with the real engine.
 */

type Doc = Record<string, unknown>

let posts: Map<string, Doc>
let accounts: Record<string, Doc>
let failReads: boolean

const db = {
  collection: (name: string) => ({
    doc: (id: string) => ({
      __collection: name,
      id,
      get: async () => {
        if (failReads) throw new Error('UNAVAILABLE')
        if (name === 'posts') return { exists: posts.has(id), data: () => posts.get(id) }
        if (name === 'social_accounts') return { exists: id in accounts, data: () => accounts[id] }
        throw new Error(`unexpected get on ${name}`)
      },
      create: async (data: Doc) => {
        if (posts.has(id)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 })
        posts.set(id, data)
      },
      update: async (data: Doc) => {
        if (!posts.has(id)) throw new Error('NOT_FOUND')
        posts.set(id, { ...posts.get(id), ...data })
      },
    }),
    where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }), get: async () => ({ docs: [] }) }),
    add: async () => {
      throw new Error('composer drafts are written with create(), never add()')
    },
  }),
  getAll: async (...refs: Array<{ __collection: string; id: string }>) =>
    refs.map((ref) => ({ id: ref.id, exists: ref.id in accounts, data: () => accounts[ref.id] })),
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => db.collection(name),
    getAll: (...refs: Array<{ __collection: string; id: string }>) => db.getAll(...refs),
  })),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => '__delete__' },
  Timestamp: {
    now: () => ({ __timestamp: 'now' }),
    fromDate: (d: Date) => ({ __timestamp: d.toISOString() }),
  },
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId), isWorkspaceMember: jest.fn() }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(), cancelScheduledPost: jest.fn() },
}))
jest.mock('@/lib/posts/commit-post', () => ({ commitPost: jest.fn(), PostQuotaExceededError: class extends Error {} }))
// The send verdict's one count read; the rest of it runs for real.
const dailyCapOutlook = jest.fn()
jest.mock('@/lib/posts/daily-cap', () => ({
  ...jest.requireActual('@/lib/posts/daily-cap'),
  dailyCapOutlook: (...a: unknown[]) => dailyCapOutlook(...a),
}))
const CAP = { limit: 2, windowHours: 24, tier: 'free', publishedLast24h: 0, scheduledNext24h: 0, remaining: 2, leftNext24h: 2 }

import { NextResponse } from 'next/server'
import { POST, PUT } from '@/app/api/posts/draft/route'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { isWorkspaceMember } from '@/lib/workspace-access'
import { serverErrorResponse } from '@/lib/api-error'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { commitPost } from '@/lib/posts/commit-post'

const auth = verifyAuthOrRespond as jest.Mock
const member = isWorkspaceMember as jest.Mock

const IMAGE = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fp.jpg?alt=media'
const AT = '2026-11-02T10:00:00.000Z'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const create = (body: unknown) => POST({ json: async () => body } as any)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const update = (body: unknown) => PUT({ json: async () => body } as any)

const draft = (over: Doc = {}) => ({
  content: { text: 'Hello', mediaUrls: [] },
  scheduledFor: AT,
  ...over,
})

beforeEach(() => {
  jest.clearAllMocks()
  posts = new Map()
  failReads = false
  accounts = {
    'acc-ig': { workspaceId: 'ws-1', platform: 'instagram', accountName: 'Shop' },
    'acc-li': { workspaceId: 'ws-1', platform: 'linkedin', accountName: 'Me' },
    'acc-other': { workspaceId: 'ws-2', platform: 'x', accountName: 'Not ours' },
  }
  auth.mockResolvedValue({ userId: 'u1' })
  dailyCapOutlook.mockResolvedValue(CAP)
  member.mockImplementation(async (uid: string, wid: string) => uid === 'u1' && wid === 'ws-1')
})

describe('POST /api/posts/draft (first save)', () => {
  it('answers 401 without a valid token, writing nothing', async () => {
    auth.mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    const res = await create({ workspaceId: 'ws-1', requestId: 'req-00000001', draft: draft() })
    expect(res.status).toBe(401)
    expect(posts.size).toBe(0)
  })

  it('refuses a workspace the caller is not a member of', async () => {
    const res = await create({ workspaceId: 'ws-2', requestId: 'req-00000001', draft: draft() })
    expect(res.status).toBe(403)
    expect(posts.size).toBe(0)
  })

  it.each([
    ['no workspace', { requestId: 'req-00000001', draft: draft() }],
    ['no request id', { workspaceId: 'ws-1', draft: draft() }],
    ['a short request id', { workspaceId: 'ws-1', requestId: 'abc', draft: draft() }],
    ['no draft', { workspaceId: 'ws-1', requestId: 'req-00000001' }],
    ['a bad date', { workspaceId: 'ws-1', requestId: 'req-00000001', draft: draft({ scheduledFor: 'soon' }) }],
    ['media that is not a list', { workspaceId: 'ws-1', requestId: 'req-00000001', draft: draft({ content: { text: '', mediaUrls: 'x' } }) }],
  ])('400s on %s', async (_name, body) => {
    const res = await create(body)
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('invalid_arguments')
  })

  it('creates a draft bound to the account, as the browser write did', async () => {
    const res = await create({
      workspaceId: 'ws-1',
      requestId: 'req-00000001',
      draft: draft({
        accountId: 'acc-li',
        content: { text: 'Shipped it', mediaUrls: [IMAGE] },
        platformMetadata: { 'acc-li': { visibility: 'PUBLIC' } },
      }),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.created).toBe(true)
    const post = posts.get(body.postId)
    expect(post).toMatchObject({
      workspaceId: 'ws-1',
      ownerId: 'u1',
      createdBy: 'u1',
      updatedBy: 'u1',
      status: 'draft',
      createdVia: 'web',
      accountId: 'acc-li',
      platform: 'linkedin',
      content: { text: 'Shipped it', mediaUrls: [IMAGE] },
      platformMetadata: { 'acc-li': { visibility: 'PUBLIC' } },
      scheduledFor: { __timestamp: AT },
    })
    expect(commitPost).not.toHaveBeenCalled()
  })

  it('saves a half-written draft with no account and no text', async () => {
    const res = await create({ workspaceId: 'ws-1', requestId: 'req-00000002', draft: draft({ content: { text: '', mediaUrls: [] } }) })
    expect(res.status).toBe(200)
    const post = posts.get((await res.json()).postId)
    expect(post).toMatchObject({ status: 'draft', content: { text: '' } })
    expect(post).not.toHaveProperty('accountId')
  })

  it('a retried or doubled first save makes one draft, carrying the newest state', async () => {
    const first = await (await create({ workspaceId: 'ws-1', requestId: 'req-dup-0001', draft: draft({ accountId: 'acc-li' }) })).json()
    const again = await (await create({
      workspaceId: 'ws-1',
      requestId: 'req-dup-0001',
      draft: draft({ accountId: 'acc-li', content: { text: 'Hello, edited', mediaUrls: [] } }),
    })).json()
    expect(again.postId).toBe(first.postId)
    expect(again.created).toBe(false)
    expect(posts.size).toBe(1)
    expect(posts.get(first.postId)).toMatchObject({ content: { text: 'Hello, edited' }, status: 'draft' })
  })

  it('a different user with the same request id gets their own draft', async () => {
    const mine = await (await create({ workspaceId: 'ws-1', requestId: 'req-same-001', draft: draft() })).json()
    auth.mockResolvedValue({ userId: 'u2' })
    member.mockResolvedValue(true)
    const theirs = await (await create({ workspaceId: 'ws-1', requestId: 'req-same-001', draft: draft() })).json()
    expect(theirs.postId).not.toBe(mine.postId)
    expect(posts.size).toBe(2)
  })

  it('returns draft-phase readiness: Instagram without media is flagged, not refused', async () => {
    const res = await create({ workspaceId: 'ws-1', requestId: 'req-ready-01', draft: draft({ accountId: 'acc-ig' }) })
    expect(res.status).toBe(200)
    const { readiness } = await res.json()
    expect(readiness.chars).toMatchObject({ characterLimit: 2200 })
    expect(readiness.mediaRequired).toBeTruthy()
    expect(readiness.blocked).toBe(true)
  })

  it("saves an empty draft and says what would stop its send: the dispatch guard's text_required", async () => {
    const res = await create({
      workspaceId: 'ws-1',
      requestId: 'req-send-001',
      draft: draft({ accountId: 'acc-li', content: { text: '', mediaUrls: [] } }),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(posts.get(body.postId)).toMatchObject({ status: 'draft', content: { text: '' } })
    expect(body.publish).toEqual({ blockers: [{ code: 'text_required' }], dailyCap: CAP, tiktokVideoChecked: false })
    // The workspace's billing owner, whose tier sets the cap.
    expect(dailyCapOutlook).toHaveBeenCalledWith({ id: 'acc-li', platform: 'linkedin', workspaceId: 'ws-1' }, 'u1')
  })

  it('a draft bound to no account gets no send verdict', async () => {
    const res = await create({ workspaceId: 'ws-1', requestId: 'req-send-002', draft: draft() })
    expect((await res.json()).publish).toBeNull()
    expect(dailyCapOutlook).not.toHaveBeenCalled()
  })

  it('a send verdict that cannot be read leaves the save and its draft readiness standing', async () => {
    dailyCapOutlook.mockRejectedValueOnce(new Error('UNAVAILABLE'))
    const res = await create({ workspaceId: 'ws-1', requestId: 'req-send-003', draft: draft({ accountId: 'acc-li' }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.readiness.chars).toMatchObject({ characterLimit: 3000 })
    expect(body.publish).toEqual({ blockers: [], dailyCap: null, tiktokVideoChecked: false })
  })
})

describe('PUT /api/posts/draft (later saves)', () => {
  const seed = (id: string, over: Doc = {}) =>
    posts.set(id, {
      workspaceId: 'ws-1',
      ownerId: 'u1',
      createdBy: 'u1',
      status: 'draft',
      accountId: 'acc-li',
      platform: 'linkedin',
      content: { text: 'old', mediaUrls: [IMAGE], hashtags: ['stale'] },
      platformMetadata: { 'acc-li': { visibility: 'CONNECTIONS' }, 'acc-gone': { x: 1 } },
      ...over,
    })

  it('replaces content and platformMetadata whole, as the composer holds the whole post', async () => {
    seed('p1')
    const res = await update({
      postId: 'p1',
      draft: draft({
        accountId: 'acc-li',
        content: { text: 'new', mediaUrls: [] },
        platformMetadata: { 'acc-li': { visibility: 'PUBLIC' } },
      }),
    })
    expect(res.status).toBe(200)
    expect(posts.get('p1')).toMatchObject({
      content: { text: 'new', mediaUrls: [] },
      platformMetadata: { 'acc-li': { visibility: 'PUBLIC' } },
      status: 'draft',
      updatedBy: 'u1',
      createdBy: 'u1',
      scheduledFor: { __timestamp: AT },
    })
    expect((posts.get('p1')!.content as Doc).hashtags).toBeUndefined()
  })

  it('rebinds to another account of the workspace, and ignores one from elsewhere', async () => {
    seed('p1')
    await update({ postId: 'p1', draft: draft({ accountId: 'acc-ig' }) })
    expect(posts.get('p1')).toMatchObject({ accountId: 'acc-ig', platform: 'instagram' })
    await update({ postId: 'p1', draft: draft({ accountId: 'acc-other' }) })
    expect(posts.get('p1')).toMatchObject({ accountId: 'acc-ig', platform: 'instagram' })
  })

  it('a member who is not the author may save (the server checks the workspace, as /api/posts/update does)', async () => {
    seed('p1', { ownerId: 'u0', createdBy: 'u0' })
    const res = await update({ postId: 'p1', draft: draft() })
    expect(res.status).toBe(200)
    expect(posts.get('p1')).toMatchObject({ ownerId: 'u0', createdBy: 'u0', updatedBy: 'u1' })
  })

  it("refuses a post in a workspace the caller is not in, without saying what it holds", async () => {
    seed('p1', { workspaceId: 'ws-2' })
    const res = await update({ postId: 'p1', draft: draft() })
    expect(res.status).toBe(403)
    expect(posts.get('p1')).toMatchObject({ content: { text: 'old' } })
  })

  it('answers 404 post_not_found for a post deleted under the composer, writing nothing', async () => {
    const res = await update({ postId: 'gone', draft: draft() })
    expect(res.status).toBe(404)
    expect((await res.json()).code).toBe('post_not_found')
    expect(posts.size).toBe(0)
  })

  it('saving a failed post makes it a draft again', async () => {
    seed('p1', { status: 'failed' })
    const res = await update({ postId: 'p1', draft: draft() })
    expect(res.status).toBe(200)
    expect(posts.get('p1')!.status).toBe('draft')
  })

  it('refuses a scheduled post: a silent save must not unschedule it', async () => {
    seed('p1', { status: 'scheduled', cloudTaskName: 'tasks/t' })
    const res = await update({ postId: 'p1', draft: draft() })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('post_not_draft')
    expect(posts.get('p1')).toMatchObject({ status: 'scheduled', content: { text: 'old' } })
    expect(CloudTasksService.cancelScheduledPost).not.toHaveBeenCalled()
  })

  it('refuses a published post', async () => {
    seed('p1', { status: 'published' })
    const res = await update({ postId: 'p1', draft: draft() })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('post_already_published')
  })

  it('a Firestore failure is a reported 500, which the browser retries', async () => {
    seed('p1')
    failReads = true
    const res = await update({ postId: 'p1', draft: draft() })
    expect(res.status).toBe(500)
    expect(serverErrorResponse).toHaveBeenCalledWith(expect.any(Error), 'api.posts.draft.update', expect.anything())
  })
})
