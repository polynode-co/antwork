/**
 * #3366: own-post reads page back past the newest 25 on Instagram and TikTok.
 *
 * The real Instagram and TikTok fetchers run against a stubbed `fetch`, under
 * the real `fetchPlatformPosts`, so each door is tested end to end: MCP's
 * `fetch_platform_posts` (`fetchWorkspacePlatformPosts` behind the internal
 * platform-posts route) and `POST /api/v1/accounts/{id}/platform-posts:fetch`.
 * Covered: a second page on each network, the last page (no cursor), a network
 * that does not page, and cursors that are not this account's.
 */
import { NextRequest } from 'next/server'

type Doc = Record<string, unknown>
const accounts: Record<string, Doc> = {
  'acc-ig': { workspaceId: 'ws-1', platform: 'instagram', loginType: 'instagram_business_login', accountId: 'ig-user', accountHandle: 'brand', accountName: 'Brand', isActive: true, accessToken: 'ig-token' },
  'acc-tt': { workspaceId: 'ws-1', platform: 'tiktok', accountHandle: 'brand', accountName: 'Brand', isActive: true, accessToken: 'tt-token' },
  'acc-fb': { workspaceId: 'ws-1', platform: 'facebook', accountId: 'page-1', accountHandle: 'brand', accountName: 'Brand', isActive: true, accessToken: 'fb-token' },
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = name === 'social_accounts' ? accounts[id] : undefined
          return { id, exists: !!data, data: () => data }
        },
        set: async () => undefined,
      }),
    }),
  }),
}))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/instagram/token', () => ({ isInstagramTokenExpired: () => false, refreshInstagramToken: jest.fn() }))
jest.mock('@/lib/platforms/tiktok/token', () => ({ refreshTikTokToken: jest.fn() }))
jest.mock('@/lib/utils', () => ({ ...jest.requireActual('@/lib/utils'), sleep: jest.fn(async () => undefined) }))
const facebookPosts = jest.fn()
jest.mock('@/lib/platforms/common/post-fetchers', () => ({
  getRefreshFn: jest.fn(async () => undefined),
  getFetcher: jest.fn(async (platform: string) => {
    if (platform === 'instagram') return jest.requireActual('@/lib/platforms/instagram/fetcher')
    if (platform === 'tiktok') return jest.requireActual('@/lib/platforms/tiktok/fetcher')
    return { fetchHistoricalPosts: facebookPosts }
  }),
}))
jest.mock('@/lib/workspaces/agent-workspace-reads', () => ({
  workspaceSocialAccountsForAgent: jest.fn(async () => Object.entries(accounts).map(([id, a]) => ({ id, ...a }))),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async (actor?: string, wid?: string) => actor === 'user-1' && wid === 'ws-1'),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))

import { decodePostsCursor, encodePostsCursor, fetchPlatformPosts } from '@/lib/platforms/common/fetch-platform-posts'
import { ACCOUNT_READ_TIMEOUT_MS, fetchWorkspacePlatformPosts } from '@/lib/platforms/common/workspace-platform-posts'
import { POST as internalRoute } from '@/app/api/internal/workspace/[workspaceId]/platform-posts/route'
import { POST as restRoute } from '@/app/api/v1/accounts/[accountId]/platform-posts:fetch/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'

// ── The networks, as their APIs answer ──────────────────────────────────────

/** Instagram's media edge: 30 posts, `after` cursors `c<offset>`, `paging.next` while more remain. */
const IG_TOTAL = 30
function instagramPage(url: URL): Doc {
  const offset = Number((url.searchParams.get('after') ?? 'c0').slice(1))
  const limit = Number(url.searchParams.get('limit'))
  const end = Math.min(IG_TOTAL, offset + limit)
  const data = Array.from({ length: end - offset }, (_, i) => ({
    id: `ig${offset + i}`,
    caption: `instagram post ${offset + i}`,
    timestamp: '2026-10-01T00:00:00+0000',
    media_type: 'IMAGE',
    permalink: `https://instagram.com/p/ig${offset + i}`,
    media_url: `https://cdn.instagram.com/ig${offset + i}.jpg`,
  }))
  return { data, paging: { cursors: { after: `c${end}` }, ...(end < IG_TOTAL ? { next: 'https://graph.instagram.com/next' } : {}) } }
}

/** TikTok's List Videos: 27 videos, `cursor` an offset, `has_more` while more remain. */
const TT_TOTAL = 27
function tiktokPage(body: { max_count: number; cursor?: number }): Doc {
  const offset = body.cursor ?? 0
  const end = Math.min(TT_TOTAL, offset + body.max_count)
  const videos = Array.from({ length: end - offset }, (_, i) => ({
    id: `tt${offset + i}`,
    video_description: `tiktok video ${offset + i}`,
    create_time: 1790000000 - (offset + i),
    share_url: `https://tiktok.com/@brand/video/tt${offset + i}`,
  }))
  return { data: { videos, cursor: end, has_more: end < TT_TOTAL }, error: { code: 'ok' } }
}

