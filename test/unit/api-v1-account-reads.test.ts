/**
 * A8b: `POST /api/v1/accounts/{id}/platform-posts:fetch`, the additions to
 * `GET /api/v1/accounts/{id}` (`dailyPostCap`, `include=recentPosts,bestTimes`),
 * `GET /api/v1/usage`, `goal` on `posts[]`, and the shared pieces under them
 * (`voiceSamplesFor`, `dailyCapPosition`).
 *
 * What matters most: a platform read spends the owner's platform quota, so it
 * has its own per-key limit and is never made for an account that cannot be
 * read (a LinkedIn personal profile, a disconnected account, a dead token);
 * and every number comes from the function that enforces it.
 */
import { POST as fetchRoute } from '@/app/api/v1/accounts/[accountId]/platform-posts:fetch/route'
import { GET as accountRoute } from '@/app/api/v1/accounts/[accountId]/route'
import { GET as usageRoute } from '@/app/api/v1/usage/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { fetchPlatformPosts } from '@/lib/platforms/common/fetch-platform-posts'
import { dailyCapPosition } from '@/lib/posts/daily-cap'
import { voiceSamplesFor } from '@/lib/posts/voice-samples'
import { bestTimesFor } from '@/lib/best-times/server'
import { getPostQuotaSnapshot, getWorkspaceQuota } from '@/lib/quota-helpers'
import { parsePostEntries } from '@/lib/api-v1/post-entries'
import { PLATFORM_READS_PER_WINDOW } from '@/lib/api-v1/platform-read-limit'
import { DAILY_POST_CAPS } from '@/lib/posts/daily-cap-limits'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/platforms/common/fetch-platform-posts', () => ({
  ...jest.requireActual('@/lib/platforms/common/fetch-platform-posts'),
  fetchPlatformPosts: jest.fn(),
}))
jest.mock('@/lib/best-times/server', () => ({ bestTimesFor: jest.fn() }))
jest.mock('@/lib/quota-helpers', () => ({ getPostQuotaSnapshot: jest.fn(), getWorkspaceQuota: jest.fn() }))
jest.mock('@/lib/posts/draft-input', () => ({
  createDraftContext: jest.fn(() => ({})),
  fetchBoards: jest.fn(async () => ({ boards: [] })),
  platformSettingFields: jest.fn(() => []),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-v1/errors', () => ({
  ...jest.requireActual('@/lib/api-v1/errors'),
  apiServerError: jest.fn(() => new Response(JSON.stringify({ error: { code: 'internal_error' } }), { status: 500 })),
}))

type Data = Record<string, unknown>
let docs: Record<string, Record<string, Data>>
let postRows: Array<{ id: string; data: Data }>
let postsQuery: unknown[][]
/** What the 24-hour publish count answers; an Error makes it fail. */
let publishCount: number | Error
let countQueries: unknown[][]

jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  // Access is workspace membership: user-1 belongs to ws-1, nothing else.
  isWorkspaceMember: jest.fn(async (uid?: string, wid?: string) => uid === 'user-1' && ['ws-1'].includes(String(wid))),
}))
jest.mock('@/lib/firebase-admin', () => {
  const db = {
    collection: (name: string) => {
      const q: Record<string, unknown> = {}
      q.where = (...a: unknown[]) => (postsQuery.push(a), q)
      q.orderBy = (...a: unknown[]) => (postsQuery.push(['orderBy', ...a]), q)
      q.limit = (n: number) => (postsQuery.push(['limit', n]), q)
      q.select = () => q
      q.get = async () => ({ docs: postRows.map((r) => ({ id: r.id, data: () => r.data, get: (f: string) => r.data[f] })) })
      q.count = () => ({
        get: async () => {
          countQueries.push(postsQuery.splice(0))
          if (publishCount instanceof Error) throw publishCount
          return { data: () => ({ count: publishCount }) }
        },
      })
      q.doc = (id: string) => ({
        get: async () => ({ id, exists: !!docs[name]?.[id], data: () => docs[name]?.[id] }),
      })
      return q
    },
  }
  return { getAdminDb: () => db, adminDb: db }
})

const auth = authenticateApiV1 as jest.Mock
const fetchPosts = fetchPlatformPosts as jest.Mock
const bestTimes = bestTimesFor as jest.Mock
const quota = getPostQuotaSnapshot as jest.Mock
const wsQuota = getWorkspaceQuota as jest.Mock
const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-10-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
let keyId = 0
const principal = () => ({ keyId: `k${++keyId}`, ownerId: 'user-1', scopes: ['read'] })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fetchReq = (id: string, body?: string) =>
  fetchRoute(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { url: `https://antwork.io/api/v1/accounts/${id}/platform-posts:fetch`, headers: new Headers(), text: async () => body ?? '' } as any,
    { params: Promise.resolve({ accountId: id }) },
  )
