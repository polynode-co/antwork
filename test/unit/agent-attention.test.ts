/**
 * `agentAttention` behind the internal list-posts route with `attention: true`:
 * MCP `list_posts(attention=true)`, the one-call "what needs the user" check.
 *
 * The fake Firestore answers equality and `>=` filters, ordering, limits and
 * count aggregations, and records every query so the read bound is pinned.
 */

import { Timestamp } from 'firebase-admin/firestore'

type Doc = Record<string, unknown>
const NOW = Date.parse('2026-11-09T12:00:00Z')
const DAY = 86_400_000
const ts = (ms: number) => Timestamp.fromMillis(ms)

let store: Record<string, Doc>
let reads: Array<{ kind: 'get' | 'count' | 'accounts'; limit?: number }>

const millis = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : undefined)

const storeSource = () => store
const accountsSource = () => accounts

function query(
  filters: Array<[string, string, unknown]> = [],
  order?: [string, string],
  limit?: number,
  source: () => Record<string, Doc> = storeSource,
): unknown {
  const run = () => {
    const docs = source()
    let ids = Object.keys(docs).filter((id) =>
      filters.every(([f, op, v]) => {
        const value = docs[id][f]
        if (op === '==') return value === v
        if (op === 'in') return (v as unknown[]).includes(value)
        if (op === '>=') return millis(value) !== undefined && (millis(value) as number) >= (millis(v as unknown) as number)
        throw new Error(`op ${op}`)
      }),
    )
    if (order) {
      const [f, dir] = order
      ids = ids.filter((id) => millis(docs[id][f]) !== undefined)
      ids.sort((a, b) => ((millis(docs[a][f]) as number) - (millis(docs[b][f]) as number)) * (dir === 'desc' ? -1 : 1))
    }
    return ids
  }
  const onAccounts = source !== storeSource
  return {
    where: (f: string, op: string, v: unknown) => query([...filters, [f, op, v]], order, limit, source),
    orderBy: (f: string, dir: string) => query(filters, [f, dir], limit, source),
    limit: (n: number) => query(filters, order, n, source),
    doc: (id: string) => ({ id }),
    get: async () => {
      reads.push({ kind: onAccounts ? 'accounts' : 'get', limit })
      const ids = run().slice(0, limit)
      return { docs: ids.map((id) => ({ id, data: () => source()[id] })) }
    },
    count: () => ({
      get: async () => {
        reads.push({ kind: 'count' })
        return { data: () => ({ count: run().length }) }
      },
    }),
  }
}

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async (actor: string) => actor === 'u1'),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))
let accounts: Record<string, Doc> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => (name === 'social_accounts' ? query([], undefined, undefined, accountsSource) : query()),
    getAll: async (...refs: Array<{ id: string }>) => {
      reads.push({ kind: 'get' })
      return refs.map((r) => ({ id: r.id, exists: !!accounts[r.id], data: () => accounts[r.id] }))
    },
  }),
}))

import { POST as listRoute } from '@/app/api/internal/workspace/[workspaceId]/list-posts/route'

const post = (over: Doc): Doc => ({
  workspaceId: 'ws1',
  accountId: 'acc1',
  platform: 'linkedin',
  content: { text: 'A post body that is long enough to be cut somewhere past the eightieth character of it' },
  createdAt: ts(NOW - DAY),
  updatedAt: ts(NOW - DAY),
  ...over,
})

const call = async (body: Doc) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await listRoute({ json: async () => body } as any, { params: Promise.resolve({ workspaceId: 'ws1' }) })
  return { status: res.status, body: (await res.json()) as Doc }
}

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(NOW))
afterAll(() => jest.restoreAllMocks())
beforeEach(() => {
  reads = []
  accounts = {}
  store = {
    f1: post({
      status: 'failed',
      platform: 'x',
      updatedAt: ts(NOW - 2 * 3600_000),
      platformStatus: { x: { status: 'failed', actionableAdvice: 'Reconnect X.' } },
      ourSideFailure: true,
    }),
    fOld: post({ status: 'failed', updatedAt: ts(NOW - 5 * DAY) }),
    pa1: post({ status: 'pending_approval', scheduledFor: ts(NOW + DAY) }),
    d1: post({ status: 'draft', platform: 'tiktok', updatedAt: ts(NOW - 3600_000) }),
    d2: post({ status: 'draft', createdAt: ts(NOW - 10 * DAY), updatedAt: ts(NOW - 9 * DAY) }),
    d3: post({ status: 'draft', scheduledFor: ts(NOW - DAY), updatedAt: ts(NOW - 2 * DAY) }),
    s1: post({ status: 'scheduled', scheduledFor: ts(NOW + 2 * DAY) }),
    s2: post({ status: 'scheduled', scheduledFor: ts(NOW + 3600_000) }),
    sPast: post({ status: 'scheduled', scheduledFor: ts(NOW - 3600_000) }),
    other: post({ workspaceId: 'ws2', status: 'failed', updatedAt: ts(NOW) }),
  }
})