const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  facebookPosts.mockReset().mockResolvedValue([{ id: '', text: 'facebook post', publishedAt: new Date('2026-10-01T00:00:00Z') }])
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.hostname === 'graph.instagram.com') {
      calls.push(`ig after=${url.searchParams.get('after')} limit=${url.searchParams.get('limit')}`)
      return new Response(JSON.stringify(instagramPage(url)), { status: 200 })
    }
    if (url.hostname === 'open.tiktokapis.com') {
      const body = JSON.parse(String(init?.body))
      calls.push(`tt cursor=${body.cursor} max=${body.max_count}`)
      return new Response(JSON.stringify(tiktokPage(body)), { status: 200 })
    }
    throw new Error(`unexpected fetch ${url}`)
  }) as typeof fetch
})

const read = (accountId: string, maxPosts: number, cursor?: string) =>
  fetchPlatformPosts({ workspaceId: 'ws-1', accountId, platform: String(accounts[accountId].platform), maxPosts, ...(cursor ? { cursor } : {}) })
const texts = (posts: unknown[]) => posts.map((p) => (p as Doc).text)

describe('fetchPlatformPosts paging', () => {
  it('Instagram: the first page carries a cursor, the second page starts after it, the last has none', async () => {
    const first = await read('acc-ig', 25)
    if (!first.ok) throw new Error('first read failed')
    expect(first.posts).toHaveLength(25)
    expect(first.nextCursor).toBeDefined()
    expect(decodePostsCursor(first.nextCursor!)).toEqual({ accountId: 'acc-ig', platform: 'instagram', cursor: 'c25' })
    // Same per-post fields as before, `mediaUrls` included.
    expect(first.posts[0]).toMatchObject({ text: 'instagram post 0', permalink: 'https://instagram.com/p/ig0', mediaUrls: ['https://cdn.instagram.com/ig0.jpg'] })

    const second = await read('acc-ig', 25, first.nextCursor)
    if (!second.ok) throw new Error('second read failed')
    expect(texts(second.posts)).toEqual(['instagram post 25', 'instagram post 26', 'instagram post 27', 'instagram post 28', 'instagram post 29'])
    expect(second.nextCursor).toBeUndefined()
    expect(calls).toEqual(['ig after=null limit=25', 'ig after=c25 limit=25'])
  })

  it('TikTok: the first page carries a cursor, the second page starts after it, the last has none', async () => {
    const first = await read('acc-tt', 25)
    if (!first.ok) throw new Error('first read failed')
    expect(first.posts).toHaveLength(25)
    expect(decodePostsCursor(first.nextCursor!)).toEqual({ accountId: 'acc-tt', platform: 'tiktok', cursor: '25' })

    const second = await read('acc-tt', 25, first.nextCursor)
    if (!second.ok) throw new Error('second read failed')
    expect(texts(second.posts)).toEqual(['tiktok video 25', 'tiktok video 26'])
    expect(second.nextCursor).toBeUndefined()
    // TikTok pages hold 20 at most.
    expect(calls).toEqual(['tt cursor=undefined max=20', 'tt cursor=20 max=5', 'tt cursor=25 max=20'])
  })

  it('a network that does not page answers its newest posts with no cursor', async () => {
    const outcome = await read('acc-fb', 25)
    expect(outcome).toEqual({ ok: true, cached: false, posts: [expect.objectContaining({ text: 'facebook post' })] })
    expect(facebookPosts).toHaveBeenCalledWith(expect.objectContaining({ id: 'acc-fb' }), { maxPosts: 25 })
  })

  it("refuses a cursor that is not this account's, before reading anything", async () => {
    const refused = { ok: false, reason: 'invalid_cursor' }
    expect(await read('acc-ig', 10, 'garbage')).toMatchObject(refused)
    // Another account's cursor.
    expect(await read('acc-ig', 10, encodePostsCursor('acc-tt', 'tiktok', '25'))).toMatchObject(refused)
    // A network that does not page has no cursor to give.
    expect(await read('acc-fb', 10, encodePostsCursor('acc-fb', 'facebook', 'x'))).toMatchObject(refused)
    expect(global.fetch).not.toHaveBeenCalled()
    expect(facebookPosts).not.toHaveBeenCalled()
  })
})

