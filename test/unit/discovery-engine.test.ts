/**
 * The discovery engine behind MCP `fetch_platform_posts(source=search|account)`
 * and `platform-posts:fetch` with `source`: Free is refused with the upgrade
 * link, networks with no read path answer `unsupported` and spend nothing, a
 * repeat read comes from the day's cache, and uncached X reads stop at the
 * owner's weekly ceiling.
 */
const store = new Map<string, Record<string, unknown>>()
const accounts: Record<string, Record<string, unknown>> = {
  xacc: { workspaceId: 'ws1', platform: 'x', isActive: true, accessToken: 't' },
  bsky: { workspaceId: 'ws1', platform: 'bluesky', isActive: true, accessToken: 't' },
}
function doc(name: string, id: string) {
  return {
    id,
    get: async () => {
      const data = name === 'social_accounts' ? accounts[id] : name === 'workspaces' ? { ownerId: 'owner1' } : store.get(`${name}/${id}`)
      return { id, exists: !!data, data: () => data }
    },
    set: async (data: Record<string, unknown>) => {
      store.set(`${name}/${id}`, data)
    },
    __path: `${name}/${id}`,
  }
}
const db = {
  collection: (name: string) => ({ doc: (id: string) => doc(name, id) }),
  runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
    fn({
      get: (ref: ReturnType<typeof doc>) => ref.get(),
      set: (ref: ReturnType<typeof doc>, data: Record<string, unknown>) => store.set(ref.__path, data),
    }),
}
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => db) }))

let paid = true
jest.mock('@/lib/billing/analytics-access', () => ({ ownerHasDiscovery: jest.fn(async () => paid) }))
jest.mock('@/lib/workspaces/agent-workspace-reads', () => ({
  workspaceSocialAccountsForAgent: jest.fn(async () => [
    { id: 'xacc', platform: 'x', tokenHealthStatus: 'healthy' },
    { id: 'bsky', platform: 'bluesky', tokenHealthStatus: 'healthy' },
  ]),
}))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn() } }))

const discoverX = jest.fn()
const discoverBluesky = jest.fn()
jest.mock('@/lib/platforms/discovery/x', () => ({ discoverX: (...a: unknown[]) => discoverX(...a) }))
jest.mock('@/lib/platforms/discovery/bluesky', () => ({ discoverBluesky: (...a: unknown[]) => discoverBluesky(...a) }))
jest.mock('@/lib/platforms/discovery/youtube', () => ({ discoverYouTube: jest.fn() }))
jest.mock('@/lib/platforms/discovery/mastodon', () => ({ discoverMastodon: jest.fn() }))

import { discoverPlatformPosts } from '@/lib/platforms/discovery'
import { X_DISCOVERY_WEEKLY_READS, isoWeekKey, nextIsoWeekStart, readDiscoveryCache } from '@/lib/platforms/discovery/store'
import { DiscoveryPlatformError } from '@/lib/platforms/discovery/types'

const raw = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    text: `post ${i}`,
    url: null,
    author: { handle: `@a${i}`, followers: 100 },
    publishedAt: new Date().toISOString(),
    format: 'text' as const,
    metrics: { likes: i },
  }))

const search = (platform: string, query: string, extra: Record<string, unknown> = {}) =>
  discoverPlatformPosts({ workspaceId: 'ws1', platform, source: 'search', query, ...extra })

beforeEach(() => {
  store.clear()
  paid = true
  discoverX.mockReset().mockResolvedValue(raw(10))
  discoverBluesky.mockReset().mockResolvedValue(raw(30))
})

it('refuses Free with the upgrade link and reads nothing', async () => {
  paid = false
  const outcome = await search('x', 'ai agents')
  expect(outcome).toMatchObject({ ok: false, code: 'discovery_requires_upgrade', status: 402 })
  if (outcome.ok) throw new Error('unreachable')
  expect(outcome.upgradeUrl).toContain('/billing?ref=mcp_discovery')
  expect(outcome.userMessage).toContain('Free')
  expect(discoverX).not.toHaveBeenCalled()
})

it('answers unsupported with the paste-it-in hint for networks with no read path', async () => {
  for (const platform of ['linkedin', 'tiktok', 'threads']) {
    const outcome = await search(platform, 'ai')
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) continue
    expect(outcome.result).toMatchObject({ unsupported: true, posts: [], postCount: 0 })
    expect(outcome.result.unsupportedReason).toMatch(/paste/)
    expect(outcome.result.unsupportedReason).not.toMatch(/—/)
  }
  expect(discoverX).not.toHaveBeenCalled()
})