describe('list-posts route, attention', () => {
  it('answers the four buckets, compact, with counts', async () => {
    const { status, body } = await call({ actorId: 'u1', limit: 5, attention: true, status: 'published' })
    expect(status).toBe(200)
    expect(body.attentionCounts).toEqual({ failed: 1, willFail: 0, pendingApproval: 1, drafts: 3, upcoming: 2 })
    expect(body.willFail).toEqual([])

    expect(body.failed).toEqual([
      {
        id: 'f1',
        accountId: 'acc1',
        platform: 'x',
        status: 'failed',
        time: '2026-11-09T10:00:00+00:00',
        text: Array.from(String((store.f1.content as Doc).text)).slice(0, 80).join(''),
        advice: 'Reconnect X.',
        autoRetrying: true,
      },
    ])
    expect((body.pendingApproval as Doc[]).map((p) => p.id)).toEqual(['pa1'])
    expect((body.upcoming as Doc[]).map((p) => p.id)).toEqual(['s2', 's1'])

    const drafts = body.drafts as Doc[]
    expect(drafts.map((p) => p.id)).toEqual(['d1', 'd3', 'd2'])
    expect(drafts[0]).toMatchObject({ mediaRequired: true })
    expect(drafts[0].stale).toBeUndefined()
    expect(drafts[1]).toMatchObject({ stale: true, time: '2026-11-08T12:00:00+00:00' })
    expect(drafts[2]).toMatchObject({ stale: true, time: null })
    expect(Object.keys(drafts[0]).sort()).toEqual(['accountId', 'id', 'mediaRequired', 'platform', 'status', 'text', 'time'])
  })

  it('reads at most limit documents per bucket, plus one count each', async () => {
    await call({ actorId: 'u1', limit: 1, attention: true })
    expect(reads.filter((r) => r.kind === 'get')).toEqual(Array(4).fill({ kind: 'get', limit: 1 }))
    expect(reads.filter((r) => r.kind === 'count')).toHaveLength(4)
    // No account needs reconnecting: one account query and no post read for `willFail`.
    expect(reads.filter((r) => r.kind === 'accounts')).toHaveLength(1)
  })

  it('still counts a bucket past the rows it lists', async () => {
    const { body } = await call({ actorId: 'u1', limit: 1, attention: true })
    expect(body.drafts).toHaveLength(1)
    expect((body.attentionCounts as Doc).drafts).toBe(3)
  })

  it('refuses a non-member before reading', async () => {
    const { status } = await call({ actorId: 'stranger', limit: 5, attention: true })
    expect(status).toBe(403)
    expect(reads).toHaveLength(0)
  })
})

describe('willFail: scheduled on an account that needs reconnecting (#3274)', () => {
  it('lists them soonest first with the account name, and counts them', async () => {
    accounts = {
      acc1: { workspaceId: 'ws1', isActive: true, platform: 'linkedin', accountName: 'Pizza LinkedIn', tokenHealthStatus: 'needs_reconnection' },
      accX: { workspaceId: 'ws1', isActive: true, platform: 'x', accountName: 'Healthy X', tokenHealthStatus: 'healthy' },
      accGone: { workspaceId: 'ws1', isActive: false, platform: 'x', tokenHealthStatus: 'expired' },
    }
    store.sX = post({ accountId: 'accX', status: 'scheduled', scheduledFor: ts(NOW + DAY) })
    store.sGone = post({ accountId: 'accGone', status: 'scheduled', scheduledFor: ts(NOW + DAY) })
    store.sDeleted = post({ status: 'scheduled', scheduledFor: ts(NOW + 4 * 3600_000), deletedAt: ts(NOW) })

    const { body } = await call({ actorId: 'u1', limit: 5, attention: true })
    const willFail = body.willFail as Doc[]
    expect(willFail.map((p) => p.id)).toEqual(['sPast', 's2', 's1'])
    expect(willFail[0]).toMatchObject({ accountId: 'acc1', accountName: 'Pizza LinkedIn', platform: 'linkedin', status: 'scheduled' })
    // The count is Firestore's aggregation, deleted posts included, as the other buckets.
    expect((body.attentionCounts as Doc).willFail).toBe(4)
  })

  it('lists at most limit of them', async () => {
    accounts = { acc1: { workspaceId: 'ws1', isActive: true, platform: 'linkedin', tokenHealthStatus: 'expired' } }
    const { body } = await call({ actorId: 'u1', limit: 1, attention: true })
    expect((body.willFail as Doc[]).map((p) => p.id)).toEqual(['sPast'])
    expect((body.attentionCounts as Doc).willFail).toBe(3)
  })
})

describe('attention rows without a stored platform', () => {
  it('take the legacy single platforms entry, then the account\'s platform, in one read', async () => {
    accounts = { accOld: { platform: 'instagram' } }
    store = {
      legacy: post({ status: 'draft', platform: undefined, platforms: ['linkedin'], updatedAt: ts(NOW - 3600_000) }),
      noPlatform: post({ status: 'draft', platform: undefined, accountId: 'accOld', updatedAt: ts(NOW - 2 * 3600_000) }),
      gone: post({ status: 'draft', platform: undefined, accountId: 'accGone', updatedAt: ts(NOW - 3 * 3600_000) }),
    }
    const { body } = await call({ actorId: 'u1', limit: 5, attention: true })
    const drafts = body.drafts as Doc[]
    expect(drafts.map((d) => [d.id, d.platform])).toEqual([
      ['legacy', 'linkedin'],
      ['noPlatform', 'instagram'],
      ['gone', ''],
    ])
    // Instagram needs media: the filled platform still drives the flag.
    expect(drafts[1]).toMatchObject({ mediaRequired: true })
    expect(reads.filter((r) => r.kind === 'get' && r.limit === undefined)).toHaveLength(1)
  })
})
