/**
 * `postContext` (`src/lib/posts/post-context.ts`) behind the internal
 * `post-context` route: MCP `get_post_context` once `CONTEXT_VIA_NEXT` is on.
 *
 * `test/fixtures/post-context-contract.json` holds a store, what each external
 * read answers (platform posts, the performance report, best times, Pinterest
 * boards, the daily-cap count, follower summaries) and the tool calls. `route`
 * is this route's answer, written here with `POST_CONTEXT_CONTRACT_WRITE=1`;
 * the pytest records the tool result through the old Python path on the same
 * store and answers (`expected`) and requires the tool fed `route` to equal it.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  workspaceId: string
  userId: string
  args: Doc
  request: Doc
  route?: { status: number; body: Doc }
}
const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/post-context-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  now: string
  store: Record<string, Record<string, Doc>>
  externals: {
    platformPosts: Record<string, Doc[] | 'fail'>
    bestTimes: Record<string, Doc>
    boards: Record<string, Doc[] | { error: true; reconnect: boolean }>
    counts: Record<string, number | null>
    followers: Record<string, Doc>
    report: Doc
  }
  cases: Case[]
}
const RECORD = process.env.POST_CONTEXT_CONTRACT_WRITE === '1'
const ext = fixture.externals

class FakeTs {
  constructor(readonly iso: string) {}
  get nanoseconds() {
    const frac = this.iso.match(/\.(\d+)Z$/)?.[1] ?? ''
    return Number((frac + '000000000').slice(0, 9))
  }
  toDate() {
    return new Date(Date.parse(this.iso))
  }
  toMillis() {
    return Date.parse(this.iso)
  }
}
const decode = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(decode)
  if (value && typeof value === 'object') {
    const o = value as Doc
    if (Object.keys(o).length === 1 && typeof o.__ts === 'string') return new FakeTs(o.__ts)
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decode(v)]))
  }
  return value
}
let store: Record<string, Record<string, Doc>>

function query(coll: string, filters: Array<[string, unknown]> = [], ordered?: string, limit?: number): unknown {
  return {
    where: (f: string, op: string, v: unknown) => {
      if (op !== '==') throw new Error(`op ${op}`)
      return query(coll, [...filters, [f, v]], ordered, limit)
    },
    orderBy: (f: string) => query(coll, filters, f, limit),
    limit: (n: number) => query(coll, filters, ordered, n),
    get: async () => {
      let ids = Object.keys(store[coll] ?? {})
        .sort()
        .filter((id) => filters.every(([f, v]) => store[coll][id][f] === v))
      if (ordered) {
        ids = ids.filter((id) => store[coll][id][ordered] instanceof FakeTs)
        ids.sort((a, b) => (store[coll][b][ordered] as FakeTs).toMillis() - (store[coll][a][ordered] as FakeTs).toMillis())
      }
      if (limit !== undefined) ids = ids.slice(0, limit)
      return { docs: ids.map((id) => ({ id, data: () => store[coll][id] })) }
    },
  }
}

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) => actor !== 'stranger' && !!wid),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{"error":"x"}', { status: 500 })),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (coll: string) => ({
      ...(query(coll) as object),
      doc: (id: string) => ({
        get: async () => ({ id, exists: id in (store[coll] ?? {}), data: () => store[coll]?.[id] }),
      }),
    }),
  }),
}))
jest.mock('@/lib/platforms/common/fetch-platform-posts', () => ({
  ...jest.requireActual('@/lib/platforms/common/fetch-platform-posts'),
  fetchPlatformPosts: jest.fn(async ({ accountId, maxPosts }: { accountId: string; maxPosts: number }) => {
    const posts = ext.platformPosts[accountId]
    if (posts === 'fail' || posts === undefined) throw new Error('platform down')
    return { ok: true, posts: posts.slice(0, maxPosts), cached: false }
  }),
}))
jest.mock('@/lib/metrics/performance', () => ({ buildWorkspacePerformance: jest.fn(async () => structuredClone(ext.report)) }))
jest.mock('@/lib/best-times/server', () => ({
  bestTimesFor: jest.fn(async (_wid: string, account: { id: string }) => {
    if (!ext.bestTimes[account.id]) return { platform: 'x', timezone: 'UTC', basedOnPosts: 0, basis: 'common', hours: [], days: [], top: [] }
    return structuredClone(ext.bestTimes[account.id])
  }),
}))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async (account: { id: string }) => `tok-${account.id}`) }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/boards', () => {
  const actual = jest.requireActual('@/lib/platforms/pinterest/boards')
  return {
    ...actual,
    listPinterestBoards: jest.fn(async (token: string) => {
      const boards = ext.boards[token.replace(/^tok-/, '')]
      if (!boards || !Array.isArray(boards)) throw new actual.PinterestBoardsLookupError(401, '{}')
      return structuredClone(boards)
    }),
  }
})
jest.mock('@/lib/posts/daily-cap', () => {
  const actual = jest.requireActual('@/lib/posts/daily-cap')
  const count = async (accountId: string) => (accountId in ext.counts ? ext.counts[accountId] : 0)
  return {
    ...actual,
    countRecentPublishes: jest.fn(count),
    // The fixtures schedule nothing ahead, so the reading is the published count.
    dailyCapForTier: jest.fn(async (account: { id: string; platform: string; workspaceId?: string }, tier: 'free' | 'paid') => {
      const limit = actual.DAILY_POST_CAPS[tier][account.platform]
      if (!limit) return null
      const used = await count(account.id)
      const cap: Record<string, unknown> = { limit, windowHours: 24, tier }
      if (used !== null) {
        cap.publishedLast24h = used
        if (account.workspaceId) cap.scheduledNext24h = 0
        cap.remaining = Math.max(limit - used, 0)
      }
      return cap
    }),
    // Room left reads as now; the read it makes on a gap or a full day is `posting-capacity.test.ts`'s.
    postingCapacity: jest.fn(async ({ remaining }: { remaining: number }) => ({
      postsLeftToday: remaining,
      nextFreeAt: remaining > 0 ? new Date(Math.ceil(Date.now() / 60_000) * 60_000).toISOString() : null,
    })),
  }
})
jest.mock('@/lib/connections/connect-links', () => ({
  buildConnectLinks: jest.fn(async (_userId: string, workspaceId: string) => {
    const platforms = ['linkedin', 'x', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest', 'bluesky']
    const connected = [
      ...new Set(
        Object.values(store.social_accounts ?? {})
          .filter((a) => a.workspaceId === workspaceId && a.isActive)
          .map((a) => String(a.platform)),
      ),
    ].sort()
    return {
      urls: Object.fromEntries(platforms.map((p) => [p, `https://antwork.io/connect/${p}?token=t`])),
      alreadyConnected: connected,
      notConnected: platforms.filter((p) => !connected.includes(p)).sort(),
      comingSoon: {},
      requirements: {},
      expiresAt: '2026-10-23T15:15:00.000Z',
      accounts: [],
    }
  }),
}))
jest.mock('@/lib/workspaces/agent-workspace-reads', () => ({
  ...jest.requireActual('@/lib/workspaces/agent-workspace-reads'),
  followerSummariesForAgent: jest.fn(async (ids: string[]) =>
    Object.fromEntries(ids.filter((id) => ext.followers[id]).map((id) => [id, ext.followers[id]])),
  ),
}))

import { POST } from '@/app/api/internal/workspace/[workspaceId]/post-context/route'
import { resetPostContextCaches } from '@/lib/posts/post-context'
import { buildWorkspacePerformance } from '@/lib/metrics/performance'
import { fetchPlatformPosts } from '@/lib/platforms/common/fetch-platform-posts'

const call = (workspaceId: string, body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body } as any, { params: Promise.resolve({ workspaceId }) })

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse(fixture.now)))
afterAll(() => {
  jest.restoreAllMocks()
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})
beforeEach(() => {
  store = decode(structuredClone(fixture.store)) as typeof store
  resetPostContextCaches()
})

describe('post-context contract fixture (the MCP tool calls)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_n, c) => {
    const res = await call(c.workspaceId, { actorId: c.userId, ...c.request })
    const answer = { status: res.status, body: (await res.json()) as Doc }
    if (RECORD) {
      c.route = answer
      return
    }
    expect(answer).toEqual(c.route)
  })
})

describe('post-context route', () => {
  it.each([[{}], [{ actorId: 'u1', platform: 3 }], [{ actorId: 'u1', accountIds: 'x' }]])('refuses %j', async (body) => {
    expect((await call('ws-1', body)).status).toBe(400)
  })

  it('refuses a non-member', async () => {
    expect((await call('ws-1', { actorId: 'stranger', accountId: 'ig-1' })).status).toBe(403)
  })

  it('builds the performance report over 90 days, and keeps it for an hour', async () => {
    const build = buildWorkspacePerformance as jest.Mock
    build.mockClear()
    await call('ws-1', { actorId: 'u1', accountId: 'ig-1' })
    await call('ws-1', { actorId: 'u1', accountId: 'li-org' })
    expect(build).toHaveBeenCalledTimes(1)
    const [, q] = build.mock.calls[0]
    expect(q.limit).toBe(200)
    expect(q.from.toISOString()).toBe('2026-07-26T00:00:00.000Z')
  })

  it('reuses fetched posts for five minutes when there are enough', async () => {
    const fetch = fetchPlatformPosts as jest.Mock
    fetch.mockClear()
    await call('ws-1', { actorId: 'u1', accountId: 'li-org' })
    await call('ws-1', { actorId: 'u1', accountIds: ['li-org'] })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('media-first networks', () => {
  // Without it, an AI on Instagram or YouTube can read the account "before
  // drafting a first post" and never call create_post.
  it('says what the network needs and that a caption-only draft still saves', async () => {
    const body = ((await (await call('ws-1', { actorId: 'u1', accountId: 'ig-1' })).json()) as Doc).result as Doc
    const media = (body.account as Doc).media as Doc
    expect(media.requires).toBe('image or video')
    expect(String(media.whenNoFileYet)).toMatch(/create_post still saves the caption as a draft/)
  })

  it('stays out of networks that publish text', async () => {
    const body = ((await (await call('ws-1', { actorId: 'u1', accountId: 'li-org' })).json()) as Doc).result as Doc
    expect((body.account as Doc).media).toBeUndefined()
  })
})
