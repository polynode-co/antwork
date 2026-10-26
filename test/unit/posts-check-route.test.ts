/**
 * `/api/posts/check`: the composer's live verdict for the post on screen,
 * per target account, from the same engine the draft save answers with
 * (`assessPost` draft phase + `publishVerdict`). Writes nothing, needs no
 * post id, refuses a workspace the caller is not in.
 */

type Doc = Record<string, unknown>

let accounts: Record<string, Doc>
let writes: string[]
let reads: string[]

const refFor = (name: string, id: string) => ({
  __collection: name,
  id,
  get: async () => {
    reads.push(`${name}/${id}`)
    if (name === 'social_accounts') return { exists: id in accounts, data: () => accounts[id] }
    return { exists: false, data: () => undefined }
  },
  set: async () => { writes.push(`set ${name}/${id}`) },
  create: async () => { writes.push(`create ${name}/${id}`) },
  update: async () => { writes.push(`update ${name}/${id}`) },
  delete: async () => { writes.push(`delete ${name}/${id}`) },
})

const db = {
  collection: (name: string) => ({
    doc: (id: string) => refFor(name, id),
    where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }), get: async () => ({ docs: [] }) }),
    add: async () => { writes.push(`add ${name}`) },
  }),
  getAll: async (...refs: Array<{ __collection: string; id: string }>) =>
    refs.map((ref) => {
      reads.push(`${ref.__collection}/${ref.id}`)
      return { id: ref.id, exists: ref.id in accounts, data: () => accounts[ref.id] }
    }),
  batch: () => { throw new Error('a check never batches writes') },
  runTransaction: () => { throw new Error('a check never runs a transaction') },
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => db.collection(name),
    getAll: (...refs: Array<{ __collection: string; id: string }>) => db.getAll(...refs),
    batch: () => db.batch(),
    runTransaction: () => db.runTransaction(),
  })),
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async () => 'owner-1'),
  isWorkspaceMember: jest.fn(),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))
const dailyCapOutlook = jest.fn()
jest.mock('@/lib/posts/daily-cap', () => ({
  ...jest.requireActual('@/lib/posts/daily-cap'),
  dailyCapOutlook: (...a: unknown[]) => dailyCapOutlook(...a),
}))
const CAP = { limit: 2, windowHours: 24, tier: 'free', publishedLast24h: 2, scheduledNext24h: 0, remaining: 0, leftNext24h: 0 }

import { NextResponse } from 'next/server'
import { POST } from '@/app/api/posts/check/route'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { isWorkspaceMember, workspaceBillingOwner } from '@/lib/workspace-access'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const auth = verifyAuthOrRespond as jest.Mock
const member = isWorkspaceMember as jest.Mock

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const check = (body: unknown) => POST({ json: async () => body } as any)

const draft = (accountId: string, over: Doc = {}) => ({
  content: { text: 'Hello', mediaUrls: [] },
  accountId,
  scheduledFor: new Date(0).toISOString(),
  ...over,
})

beforeEach(() => {
  jest.clearAllMocks()
  __resetRateLimitForTests()
  writes = []
  reads = []
  accounts = {
    'acc-ig': { workspaceId: 'ws-1', platform: 'instagram', accountName: 'Shop' },
    'acc-li': { workspaceId: 'ws-1', platform: 'linkedin', accountName: 'Me' },
    'acc-tt': { workspaceId: 'ws-1', platform: 'TikTok', accountName: 'Clips' },
    'acc-other': { workspaceId: 'ws-2', platform: 'x', accountName: 'Not ours' },
  }
  auth.mockResolvedValue({ userId: 'u1' })
  dailyCapOutlook.mockResolvedValue(CAP)
  member.mockImplementation(async (uid: string, wid: string) => uid === 'u1' && wid === 'ws-1')
})