it('requires a query for a search and a handle for an account read', async () => {
  expect(await search('x', '  ')).toMatchObject({ ok: false, code: 'invalid_arguments' })
  expect(await discoverPlatformPosts({ workspaceId: 'ws1', platform: 'x', source: 'account' })).toMatchObject({
    ok: false,
    code: 'invalid_arguments',
  })
})

it('returns ranked posts, then serves the same read from the day cache', async () => {
  const first = await search('bluesky', '#BuildInPublic', { limit: 5 })
  expect(first.ok && first.result.cached).toBe(false)
  expect(first.ok && first.result.posts.map((p) => p.id)).toEqual(['p29', 'p28', 'p27', 'p26', 'p25'])
  expect(first.ok && first.result.accountId).toBe('bsky')

  const again = await search('bluesky', '#buildinpublic', { limit: 8 })
  expect(again.ok && again.result.cached).toBe(true)
  expect(again.ok && again.result.postCount).toBe(8)
  expect(discoverBluesky).toHaveBeenCalledTimes(1)
})

it('misses the cache once it has expired', async () => {
  await search('bluesky', 'ai')
  const [key] = [...store.keys()].filter((k) => k.startsWith('discovery_cache/'))
  const docId = key.split('/')[1]
  expect(await readDiscoveryCache(docId, 5)).not.toBeNull()
  expect(await readDiscoveryCache(docId, 5, Date.now() + 25 * 60 * 60 * 1000)).toBeNull()
})

it('a wider X read than the cached one goes back to X, a narrower one does not', async () => {
  await search('x', 'ai', { limit: 10 })
  await search('x', 'ai', { limit: 4 })
  expect(discoverX).toHaveBeenCalledTimes(1)
  discoverX.mockResolvedValue(raw(25))
  await search('x', 'ai', { limit: 25 })
  expect(discoverX).toHaveBeenCalledTimes(2)
})

it('stops uncached X reads at the weekly ceiling, cached ones still answer', async () => {
  for (let i = 0; i < X_DISCOVERY_WEEKLY_READS; i++) {
    expect((await search('x', `topic ${i}`)).ok).toBe(true)
  }
  const over = await search('x', 'one more')
  expect(over).toMatchObject({ ok: false, code: 'discovery_x_weekly_limit', status: 429 })
  expect(discoverX).toHaveBeenCalledTimes(X_DISCOVERY_WEEKLY_READS)
  expect((await search('x', 'topic 0')).ok).toBe(true)
  // Bluesky has no weekly ceiling.
  expect((await search('bluesky', 'one more')).ok).toBe(true)
})

it('caps X search to its 7-day window and says so', async () => {
  const outcome = await search('x', 'ai', { sinceDays: 30 })
  expect(outcome.ok && outcome.result.sinceDays).toBe(7)
  expect(outcome.ok && outcome.result.note).toMatch(/7 days/)
})

it('turns a network refusal into a code the AI relays', async () => {
  discoverBluesky.mockRejectedValue(new DiscoveryPlatformError('bluesky', 'not_found', 400, 'Profile not found'))
  const outcome = await discoverPlatformPosts({ workspaceId: 'ws1', platform: 'bluesky', source: 'account', handle: '@nobody.bsky.social' })
  expect(outcome).toMatchObject({ ok: false, code: 'creator_not_found', status: 404 })
})

it('refuses an account id that is not a healthy account on the platform', async () => {
  expect(await search('x', 'ai', { accountId: 'bsky' })).toMatchObject({ ok: false, code: 'no_connected_account' })
})

it('rethrows a failure that is ours', async () => {
  discoverX.mockRejectedValue(new TypeError('boom'))
  await expect(search('x', 'ai')).rejects.toThrow('boom')
})

describe('weeks', () => {
  it('keys ISO weeks in UTC and resets on Monday', () => {
    expect(isoWeekKey(new Date('2026-11-06T12:00:00Z'))).toBe('2026-W45')
    expect(isoWeekKey(new Date('2027-01-01T00:00:00Z'))).toBe('2026-W53')
    expect(nextIsoWeekStart(new Date('2026-11-06T12:00:00Z')).toISOString()).toBe('2026-11-09T00:00:00.000Z')
    expect(nextIsoWeekStart(new Date('2026-11-09T00:00:00Z')).toISOString()).toBe('2026-11-16T00:00:00.000Z')
  })
})
