/**
 * X bills every post a read returns, and `get_post_context` reads an account's
 * posts before every draft. `fetchPlatformPosts` (behind MCP's
 * fetch_platform_posts and get_post_context, and the REST API's read) keeps X
 * reads for a week in Firestore; other platforms are not billed per read and
 * always fetch.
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
      delete: async () => {
        store.delete(`${name}/${id}`)
      },
    }),
  }
}
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({ collection })) }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async () => undefined) }))
const fetchHistoricalPosts = jest.fn()
jest.mock('@/lib/platforms/common/post-fetchers', () => ({
  getFetcher: jest.fn(async () => ({ fetchHistoricalPosts })),
  getRefreshFn: jest.fn(async () => undefined),
}))

import { dropDraftPostsCache, fetchPlatformPosts } from '@/lib/platforms/common/fetch-platform-posts'
import { PlatformReadError } from '@/lib/platforms/common/platform-read-error'

const call = (accountId: string, platform: string, maxPosts: number) =>
  fetchPlatformPosts({ workspaceId: 'ws1', accountId, platform, maxPosts })
const count = async (p: ReturnType<typeof call>) => {
  const outcome = await p
  return outcome.ok ? outcome.posts.length : -1
}

const posts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, text: `post ${i}`, publishedAt: new Date('2026-10-01T00:00:00Z') }))

beforeEach(() => {
  store.clear()
  fetchHistoricalPosts.mockReset()
})

it('serves repeat X drafting reads from Firestore', async () => {
  fetchHistoricalPosts.mockResolvedValue(posts(15))
  expect(await count(call('xacc', 'x', 15))).toBe(15)
  expect(await count(call('xacc', 'x', 15))).toBe(15)
  expect(await count(call('xacc', 'x', 8))).toBe(8)
  expect(fetchHistoricalPosts).toHaveBeenCalledTimes(1)
})

it('refetches when a draft asks for more than the cache holds', async () => {
  fetchHistoricalPosts.mockResolvedValueOnce(posts(8)).mockResolvedValueOnce(posts(15))
  await call('xacc', 'x', 8)
  expect(await count(call('xacc', 'x', 15))).toBe(15)
  expect(fetchHistoricalPosts).toHaveBeenCalledTimes(2)
})

it('keeps a short account as a hit: it had no more to give', async () => {
  fetchHistoricalPosts.mockResolvedValue(posts(3))
  await call('xacc', 'x', 15)
  expect(await count(call('xacc', 'x', 15))).toBe(3)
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

it.each([
  ['an unknown account', 'nope', 'account_not_found', 'Social account not found'],
  ["another workspace's account", 'otheracc', 'wrong_workspace', 'Account does not belong to workspace'],
  ['a disconnected account', 'offacc', 'inactive', 'Account is inactive or has no token'],
])('refuses %s without asking the platform', async (_label, id, reason, message) => {
  expect(await call(id, 'linkedin', 5)).toEqual({ ok: false, reason, message })
  expect(fetchHistoricalPosts).not.toHaveBeenCalled()
})

it('answers the posts as the platform returned them, serialized', async () => {
  fetchHistoricalPosts.mockResolvedValue([
    { id: 'a', text: 'hi', publishedAt: new Date('2026-10-01T00:00:00Z'), engagementMetrics: { likes: 2 }, mediaType: 'text', permalink: 'https://x/a' },
  ])
  expect(await call('liacc', 'linkedin', 5)).toEqual({
    ok: true,
    cached: false,
    posts: [{ id: 'a', text: 'hi', publishedAt: '2026-10-01T00:00:00.000Z', engagementMetrics: { likes: 2 }, mediaType: 'text', permalink: 'https://x/a' }],
  })
  expect(fetchHistoricalPosts).toHaveBeenCalledWith(expect.objectContaining({ id: 'liacc' }), { maxPosts: 5 })
})

// An empty read kept from a time X refused the call would read back as empty
// even after the account has published.

it('never keeps an empty X read: the next call asks X again', async () => {
  fetchHistoricalPosts.mockResolvedValueOnce([]).mockResolvedValueOnce(posts(4))
  expect(await count(call('xacc', 'x', 10))).toBe(0)
  expect(store.has('account_draft_posts/xacc')).toBe(false)
  expect(await count(call('xacc', 'x', 10))).toBe(4)
  expect(fetchHistoricalPosts).toHaveBeenCalledTimes(2)
})

it('ignores an empty read kept before this rule', async () => {
  store.set('account_draft_posts/xacc', { posts: [], requested: 10, fetchedAt: Date.now() })
  fetchHistoricalPosts.mockResolvedValue(posts(3))
  expect(await count(call('xacc', 'x', 10))).toBe(3)
})

it('answers a refused read as platform_error, not as no posts, and keeps nothing', async () => {
  fetchHistoricalPosts.mockRejectedValue(new PlatformReadError('x', 403, 'spend cap'))
  const outcome = await call('xacc', 'x', 10)
  expect(outcome).toEqual(expect.objectContaining({ ok: false, reason: 'platform_error', status: 403 }))
  expect(store.has('account_draft_posts/xacc')).toBe(false)
})

it('still throws an error that is not the platform refusing', async () => {
  fetchHistoricalPosts.mockRejectedValue(new Error('bug'))
  await expect(call('xacc', 'x', 10)).rejects.toThrow('bug')
})

it('says when a kept read was made', async () => {
  fetchHistoricalPosts.mockResolvedValue(posts(5))
  await call('xacc', 'x', 5)
  const outcome = await call('xacc', 'x', 5)
  expect(outcome).toEqual(expect.objectContaining({ ok: true, cached: true, fetchedAt: expect.stringMatching(/^\d{4}-/) }))
})

it('drops the kept X read when Antwork publishes to the account', async () => {
  fetchHistoricalPosts.mockResolvedValue(posts(5))
  await call('xacc', 'x', 5)
  await dropDraftPostsCache('xacc', 'x')
  expect(store.has('account_draft_posts/xacc')).toBe(false)
  await dropDraftPostsCache('liacc', 'linkedin') // nothing kept, nothing to do
})