describe('POST /api/posts/check', () => {
  it('answers 401 without a valid token', async () => {
    auth.mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    const res = await check({ workspaceId: 'ws-1', drafts: [draft('acc-li')] })
    expect(res.status).toBe(401)
  })

  it('refuses a workspace the caller is not a member of, reading no account', async () => {
    const res = await check({ workspaceId: 'ws-2', drafts: [draft('acc-other')] })
    expect(res.status).toBe(403)
    expect(reads).toEqual([])
    expect(dailyCapOutlook).not.toHaveBeenCalled()
  })

  it.each([
    ['no workspace', { drafts: [draft('acc-li')] }],
    ['no drafts', { workspaceId: 'ws-1', drafts: [] }],
    ['too many drafts', { workspaceId: 'ws-1', drafts: Array.from({ length: 26 }, () => draft('acc-li')) }],
    ['a draft with no account', { workspaceId: 'ws-1', drafts: [{ ...draft('acc-li'), accountId: undefined }] }],
    ['a bad draft', { workspaceId: 'ws-1', drafts: [{ content: { text: 1 }, accountId: 'acc-li', scheduledFor: 'x' }] }],
  ])('400s on %s', async (_name, body) => {
    expect((await check(body)).status).toBe(400)
  })

  it('judges a post never saved, per account, and writes nothing', async () => {
    const res = await check({
      workspaceId: 'ws-1',
      drafts: [draft('acc-li', { content: { text: '', mediaUrls: [] } }), draft('acc-ig')],
    })
    expect(res.status).toBe(200)
    const { results } = await res.json()
    expect(results.map((r: Doc) => r.accountId)).toEqual(['acc-li', 'acc-ig'])
    const [li, ig] = results
    expect(li.readiness.chars).toMatchObject({ characterLimit: 3000 })
    expect(li.publish).toEqual({ blockers: [{ code: 'text_required' }], dailyCap: CAP, tiktokVideoChecked: false })
    expect(ig.readiness.mediaRequired).toBeTruthy()
    expect(ig.publish.blockers.map((b: Doc) => b.code)).toEqual(['media_required'])
    expect(writes).toEqual([])
    // One billing-owner lookup for the whole check, the owner's cap per account.
    expect(workspaceBillingOwner).toHaveBeenCalledTimes(1)
    expect(dailyCapOutlook).toHaveBeenCalledWith({ id: 'acc-li', platform: 'linkedin', workspaceId: 'ws-1' }, 'owner-1')
  })

  it("stops TikTok's paid partnership posted as Only me, with the platform from the account", async () => {
    const res = await check({
      workspaceId: 'ws-1',
      drafts: [draft('acc-tt', {
        // A browser-sent platform is not read.
        platform: 'linkedin',
        platformMetadata: { 'acc-tt': { privacyLevel: 'SELF_ONLY', brandedContent: true } },
      })],
    })
    const { results } = await res.json()
    // No video yet: the dispatch guard's refusal first, then TikTok's own rule.
    expect(results[0].publish.blockers.map((b: Doc) => b.code)).toEqual(['media_required', 'tiktok_branded_not_private'])
    expect(results[0].readiness.settingsRequired).toBeNull()
    expect(writes).toEqual([])
  })

  it("gives no answer for an account that is not this workspace's", async () => {
    const res = await check({ workspaceId: 'ws-1', drafts: [draft('acc-other'), draft('acc-gone'), draft('acc-li')] })
    const { results } = await res.json()
    expect(results.map((r: Doc) => r.accountId)).toEqual(['acc-li'])
  })

  it('a send verdict part that fails leaves the rest of the answer', async () => {
    dailyCapOutlook.mockRejectedValueOnce(new Error('UNAVAILABLE'))
    const res = await check({ workspaceId: 'ws-1', drafts: [draft('acc-li')] })
    const { results } = await res.json()
    expect(results[0].publish).toEqual({ blockers: [], dailyCap: null, tiktokVideoChecked: false })
  })

  it('rate-limits a runaway client per user', async () => {
    for (let i = 0; i < 60; i++) {
      expect((await check({ workspaceId: 'ws-1', drafts: [draft('acc-li')] })).status).toBe(200)
    }
    const res = await check({ workspaceId: 'ws-1', drafts: [draft('acc-li')] })
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBeTruthy()
  })
})