describe('MCP: fetchWorkspacePlatformPosts and the internal route', () => {
  const route = (body: Doc) =>
    internalRoute(
      new NextRequest('https://app.internal/api/internal/workspace/ws-1/platform-posts', { method: 'POST', body: JSON.stringify(body) }),
      { params: Promise.resolve({ workspaceId: 'ws-1' }) },
    )

  it('gives each paging account its nextCursor, and a cursor alone reads that account’s next page', async () => {
    const all = await fetchWorkspacePlatformPosts('ws-1', { maxPosts: 25, actorId: 'user-1' })
    if (!all.ok) throw new Error('read failed')
    const byId = Object.fromEntries(all.entries.map((e) => [e.accountId, e]))
    expect(byId['acc-ig'].nextCursor).toBeDefined()
    expect(byId['acc-tt'].nextCursor).toBeDefined()
    expect(byId['acc-fb']).not.toHaveProperty('nextCursor')

    const res = await route({ actorId: 'user-1', maxPosts: 25, cursor: byId['acc-tt'].nextCursor })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.accounts).toHaveLength(1)
    expect(body.accounts[0]).toMatchObject({ accountId: 'acc-tt', platform: 'tiktok', postCount: 2 })
    expect(body.accounts[0]).not.toHaveProperty('nextCursor')
    expect(body.totalPosts).toBe(2)
  })

  it('answers 400 invalid_cursor for a bad cursor, or one sent with another account or platform', async () => {
    const igCursor = encodePostsCursor('acc-ig', 'instagram', 'c25')
    for (const body of [
      { cursor: 'not-a-cursor' },
      { cursor: igCursor, accountId: 'acc-tt' },
      { cursor: igCursor, platform: 'tiktok' },
    ]) {
      const res = await route({ actorId: 'user-1', maxPosts: 10, ...body })
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ error: 'invalid_cursor' })
    }
    expect((await route({ actorId: 'user-1', maxPosts: 10, cursor: 5 })).status).toBe(400)
    expect(global.fetch).not.toHaveBeenCalled()
  })
})

describe('a network that is slow to answer (#518)', () => {
  let now: number
  let clock: jest.SpyInstance
  beforeEach(() => {
    now = 1_790_000_000_000
    clock = jest.spyOn(Date, 'now').mockImplementation(() => now)
  })
  afterEach(() => {
    clock.mockRestore()
    jest.useRealTimers()
  })

  /** Instagram answering each page after `ms(limit)`, or running out its signal after `PAGE_TIMEOUT_MS`. */
  const slowInstagram = (ms: (limit: number) => number, page: (url: URL) => Doc = instagramPage) => {
    ;(global.fetch as jest.Mock).mockImplementation(async (input: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      const url = new URL(input)
      const limit = Number(url.searchParams.get('limit'))
      calls.push(`after=${url.searchParams.get('after')} limit=${limit}`)
      if (ms(limit) > 8_000) {
        now += 8_000
        throw new DOMException('timed out', 'TimeoutError')
      }
      now += ms(limit)
      return new Response(JSON.stringify(page(url)), { status: 200 })
    })
  }

  it('Instagram: a feed that takes many pages stops in time, and its cursor continues where it stopped', async () => {
    // One caption per page: 25 posts would take 25 pages of 3 s.
    slowInstagram(
      () => 3_000,
      (url) => {
        const offset = Number((url.searchParams.get('after') ?? 'c0').slice(1))
        return {
          data: [{ id: `ig${offset}`, caption: `post ${offset}`, timestamp: '2026-10-01T00:00:00+0000' }, { id: `none${offset}`, timestamp: '2026-10-01T00:00:00+0000' }],
          paging: { cursors: { after: `c${offset + 1}` }, next: 'https://graph.instagram.com/next' },
        }
      },
    )
    const started = now
    const first = await read('acc-ig', 25)
    if (!first.ok) throw new Error('read failed')
    expect(now - started).toBeLessThanOrEqual(15_000)
    expect(texts(first.posts)).toEqual(['post 0', 'post 1', 'post 2', 'post 3', 'post 4'])
    const second = await read('acc-ig', 25, first.nextCursor)
    if (!second.ok) throw new Error('read failed')
    expect(texts(second.posts)[0]).toBe('post 5')
  })

  it('Instagram: a page too slow to read whole is asked again smaller', async () => {
    slowInstagram((limit) => (limit > 5 ? 60_000 : 4_000))
    const outcome = await read('acc-ig', 25)
    if (!outcome.ok) throw new Error('read failed')
    expect(calls).toEqual(['after=null limit=25', 'after=null limit=5', 'after=c5 limit=5'])
    expect(outcome.posts).toHaveLength(10)
    expect(decodePostsCursor(outcome.nextCursor!)?.cursor).toBe('c10')
  })

  it.each([
    ['never answers', 504, () => slowInstagram(() => 60_000)],
    ['throttles the first page', 429, () => (global.fetch as jest.Mock).mockImplementation(async () => new Response('{}', { status: 429 }))],
  ])('Instagram: one that %s is a platform_error, not an empty account', async (_name, status, arrange) => {
    arrange()
    const outcome = await read('acc-ig', 25)
    expect(outcome).toMatchObject({ ok: false, reason: 'platform_error', status, message: expect.stringContaining('not an empty account') })
  })

  it('Instagram: a throttle on a later page keeps the posts so far', async () => {
    let page = 0
    ;(global.fetch as jest.Mock).mockImplementation(async () =>
      page++
        ? new Response('{}', { status: 429 })
        : new Response(
            JSON.stringify({ data: [{ id: 'a', caption: 'a', timestamp: '2026-10-01T00:00:00+0000' }], paging: { cursors: { after: 'c1' }, next: 'n' } }),
          ),
    )
    const outcome = await read('acc-ig', 25)
    if (!outcome.ok) throw new Error('read failed')
    expect(texts(outcome.posts)).toEqual(['a'])
    expect(decodePostsCursor(outcome.nextCursor!)?.cursor).toBe('c1')
  })

  it('MCP: an account that never answers says so, and the others keep their posts', async () => {
    clock.mockRestore()
    jest.useFakeTimers()
    facebookPosts.mockReturnValue(new Promise(() => undefined))
    const pending = fetchWorkspacePlatformPosts('ws-1', { maxPosts: 5, actorId: 'user-1' })
    await jest.advanceTimersByTimeAsync(ACCOUNT_READ_TIMEOUT_MS)
    const all = await pending
    if (!all.ok) throw new Error('read failed')
    const byId = Object.fromEntries(all.entries.map((e) => [e.accountId, e]))
    expect(byId['acc-fb']).toMatchObject({ posts: [], fetchError: { reason: 'platform_error', message: expect.stringContaining('did not answer in time') } })
    expect(byId['acc-ig'].postCount).toBe(5)
    expect(byId['acc-tt'].postCount).toBe(5)
  })
})

