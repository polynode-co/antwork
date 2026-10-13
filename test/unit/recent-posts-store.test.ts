import type { SocialAccount, PlatformPost } from '@/types/database'

const docs = new Map<string, Record<string, unknown>>()
const set = jest.fn(async (path: string, data: Record<string, unknown>) => { docs.set(path, data) })
const collection = (name: string) => ({
  doc: (id: string) => ({
    get: async () => {
      const data = docs.get(`${name}/${id}`)
      return { exists: Boolean(data), id, data: () => data }
    },
    set: (data: Record<string, unknown>) => set(`${name}/${id}`, data),
  }),
})
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({ collection })) }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async () => 'token') }))
const fetchHistoricalPosts = jest.fn()
jest.mock('@/lib/platforms/common/post-fetchers', () => ({
  getRefreshFn: jest.fn(async () => undefined),
  getFetcher: jest.fn(async () => ({ fetchHistoricalPosts })),
}))

import { loadRecentPosts, refreshAfterMs, toRecentPosts } from '@/lib/platforms/recent-posts-store'

const NOW = new Date('2026-10-13T12:00:00Z').getTime()
const account = (platform: SocialAccount['platform'] = 'instagram') =>
  ({ id: 'acc1', workspaceId: 'ws1', platform, accountName: 'brand', isActive: true, accessToken: 't' }) as SocialAccount
const platformPost = (daysAgo: number, extra: Partial<PlatformPost> = {}): PlatformPost => ({
  id: `id${daysAgo}`,
  workspaceId: 'ws1',
  socialAccountId: 'acc1',
  platform: 'instagram',
  platformPostId: `pp${daysAgo}`,
  text: `caption ${daysAgo}`,
  publishedAt: new Date(NOW - daysAgo * 86_400_000),
  fetchedAt: new Date(NOW),
  engagementMetrics: { likes: daysAgo, comments: 1 },
  ...extra,
})

beforeEach(() => {
  docs.clear()
  set.mockClear()
  fetchHistoricalPosts.mockReset()
  docs.set('social_accounts/acc1', { ...account() })
})

it('maps a platform fetch to stored posts, dropping empty captions', () => {
  const posts = toRecentPosts([platformPost(1), platformPost(2, { text: '   ' })], NOW)
  expect(posts).toEqual([
    { platformPostId: 'pp1', text: 'caption 1', publishedAt: new Date(NOW - 86_400_000).toISOString(), likes: 1, comments: 1 },
  ])
})

it('fetches and caches when there is no snapshot', async () => {
  fetchHistoricalPosts.mockResolvedValue([platformPost(1), platformPost(3)])
  const posts = await loadRecentPosts(account(), NOW)
  expect(posts.map(p => p.platformPostId)).toEqual(['pp1', 'pp3'])
  expect(fetchHistoricalPosts).toHaveBeenCalledWith(expect.objectContaining({ id: 'acc1' }), { maxPosts: 50 })
  expect(docs.get('account_recent_posts/acc1')).toMatchObject({ workspaceId: 'ws1', platform: 'instagram', fetchedAt: NOW })
})

it('serves a fresh snapshot without calling the platform', async () => {
  docs.set('account_recent_posts/acc1', { posts: [{ platformPostId: 'old' }], fetchedAt: NOW - 60_000 })
  const posts = await loadRecentPosts(account(), NOW)
  expect(posts).toEqual([{ platformPostId: 'old' }])
  expect(fetchHistoricalPosts).not.toHaveBeenCalled()
})

it('refreshes X weekly and the rest daily', () => {
  expect(refreshAfterMs('x')).toBe(7 * 24 * 3_600_000)
  expect(refreshAfterMs('instagram')).toBe(24 * 3_600_000)
})

it('falls back to a stale snapshot when the fetch fails, and throws without one', async () => {
  fetchHistoricalPosts.mockRejectedValue(new Error('token expired'))
  docs.set('account_recent_posts/acc1', { posts: [{ platformPostId: 'stale' }], fetchedAt: NOW - 3 * 86_400_000 })
  await expect(loadRecentPosts(account(), NOW)).resolves.toEqual([{ platformPostId: 'stale' }])

  docs.delete('account_recent_posts/acc1')
  await expect(loadRecentPosts(account(), NOW)).rejects.toThrow('token expired')
  expect(set).not.toHaveBeenCalled()
})