const accountReq = (id: string, q = '') =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  accountRoute({ url: `https://antwork.io/api/v1/accounts/${id}${q}`, headers: new Headers() } as any, { params: Promise.resolve({ accountId: id }) })
const json = async (res: Response) => ({ status: res.status, headers: res.headers, body: await res.json() })

const PERSONAL_LI_REASON =
  "LinkedIn doesn't expose an API for personal accounts to read their own posts (the r_member_social scope is closed). Only LinkedIn Organization pages can be fetched this way."

beforeEach(() => {
  jest.clearAllMocks()
  docs = {
    social_accounts: {
      'acc-x': { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'x', accountName: 'Antwork', accountHandle: '@antwork', isActive: true },
      'acc-li': { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'linkedin', accountType: 'personal', accountName: 'Iker', isActive: true },
      'acc-off': { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'threads', isActive: false },
      'acc-dead': { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'facebook', isActive: true, tokenHealthStatus: 'expired' },
      'acc-theirs': { ownerId: 'user-2', workspaceId: 'ws-2', platform: 'x', isActive: true },
    },
    users: { 'user-1': {} },
  }
  postRows = []
  postsQuery = []
  auth.mockImplementation(async () => ({ ok: true, principal: principal(), rateLimit: RATE }))
  fetchPosts.mockResolvedValue({ ok: true, posts: [{ id: 't1', text: 'hello' }], cached: false })
  publishCount = 2
  countQueries = []
  bestTimes.mockResolvedValue({ platform: 'x', top: [] })
})

describe('POST /api/v1/accounts/{id}/platform-posts:fetch', () => {
  it('answers what authentication refused, and asks for `read`', async () => {
    auth.mockResolvedValueOnce({ ok: false, response: new Response('{}', { status: 401 }) })
    expect((await fetchReq('acc-x')).status).toBe(401)
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'read' })
  })

  it("reads the account's posts through fetchPlatformPosts, 10 by default, MCP's entry shape", async () => {
    const { status, headers, body } = await json(await fetchReq('acc-x'))
    expect(status).toBe(200)
    expect(fetchPosts).toHaveBeenCalledWith({ workspaceId: 'ws-1', accountId: 'acc-x', platform: 'x', maxPosts: 10 })
    expect(body).toEqual({
      object: 'platform_posts', accountId: 'acc-x', workspaceId: 'ws-1', platform: 'x',
      accountName: 'Antwork', accountHandle: '@antwork', posts: [{ id: 't1', text: 'hello' }], postCount: 1,
    })
    expect(headers.get('X-RateLimit-Limit')).toBe('10000')
  })

  it('takes maxPosts from 1 to 25', async () => {
    await fetchReq('acc-x', JSON.stringify({ maxPosts: 25 }))
    expect(fetchPosts).toHaveBeenCalledWith(expect.objectContaining({ maxPosts: 25 }))
  })

  it.each([
    ['not JSON', '{', 'invalid_body', undefined],
    ['an array', '[]', 'invalid_body', undefined],
    ['an unknown field', '{"max":3}', 'invalid_body', 'max'],
    ['maxPosts 0', '{"maxPosts":0}', 'invalid_limit', 'maxPosts'],
    ['maxPosts 26', '{"maxPosts":26}', 'invalid_limit', 'maxPosts'],
    ['maxPosts as text', '{"maxPosts":"5"}', 'invalid_limit', 'maxPosts'],
  ])('refuses %s before reading anything', async (_label, body, code, param) => {
    const res = await json(await fetchReq('acc-x', body))
    expect(res.status).toBe(400)
    expect(res.body.error).toMatchObject({ code, ...(param ? { param } : {}) })
    expect(fetchPosts).not.toHaveBeenCalled()
  })

  it("is 404 for another owner's account or none", async () => {
    for (const id of ['acc-theirs', 'nope']) {
      const res = await json(await fetchReq(id))
      expect(res.status).toBe(404)
      expect(res.body.error.code).toBe('account_not_found')
    }
    expect(fetchPosts).not.toHaveBeenCalled()
  })

  it('answers a LinkedIn personal profile as unsupported, with the reason, and spends nothing', async () => {
    const { status, body } = await json(await fetchReq('acc-li'))
    expect(status).toBe(200)
    expect(body).toMatchObject({ unsupported: true, unsupportedReason: PERSONAL_LI_REASON, posts: [], postCount: 0 })
    expect(fetchPosts).not.toHaveBeenCalled()
  })

  it.each([
    ['a disconnected account', 'acc-off', 'account_inactive'],
    ['a token the platform no longer accepts', 'acc-dead', 'token_invalid'],
  ])('is 409 for %s, without asking the platform', async (_label, id, code) => {
    const res = await json(await fetchReq(id))
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe(code)
    expect(fetchPosts).not.toHaveBeenCalled()
  })

  it('is 409 when the account changed under the read', async () => {
    fetchPosts.mockResolvedValueOnce({ ok: false, reason: 'inactive', message: 'Account is inactive or has no token' })
    expect((await json(await fetchReq('acc-x'))).body.error.code).toBe('account_inactive')
  })

  it(`allows ${PLATFORM_READS_PER_WINDOW} reads per key per 10 minutes, then 429 with Retry-After`, async () => {
    const p = principal()
    auth.mockResolvedValue({ ok: true, principal: p, rateLimit: RATE })
    for (let i = 0; i < PLATFORM_READS_PER_WINDOW; i++) expect((await fetchReq('acc-x')).status).toBe(200)
    const res = await json(await fetchReq('acc-x'))
    expect(res.status).toBe(429)
    expect(res.body.error.code).toBe('platform_read_rate_limited')
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect(fetchPosts).toHaveBeenCalledTimes(PLATFORM_READS_PER_WINDOW)
  })

  it('reports a platform failure', async () => {
    fetchPosts.mockRejectedValueOnce(new Error('X 503'))
    expect((await fetchReq('acc-x')).status).toBe(500)
  })
})