describe('REST: POST /api/v1/accounts/{id}/platform-posts:fetch', () => {
  let keyId = 0
  beforeEach(() => {
    ;(authenticateApiV1 as jest.Mock).mockImplementation(async () => ({
      ok: true,
      principal: { keyId: `paging-${++keyId}`, ownerId: 'user-1', scopes: ['read'] },
      rateLimit: { allowed: true, limit: 10000, remaining: 9999, resetAt: new Date('2026-12-01T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' },
    }))
  })
  const rest = async (accountId: string, body: Doc = {}) => {
    const res = await restRoute(
      new NextRequest(`https://antwork.io/api/v1/accounts/${accountId}/platform-posts:fetch`, { method: 'POST', body: JSON.stringify(body) }),
      { params: Promise.resolve({ accountId }) },
    )
    return { status: res.status, body: await res.json() }
  }

  it('Instagram: nextCursor, then the second and last page with none', async () => {
    const first = await rest('acc-ig', { maxPosts: 25 })
    expect(first.status).toBe(200)
    expect(first.body).toMatchObject({ object: 'platform_posts', accountId: 'acc-ig', postCount: 25 })
    expect(typeof first.body.nextCursor).toBe('string')

    const second = await rest('acc-ig', { maxPosts: 25, cursor: first.body.nextCursor })
    expect(second.status).toBe(200)
    expect(second.body.postCount).toBe(5)
    expect(second.body).not.toHaveProperty('nextCursor')
  })

  it('TikTok: nextCursor, then the second page', async () => {
    const first = await rest('acc-tt', { maxPosts: 25 })
    const second = await rest('acc-tt', { maxPosts: 25, cursor: first.body.nextCursor })
    expect(texts(second.body.posts)).toEqual(['tiktok video 25', 'tiktok video 26'])
    expect(second.body).not.toHaveProperty('nextCursor')
  })

  it('a network that does not page has no nextCursor', async () => {
    const res = await rest('acc-fb', { maxPosts: 25 })
    expect(res.status).toBe(200)
    expect(res.body).not.toHaveProperty('nextCursor')
  })

  it("refuses another account's cursor, a bad one, and a cursor with a search, reading nothing", async () => {
    const ttCursor = encodePostsCursor('acc-tt', 'tiktok', '25')
    expect(await rest('acc-ig', { cursor: ttCursor })).toMatchObject({ status: 400, body: { error: { code: 'invalid_cursor', param: 'cursor' } } })
    expect(await rest('acc-ig', { cursor: 'nope' })).toMatchObject({ status: 400, body: { error: { code: 'invalid_cursor' } } })
    expect(await rest('acc-ig', { cursor: 7 })).toMatchObject({ status: 400, body: { error: { code: 'invalid_body', param: 'cursor' } } })
    expect(await rest('acc-ig', { source: 'search', query: 'x', cursor: ttCursor })).toMatchObject({ status: 400, body: { error: { code: 'invalid_body', param: 'cursor' } } })
    expect(global.fetch).not.toHaveBeenCalled()
  })
})
