import { NextRequest } from 'next/server'

/**
 * X bills every post a read returns, and `get_post_context` reads an account's
 * posts before every draft. The internal fetch-posts route keeps X reads for a
 * week in Firestore; other platforms are not billed per read and always fetch.
 */
const store = new Map<string, Record<string, unknown>>()
const accounts: Record<string, Record<string, unknown>> = {
  xacc: { workspaceId: 'ws1', platform: 'x', isActive: true, accessToken: 't' },
  liacc: { workspaceId: 'ws1', platform: 'linkedin', isActive: true, accessToken: 't' },
  otheracc: { workspaceId: 'ws2', platform: 'x', isActive: true, accessToken: 't' },
  offacc: { workspaceId: 'ws1', platform: 'linkedin', isActive: false },
}
function collection(name: string) {
  return {
    doc: (id: string) => ({
      get: async () => {
        const data = name === 'social_accounts' ? accounts[id] : store.get(`${name}/${id}`)
        return { id, exists: !!data, data: () => data }
      },
      set: async (data: Record<string, unknown>) => {
        store.set(`${name}/${id}`, data)
      },
    }),
  }
}
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({ collection })) }))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async () => undefined) }))
const fetchHistoricalPosts = jest.fn()
jest.mock('@/lib/platforms/common/post-fetchers', () => ({
  getFetcher: jest.fn(async () => ({ fetchHistoricalPosts })),
  getRefreshFn: jest.fn(async () => undefined),
}))

import { POST } from '@/app/api/internal/workspace/[workspaceId]/fetch-posts/route'

const call = (socialAccountId: string, platform: string, maxPosts: number) =>
  POST(
    new NextRequest('http://localhost/api/internal/workspace/ws1/fetch-posts', {
      method: 'POST',
      body: JSON.stringify({ socialAccountId, platform, maxPosts }),
    }),
    { params: Promise.resolve({ workspaceId: 'ws1' }) },
  )

const posts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, text: `post ${i}`, publishedAt: new Date('2026-10-01T00:00:00Z') }))

beforeEach(() => {
  store.clear()
  fetchHistoricalPosts.mockReset()
})

it('serves repeat X drafting reads from Firestore', async () => {
  fetchHistoricalPosts.mockResolvedValue(posts(15))
  expect((await (await call('xacc', 'x', 15)).json()).postCount).toBe(15)
  expect((await (await call('xacc', 'x', 15)).json()).postCount).toBe(15)
  expect((await (await call('xacc', 'x', 8)).json()).postCount).toBe(8)
  expect(fetchHistoricalPosts).toHaveBeenCalledTimes(1)
})

it('refetches when a draft asks for more than the cache holds', async () => {
  fetchHistoricalPosts.mockResolvedValueOnce(posts(8)).mockResolvedValueOnce(posts(15))
  await call('xacc', 'x', 8)
  expect((await (await call('xacc', 'x', 15)).json()).postCount).toBe(15)
  expect(fetchHistoricalPosts).toHaveBeenCalledTimes(2)
})

it('keeps a short account as a hit: it had no more to give', async () => {
  fetchHistoricalPosts.mockResolvedValue(posts(3))
  await call('xacc', 'x', 15)
  expect((await (await call('xacc', 'x', 15)).json()).postCount).toBe(3)
  expect(fetchHistoricalPosts).toHaveBeenCalledTimes(1)
})

it('refetches after a week', async () => {
  fetchHistoricalPosts.mockResolvedValue(posts(15))
  await call('xacc', 'x', 15)
  const doc = store.get('account_draft_posts/xacc')!
  doc.fetchedAt = Date.now() - 8 * 24 * 60 * 60 * 1000
  await call('xacc', 'x', 15)
  expect(fetchHistoricalPosts).toHaveBeenCalledTimes(2)
})

it('does not cache platforms that do not bill per read', async () => {
  fetchHistoricalPosts.mockResolvedValue(posts(15))
  await call('liacc', 'linkedin', 15)
  await call('liacc', 'linkedin', 15)
  expect(fetchHistoricalPosts).toHaveBeenCalledTimes(2)
  expect(store.size).toBe(0)
})

/** The answers the route gave before `fetchPlatformPosts` was lifted out of it. */
it.each([
  ['an unknown account', 'nope', 404, 'Social account not found'],
  ["another workspace's account", 'otheracc', 403, 'Account does not belong to workspace'],
  ['a disconnected account', 'offacc', 400, 'Account is inactive or has no token'],
])('answers %s as it always has', async (_label, id, status, error) => {
  const res = await call(id, 'linkedin', 5)
  expect(res.status).toBe(status)
  expect(await res.json()).toEqual({ error })
  expect(fetchHistoricalPosts).not.toHaveBeenCalled()
})

it('answers the posts as the platform returned them, serialized', async () => {
  fetchHistoricalPosts.mockResolvedValue([
    { id: 'a', text: 'hi', publishedAt: new Date('2026-10-01T00:00:00Z'), engagementMetrics: { likes: 2 }, mediaType: 'text', permalink: 'https://x/a' },
  ])
  expect(await (await call('liacc', 'linkedin', 5)).json()).toEqual({
    posts: [{ id: 'a', text: 'hi', publishedAt: '2026-10-01T00:00:00.000Z', engagementMetrics: { likes: 2 }, mediaType: 'text', permalink: 'https://x/a' }],
    postCount: 1,
  })
  expect(fetchHistoricalPosts).toHaveBeenCalledWith(expect.objectContaining({ id: 'liacc' }), { maxPosts: 5 })
})
