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
    // A workspace read (the owner's plan, for `firstCommentSkipped`).
    doc: (id: string) => ({ id, get: async () => ({ id, exists: true, data: () => ({ ownerId: 'owner' }) }) }),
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

let ownerOnFree = false
jest.mock('@/lib/billing/analytics-access', () => ({ ownerHasComments: async () => !ownerOnFree }))
jest.mock('@/lib/mcp-connect-token', () => ({
  mintConnectToken: (actorId: string, workspaceId: string) => `token-${actorId}-${workspaceId}`,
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
  ownerOnFree = false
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
    expect(body.attentionCounts).toEqual({ failed: 1, willFail: 0, xTooLong: 0, firstCommentSkipped: 0, pendingApproval: 1, drafts: 3, upcoming: 2 })
    expect(body.willFail).toEqual([])
    expect(body.xTooLong).toEqual([])
    expect(body.firstCommentSkipped).toEqual([])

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
    // No account needs reconnecting or is held to 280: one account query each
    // for `willFail`, `xTooLong` and `firstCommentSkipped`, and no post read.
    expect(reads.filter((r) => r.kind === 'accounts')).toHaveLength(3)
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

describe('firstCommentSkipped: queued with a first comment the network will refuse (#3402)', () => {
  const OLD_GRANT = ['instagram_business_basic', 'instagram_business_content_publish']
  const igAccount = (over: Doc = {}): Doc => ({
    workspaceId: 'ws1',
    isActive: true,
    platform: 'instagram',
    accountName: 'Bakery IG',
    loginType: 'instagram_business_login',
    grantedPermissions: OLD_GRANT,
    tokenHealthStatus: 'healthy',
    ...over,
  })
  const igPost = (accountId: string, over: Doc = {}): Doc =>
    post({
      accountId,
      platform: 'instagram',
      status: 'scheduled',
      platformMetadata: { [accountId]: { firstComment: 'Link: https://example.com' } },
      ...over,
    })

  it('lists them soonest first with the account and a signed reconnect link', async () => {
    accounts = { ig: igAccount() }
    store = {
      later: igPost('ig', { scheduledFor: ts(NOW + 2 * DAY) }),
      sooner: igPost('ig', { scheduledFor: ts(NOW + DAY) }),
      noComment: igPost('ig', { scheduledFor: ts(NOW + DAY), platformMetadata: {} }),
      story: igPost('ig', {
        scheduledFor: ts(NOW + DAY),
        platformMetadata: { ig: { firstComment: 'Hi', publishType: 'story' } },
      }),
      draft: igPost('ig', { status: 'draft' }),
      gone: igPost('ig', { scheduledFor: ts(NOW + DAY), deletedAt: ts(NOW) }),
    }
    const { body } = await call({ actorId: 'u1', limit: 5, attention: true })
    const rows = body.firstCommentSkipped as Doc[]
    expect(rows.map((r) => r.id)).toEqual(['sooner', 'later'])
    expect(rows[0]).toMatchObject({ accountId: 'ig', accountName: 'Bakery IG', platform: 'instagram', status: 'scheduled' })
    expect(String(rows[0].reconnectUrl)).toContain('reauthenticate=true')
    expect(String(rows[0].reconnectUrl)).toContain('mcpToken=token-u1-ws1')
    expect((body.attentionCounts as Doc).firstCommentSkipped).toBe(2)
  })

  it('says nothing with the comment permission granted, on Unified Login, on a broken account or on Free', async () => {
    store = { s: igPost('ig', { scheduledFor: ts(NOW + DAY) }) }
    const empty = async () => {
      const { body } = await call({ actorId: 'u1', limit: 5, attention: true })
      return [body.firstCommentSkipped, (body.attentionCounts as Doc).firstCommentSkipped]
    }
    accounts = { ig: igAccount({ grantedPermissions: [...OLD_GRANT, 'instagram_business_manage_comments'] }) }
    expect(await empty()).toEqual([[], 0])
    accounts = { ig: igAccount({ loginType: 'unified_login', grantedPermissions: ['instagram_basic'] }) }
    expect(await empty()).toEqual([[], 0])
    // A broken account's posts fail whole: they are `willFail`.
    accounts = { ig: igAccount({ tokenHealthStatus: 'needs_reconnection' }) }
    expect(await empty()).toEqual([[], 0])
    accounts = { ig: igAccount() }
    ownerOnFree = true
    expect(await empty()).toEqual([[], 0])
  })
})

describe('xTooLong: queued X posts over 280 on an account X holds to 280 (#3492)', () => {
  const LONG = 'word '.repeat(80).trim() // 399 characters
  const xAccount = (over: Doc = {}): Doc => ({
    workspaceId: 'ws1',
    isActive: true,
    platform: 'x',
    accountName: 'Acme X',
    tokenHealthStatus: 'healthy',
    xSubscriptionType: 'Premium',
    xLongPostRefusedAt: ts(NOW - DAY),
    ...over,
  })
  const xPost = (text: string, over: Doc = {}): Doc =>
    post({ accountId: 'x1', platform: 'x', status: 'scheduled', content: { text }, scheduledFor: ts(NOW + DAY), ...over })

  it('lists them soonest first with the account and the count X makes', async () => {
    accounts = { x1: xAccount() }
    store = {
      later: xPost(LONG, { scheduledFor: ts(NOW + 2 * DAY) }),
      sooner: xPost(LONG),
      tagged: xPost('', { content: { text: 'word '.repeat(55).trim(), hashtags: ['launchday'] } }),
      short: xPost('Fits in one post.'),
      draft: xPost(LONG, { status: 'draft' }),
      gone: xPost(LONG, { deletedAt: ts(NOW) }),
    }
    const { body } = await call({ actorId: 'u1', limit: 5, attention: true })
    const rows = body.xTooLong as Doc[]
    // `tagged` is 274 characters, over 280 once its hashtag is folded in as the publish sends it.
    expect(rows.map((r) => r.id)).toEqual(['sooner', 'tagged', 'later'])
    expect(rows[0]).toMatchObject({ accountId: 'x1', accountName: 'Acme X', platform: 'x', characterCount: 399, characterLimit: 280 })
    expect((body.attentionCounts as Doc).xTooLong).toBe(3)
  })

  it('says nothing for a subscriber with no hold, a hold past 30 days or a broken account', async () => {
    store = { s: xPost(LONG) }
    const empty = async () => {
      const { body } = await call({ actorId: 'u1', limit: 5, attention: true })
      return [body.xTooLong, (body.attentionCounts as Doc).xTooLong]
    }
    accounts = { x1: xAccount({ xLongPostRefusedAt: undefined }) }
    expect(await empty()).toEqual([[], 0])
    accounts = { x1: xAccount({ xLongPostRefusedAt: ts(NOW - 31 * DAY) }) }
    expect(await empty()).toEqual([[], 0])
    // A broken account's posts fail whole: they are `willFail`.
    accounts = { x1: xAccount({ tokenHealthStatus: 'needs_reconnection' }) }
    expect(await empty()).toEqual([[], 0])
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