describe('GET /api/v1/accounts/{id}', () => {
  it("carries the account's daily cap: the owner's tier, the platform figure, what is left", async () => {
    const { status, body } = await json(await accountReq('acc-x'))
    expect(status).toBe(200)
    const limit = DAILY_POST_CAPS.free.x
    // The mocked count answers 2 for both queries: 2 published, 2 scheduled ahead.
    expect(body.dailyPostCap).toEqual({
      limit, limitSource: 'plan', windowHours: 24, tier: 'free', publishedLast24h: 2, scheduledNext24h: 2, remaining: Math.max(limit - 4, 0),
      nextFreeAt: expect.any(String),
    })
    expect(countQueries[0].slice(0, 2)).toEqual([['accountId', '==', 'acc-x'], ['status', '==', 'published']])
    expect(body).not.toHaveProperty('recentPosts')
    expect(body).not.toHaveProperty('bestTimes')
    expect(fetchPosts).not.toHaveBeenCalled()
  })

  it('adds nextFreeAt beside remaining: now, with no read, when there is room and no gap rule', async () => {
    publishCount = 0
    const before = Date.now()
    const { body } = await json(await accountReq('acc-li'))
    expect(body.dailyPostCap.remaining).toBeGreaterThan(0)
    const at = Date.parse(body.dailyPostCap.nextFreeAt)
    expect(at).toBeGreaterThanOrEqual(before)
    expect(at - before).toBeLessThanOrEqual(60_000)
    // postingCapacity read no posts: LinkedIn has no minimum gap and the cap has room.
    expect(postsQuery.some((w) => w[0] === 'scheduledFor')).toBe(false)
  })

  it("moves nextFreeAt past a post that holds X's minimum gap (postingCapacity, the same read MCP makes)", async () => {
    publishCount = 0
    const soon = new Date(Date.now() + 5 * 60_000)
    postRows = [{ id: 'p-soon', data: { scheduledFor: { toDate: () => soon } } }]
    const { body } = await json(await accountReq('acc-x'))
    expect(Date.parse(body.dailyPostCap.nextFreeAt)).toBeGreaterThanOrEqual(soon.getTime() + 10 * 60_000)
  })

  it('answers nextFreeAt null when the account is full for the next two days', async () => {
    publishCount = 100
    // A post every 30 minutes from a day ago to three days ahead: no 24 hours with room.
    postRows = Array.from({ length: 4 * 48 }, (_, i) => ({
      id: `p${i}`,
      data: { scheduledFor: { toDate: () => new Date(Date.now() - 24 * 3_600_000 + i * 30 * 60_000) } },
    }))
    const { body } = await json(await accountReq('acc-x'))
    expect(body.dailyPostCap.remaining).toBe(0)
    expect(body.dailyPostCap.nextFreeAt).toBeNull()
  })

  it('reads a paying owner at the paid figure, and an unreadable count as unknown', async () => {
    docs.users['user-1'] = { accountSubscriptionId: 'sub_1' }
    publishCount = new Error('FAILED_PRECONDITION: index building')
    const { body } = await json(await accountReq('acc-x'))
    expect(body.dailyPostCap).toEqual({ limit: DAILY_POST_CAPS.paid.x, limitSource: 'plan', windowHours: 24, tier: 'paid' })
  })

  it('include=recentPosts adds the voice samples; include=bestTimes the composer times', async () => {
    const { status, body } = await json(await accountReq('acc-x', '?include=recentPosts,bestTimes'))
    expect(status).toBe(200)
    expect(body.recentPosts).toEqual([{ text: 'hello', publishedAt: null, metrics: {} }])
    expect(fetchPosts).toHaveBeenCalledWith({ workspaceId: 'ws-1', accountId: 'acc-x', platform: 'x', maxPosts: 15 })
    expect(body.bestTimes).toEqual({ platform: 'x', top: [] })
    expect(bestTimes).toHaveBeenCalledWith('ws-1', { id: 'acc-x', platform: 'x' })
  })

  it('refuses an unknown include', async () => {
    const res = await json(await accountReq('acc-x', '?include=recentPosts,voice'))
    expect(res.status).toBe(400)
    expect(res.body.error).toMatchObject({ code: 'invalid_filter', param: 'include' })
  })

  it('counts include=recentPosts toward the platform-read limit', async () => {
    const p = principal()
    auth.mockResolvedValue({ ok: true, principal: p, rateLimit: RATE })
    for (let i = 0; i < PLATFORM_READS_PER_WINDOW; i++) await accountReq('acc-x', '?include=recentPosts')
    expect((await accountReq('acc-x', '?include=recentPosts')).status).toBe(429)
    // A plain read is not a platform read.
    expect((await accountReq('acc-x')).status).toBe(200)
  })
})

