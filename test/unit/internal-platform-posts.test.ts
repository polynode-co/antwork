/**
 * `fetchWorkspacePlatformPosts` (`src/lib/platforms/common/workspace-platform-posts.ts`)
 * behind the internal `workspace/[id]/platform-posts` route: MCP
 * `fetch_platform_posts`.
 *
 * `test/fixtures/platform-posts-contract.json` holds the accounts, what each
 * platform read answers, and the calls. `route` is this route's answer to
 * `request`, written here with `PLATFORM_POSTS_CONTRACT_WRITE=1`; the pytest
 * (`agent-service/tests/mcp/test_platform_posts_via_next.py`) requires the
 * tool fed `route` to answer `expected`, recorded through the old Python
 * merge. This file also requires the entries to be the Python's.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  args: Doc
  request: Doc | null
  expected: Doc
  route?: { status: number; body: Doc }
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/platform-posts-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  store: { social_accounts: Record<string, Doc> }
  platformPosts: Record<string, unknown[] | 'throw' | 'refuse'>
  cases: Case[]
}
const RECORD = process.env.PLATFORM_POSTS_CONTRACT_WRITE === '1'

type Filter = [string, unknown]
const query = (coll: string, filters: Filter[] = []): unknown => ({
  where: (f: string, _op: string, v: unknown) => query(coll, [...filters, [f, v]]),
  get: async () => {
    const docs = coll === 'social_accounts' ? fixture.store.social_accounts : {}
    return {
      docs: Object.keys(docs)
        .sort()
        .filter((id) => filters.every(([f, v]) => docs[id][f] === v))
        .map((id) => ({ id, data: () => docs[id] })),
    }
  },
})

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({ collection: (c: string) => query(c) }) }))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) => actor === 'u1' && wid === 'ws-a'),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/log', () => ({ log: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))
// The connect links a platform with no account hands over (`noConnectedAccount`).
jest.mock('@/lib/connections/connect-links', () => ({
  buildConnectLinks: jest.fn(async (_actor: string, wid: string) => {
    const accounts = Object.values(fixture.store.social_accounts).filter((a) => a.workspaceId === wid && a.isActive !== false)
    return {
      urls: { pinterest: 'https://antwork.io/connect/pinterest?token=t' },
      copyUrls: { pinterest: 'https://antwork.io/api/c/AbCdEfGhJkMn/pinterest' },
      alreadyConnected: [...new Set(accounts.map((a) => String(a.platform)))].sort(),
      comingSoon: {},
      expiresAt: '2026-10-23T15:15:00.000Z',
    }
  }),
}))
jest.mock('@/lib/platforms/common/fetch-platform-posts', () => ({
  ...jest.requireActual('@/lib/platforms/common/fetch-platform-posts'),
  fetchPlatformPosts: jest.fn(async ({ accountId, maxPosts }: { accountId: string; maxPosts: number }) => {
    const answer = fixture.platformPosts[accountId] ?? []
    if (answer === 'throw') throw new Error('platform down')
    if (answer === 'refuse') return { ok: false, reason: 'inactive', message: 'Account is not active' }
    return { ok: true, posts: JSON.parse(JSON.stringify(answer.slice(0, maxPosts))), cached: false }
  }),
}))

import { POST } from '@/app/api/internal/workspace/[workspaceId]/platform-posts/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { fetchPlatformPosts } from '@/lib/platforms/common/fetch-platform-posts'
import { reportServerError } from '@/lib/server-error-reporting'

const call = async (body: Doc, workspaceId = 'ws-a') => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await POST({ json: async () => body } as any, { params: Promise.resolve({ workspaceId }) })
  return { status: res.status, body: (await res.json()) as Doc }
}

beforeEach(() => jest.clearAllMocks())
afterAll(() => {
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})

const routed = fixture.cases.filter((c) => c.request)

describe('platform-posts contract fixture (the MCP tool calls)', () => {
  it.each(routed.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const answer = await call({ actorId: 'u1', ...c.request })
    // The entries and the total the old Python merge made, or its sentence.
    if (c.expected.error === 'no_connected_account') {
      // A platform with no account: get_post_context's answer, connect link included.
      expect(answer).toEqual({ status: 404, body: c.expected })
    } else if ('error' in c.expected) {
      expect(answer).toEqual({ status: 404, body: { error: 'no_connected_account', message: c.expected.error } })
    } else {
      expect(answer.body.accounts).toEqual(c.expected.accounts)
      expect(answer.body.totalPosts).toEqual(c.expected.totalPosts)
    }
    if (RECORD) {
      c.route = answer
      return
    }
    expect(answer).toEqual(c.route)
  })
})

describe('platform-posts route', () => {
  it('asks no platform for a LinkedIn profile or a dead token, and reports a read that threw', async () => {
    await call({ actorId: 'u1', maxPosts: 10 })
    const asked = (fetchPlatformPosts as jest.Mock).mock.calls.map(([a]) => a.accountId).sort()
    expect(asked).toEqual(['acc-fb-refused', 'acc-ig-throws', 'acc-li-org', 'acc-x'])
    expect(reportServerError).toHaveBeenCalledTimes(1)
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'platform_posts.fetch', { workspaceId: 'ws-a', platform: 'instagram' })
  })

  // #3426: undici's connect timeout to Meta filed an `$exception` per read.
  it('logs a platform that never answered instead of reporting it, and says so in the entry', async () => {
    const original = (fetchPlatformPosts as jest.Mock).getMockImplementation()
    ;(fetchPlatformPosts as jest.Mock).mockImplementation(async ({ accountId }: { accountId: string }) => {
      if (accountId === 'acc-ig-throws') {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } })
      }
      return { ok: true, posts: [], cached: false }
    })
    const { body } = await call({ actorId: 'u1', maxPosts: 10 })
    const entry = (body.accounts as Doc[]).find((a) => a.accountId === 'acc-ig-throws')
    expect(entry).toEqual(
      expect.objectContaining({
        posts: [],
        fetchError: { reason: 'platform_error', message: expect.stringContaining('did not answer in time') },
      }),
    )
    expect(reportServerError).not.toHaveBeenCalled()
    ;(fetchPlatformPosts as jest.Mock).mockImplementation(original)
  })

  it('says an X read the platform refused was not read, and when a kept read was made', async () => {
    const original = (fetchPlatformPosts as jest.Mock).getMockImplementation()
    ;(fetchPlatformPosts as jest.Mock).mockImplementation(async ({ accountId }: { accountId: string }) =>
      accountId === 'acc-x'
        ? { ok: false, reason: 'platform_error', status: 403, message: 'x did not return the account\'s posts (HTTP 403).' }
        : { ok: true, posts: [{ id: 'p' }], cached: true, fetchedAt: '2026-11-01T00:00:00.000Z' },
    )
    const { body } = await call({ actorId: 'u1', maxPosts: 10 })
    const byId = Object.fromEntries((body.accounts as Doc[]).map((a) => [a.accountId, a]))
    expect(byId['acc-x']).toEqual(
      expect.objectContaining({ posts: [], postCount: 0, fetchError: { reason: 'platform_error', message: expect.stringContaining('403') } }),
    )
    expect(byId['acc-li-org']).toEqual(expect.objectContaining({ postCount: 1, cachedAt: '2026-11-01T00:00:00.000Z' }))
    expect(byId['acc-li-org']).not.toHaveProperty('fetchError')
    expect(reportServerError).not.toHaveBeenCalled()
    ;(fetchPlatformPosts as jest.Mock).mockImplementation(original)
  })

  it('refuses a caller without the agent identity, an actor outside the workspace, and a bad body', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    expect((await call({ actorId: 'u1', maxPosts: 10 })).status).toBe(401)
    expect((await call({ actorId: 'u9', maxPosts: 10 })).status).toBe(403)
    expect((await call({ actorId: 'u1', maxPosts: 0 })).status).toBe(400)
    expect((await call({ actorId: 'u1', maxPosts: 5, platform: 3 })).status).toBe(400)
    expect(fetchPlatformPosts).not.toHaveBeenCalled()
  })
})