describe('voiceSamplesFor (get_post_context recentPosts)', () => {
  it('cuts each post at 600 characters (code points), drops empty ones, and keeps the order', async () => {
    const long = '🙂'.repeat(700)
    fetchPosts.mockResolvedValueOnce({
      ok: true,
      cached: false,
      posts: [
        { text: `  ${long}  `, publishedAt: '2026-10-01T00:00:00.000Z', engagementMetrics: { likes: 3 } },
        { text: '   ' },
        { text: 'two', engagementMetrics: null },
      ],
    })
    const out = await voiceSamplesFor('ws-1', { id: 'acc-x', platform: 'x' })
    expect(out).toHaveLength(2)
    expect(Array.from(out[0].text)).toHaveLength(600)
    expect(out[0]).toMatchObject({ publishedAt: '2026-10-01T00:00:00.000Z', metrics: { likes: 3 } })
    expect(out[1]).toEqual({ text: 'two', publishedAt: null, metrics: {} })
  })

  it('reads a LinkedIn personal profile from what Antwork published to it, live posts only', async () => {
    const ts = { toDate: () => new Date('2026-10-02T09:00:00Z') }
    postRows = [
      { id: 'a', data: { content: { text: 'live' }, scheduledFor: ts, platformStatus: { linkedin: { status: 'success', postId: 'urn:1' } }, platformMetrics: { linkedin: { metrics: { likes: 4 } } } } },
      { id: 'b', data: { content: { text: 'deleted' }, deletedAt: ts, platformStatus: { linkedin: { status: 'success', postId: 'urn:2' } } } },
      { id: 'c', data: { content: { text: 'failed' }, platformStatus: { linkedin: { status: 'failed' } } } },
      { id: 'd', data: { content: { text: '' }, platformStatus: { linkedin: { status: 'success', postId: 'urn:4' } } } },
    ]
    const out = await voiceSamplesFor('ws-1', { id: 'acc-li', platform: 'linkedin', accountType: 'personal' })
    expect(out).toEqual([{ text: 'live', publishedAt: '2026-10-02T09:00:00.000Z', metrics: { likes: 4 } }])
    expect(postsQuery).toEqual([
      ['workspaceId', '==', 'ws-1'],
      ['accountId', '==', 'acc-li'],
      ['status', '==', 'published'],
      ['orderBy', 'scheduledFor', 'desc'],
      ['limit', 15],
    ])
    expect(fetchPosts).not.toHaveBeenCalled()
  })

  it('asks no platform for a broken token, and answers nothing when the read fails', async () => {
    expect(await voiceSamplesFor('ws-1', { id: 'acc-dead', platform: 'facebook', tokenHealthStatus: 'needs_reconnection' })).toEqual([])
    expect(fetchPosts).not.toHaveBeenCalled()
    fetchPosts.mockRejectedValueOnce(new Error('rate limited'))
    expect(await voiceSamplesFor('ws-1', { id: 'acc-x', platform: 'x' })).toEqual([])
    fetchPosts.mockResolvedValueOnce({ ok: false, reason: 'inactive', message: 'x' })
    expect(await voiceSamplesFor('ws-1', { id: 'acc-x', platform: 'x' })).toEqual([])
  })
})

describe('dailyCapPosition', () => {
  it('never answers a negative remainder', async () => {
    publishCount = DAILY_POST_CAPS.free.x + 5
    expect((await dailyCapPosition({ id: 'acc-x', platform: 'x' }, 'user-1'))?.remaining).toBe(0)
  })
})

describe('GET /api/v1/usage', () => {
  const cycle = { start: new Date('2026-10-01T00:00:00Z'), end: new Date('2026-11-01T00:00:00Z') }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const usage = () => usageRoute({ url: 'https://antwork.io/api/v1/usage', headers: new Headers() } as any)

  it('answers the plan and quotas from the enforcing functions', async () => {
    quota.mockResolvedValue({ plan: 'free', used: 3, limit: 50, remaining: 47, cycle })
    wsQuota.mockResolvedValue({ plan: 'free', used: 1, limit: null, remaining: null })
    const { status, body } = await json(await usage())
    expect(status).toBe(200)
    expect(quota).toHaveBeenCalledWith('user-1')
    expect(body).toEqual({
      object: 'usage',
      plan: 'free',
      posts: { used: 3, limit: 50, remaining: 47, unlimited: false, cycleStart: '2026-10-01T00:00:00.000Z', cycleEnd: '2026-11-01T00:00:00.000Z' },
      workspaces: { used: 1, limit: null, remaining: null, unlimited: true },
    })
  })

  it('says where to change the plan, the founding offer and when unlimited posts end', async () => {
    quota.mockResolvedValue({ plan: 'free', used: 0, limit: null, remaining: null, cycle })
    wsQuota.mockResolvedValue({ plan: 'free', used: 1, limit: 1, remaining: 0 })
    const end = new Date('2099-11-30T23:59:59Z')
    docs.users = { 'user-1': { billingModel: 'plans', freeGraceEndsAt: end, foundingOfferEndsAt: end } }
    const { body } = await json(await usage())
    expect(body.billing).toEqual({
      billingUrl: expect.stringMatching(/\/billing\?ref=mcp_account$/),
      foundingOffer: { percentOff: 50, endsAt: end.toISOString() },
      unlimitedPostsUntil: end.toISOString(),
      postsPerMonthAfter: 10,
      activeOffer: expect.objectContaining({ kind: 'founding', plan: 'pro', firstYearPriceUsd: 90, checkoutUrl: expect.stringMatching(/\/pricing\?start=pro&interval=year/) }),
    })
    delete docs.users
  })

  it('says when the count could not be taken', async () => {
    quota.mockResolvedValue({ plan: 'free', used: 0, limit: 50, remaining: 50, cycle, indexUnavailable: true })
    wsQuota.mockResolvedValue({ plan: 'free', used: 0, limit: null, remaining: null })
    expect((await json(await usage())).body.posts.usageUnavailable).toBe(true)
  })

  it('asks for `read`', async () => {
    auth.mockResolvedValueOnce({ ok: false, response: new Response('{}', { status: 403 }) })
    expect((await usage()).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'read' })
  })
})

describe('goal on posts[]', () => {
  it('passes a trimmed goal to the draft builder', () => {
    const parsed = parsePostEntries({ posts: [{ accountId: 'acc-x', text: 'hi', goal: ' Educate ' }] })
    expect(parsed).toMatchObject({ ok: true, specs: [{ accountId: 'acc-x', goal: 'Educate' }] })
  })

  it.each([[''], ['  '], [3]])('refuses goal %p', (goal) => {
    expect(parsePostEntries({ posts: [{ accountId: 'acc-x', goal }] })).toMatchObject({
      ok: false,
      code: 'invalid_body',
      param: 'posts[0].goal',
    })
  })
})
